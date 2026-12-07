"""Mi Fitness CSV timezone parser, gap interpolator, and confirmed overlay builder."""

from __future__ import annotations

import csv
import json
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from recap.config import TzIntervalSpec, TzTimelineConfig


@dataclass(frozen=True)
class TzDayEntry:
    """Resolved timezone metadata for a single calendar day (`YYYY-MM-DD`)."""

    day: str
    offset_min: int
    status: str  # "measured" | "user_reported" | "assumed"
    label: str
    source_detail: str


@dataclass(frozen=True)
class TzBuildStats:
    """Audit statistics for timezone parsing."""

    aggregated_records: int
    aggregated_days: int
    fitness_records: int
    fitness_days: int
    merged_raw_days: int
    used_fallback: bool


@dataclass(frozen=True)
class TzTimelineResult:
    """Full day-indexed timezone timeline plus diagnostic stats."""

    by_day: dict[str, TzDayEntry]
    stats: TzBuildStats


def _label_for_offset(offset_min: int, offset_labels: dict[int, str] | None = None) -> str:
    if offset_labels and offset_min in offset_labels:
        return offset_labels[offset_min]
    hours = offset_min / 60
    sign = "+" if hours >= 0 else ""
    return f"UTC{sign}{hours:g}"


def _read_mi_fitness_days(mi_fitness_dir: Path) -> tuple[dict[str, tuple[int, int, str]], TzBuildStats]:
    """Read `timezone` (quarter-hours) from both Mi Fitness CSV types."""
    if not mi_fitness_dir.exists():
        return {}, TzBuildStats(0, 0, 0, 0, 0, True)

    agg_files = sorted(mi_fitness_dir.rglob("*aggregated_fitness_data*.csv"))
    fit_files = [
        p
        for p in sorted(mi_fitness_dir.rglob("*fitness_data*.csv"))
        if "aggregated_fitness_data" not in p.name and "user_fitness_data" not in p.name
    ]

    agg_records = 0
    agg_days: set[str] = set()
    fit_records = 0
    fit_days: set[str] = set()
    # day -> (offset_min, sort_priority_ts, source_detail)
    merged: dict[str, tuple[int, int, str]] = {}

    for fp in agg_files:
        with fp.open("r", encoding="utf-8", errors="replace", newline="") as f:
            reader = csv.DictReader(f)
            for row in reader:
                val = row.get("Value") or ""
                if "timezone" not in val:
                    continue
                try:
                    data = json.loads(val)
                except json.JSONDecodeError:
                    continue
                update_ts = int(row.get("UpdateTime") or row.get("Time") or 0)
                for seg in data.get("segment_details") or []:
                    tz_q = seg.get("timezone")
                    if tz_q is None:
                        continue
                    offset_min = int(tz_q) * 15
                    t_ref = int(seg.get("wake_up_time") or row.get("Time") or 0)
                    local_day = datetime.fromtimestamp(t_ref + offset_min * 60, tz=timezone.utc).strftime("%Y-%m-%d")
                    agg_records += 1
                    agg_days.add(local_day)
                    prev = merged.get(local_day)
                    if prev is None or update_ts > prev[1]:
                        merged[local_day] = (offset_min, update_ts, "aggregated")

    for fp in fit_files:
        with fp.open("r", encoding="utf-8", errors="replace", newline="") as f:
            reader = csv.DictReader(f)
            for row in reader:
                val = row.get("Value") or ""
                if "timezone" not in val:
                    continue
                try:
                    data = json.loads(val)
                except json.JSONDecodeError:
                    continue
                tz_q = data.get("timezone")
                if tz_q is None:
                    continue
                offset_min = int(tz_q) * 15
                t_ref = int(data.get("wake_up_time") or data.get("bedtime") or row.get("Time") or 0)
                update_ts = int(row.get("UpdateTime") or t_ref)
                local_day = datetime.fromtimestamp(t_ref + offset_min * 60, tz=timezone.utc).strftime("%Y-%m-%d")
                fit_records += 1
                fit_days.add(local_day)
                prev = merged.get(local_day)
                if prev is None or update_ts >= prev[1]:
                    merged[local_day] = (offset_min, update_ts, "fitness")

    used_fallback = len(merged) == 0
    stats = TzBuildStats(
        aggregated_records=agg_records,
        aggregated_days=len(agg_days),
        fitness_records=fit_records,
        fitness_days=len(fit_days),
        merged_raw_days=len(merged),
        used_fallback=used_fallback,
    )
    return merged, stats


def _fill_interval(
    by_day: dict[str, TzDayEntry],
    spec: TzIntervalSpec,
    source_detail: str,
) -> None:
    cur = date.fromisoformat(spec.from_day)
    end = date.fromisoformat(spec.to_day)
    while cur <= end:
        ds = cur.isoformat()
        by_day[ds] = TzDayEntry(
            day=ds,
            offset_min=spec.offset_min,
            status=spec.status,
            label=spec.label,
            source_detail=source_detail,
        )
        cur += timedelta(days=1)


def build_tz_timeline(
    mi_fitness_dir: Path,
    start_day: str = "2020-01-01",
    end_day: str = "2026-12-31",
    tz_config: TzTimelineConfig | None = None,
) -> TzTimelineResult:
    """Build complete 100%-covered daily timezone timeline combining Mi Fitness & optional config overlays."""
    cfg = tz_config or TzTimelineConfig()
    raw_days, stats = _read_mi_fitness_days(mi_fitness_dir)
    by_day: dict[str, TzDayEntry] = {}

    default_label = _label_for_offset(cfg.default_offset_min, cfg.offset_labels)

    # 1. Pre-tracker assumed period (if configured, or generic fill before measured window)
    if cfg.pre_tracker is not None:
        pre_start = min(start_day, cfg.pre_tracker.from_day)
        _fill_interval(
            by_day,
            TzIntervalSpec(
                pre_start,
                cfg.pre_tracker.to_day,
                cfg.pre_tracker.offset_min,
                cfg.pre_tracker.status,
                cfg.pre_tracker.label,
            ),
            "overlay",
        )

    # 2. Tracker window
    if stats.used_fallback:
        if cfg.measured_fallback:
            for spec in cfg.measured_fallback:
                _fill_interval(by_day, spec, "fallback")
        else:
            fallback_start = min(start_day, end_day)
            _fill_interval(
                by_day,
                TzIntervalSpec(fallback_start, end_day, cfg.default_offset_min, "assumed", default_label),
                "fallback",
            )
    else:
        sorted_raw = sorted(raw_days.keys())
        m_start = cfg.measured_start or sorted_raw[0]
        m_end = cfg.measured_end or sorted_raw[-1]

        if cfg.pre_tracker is None and start_day < m_start:
            pre_end = (date.fromisoformat(m_start) - timedelta(days=1)).isoformat()
            first_offset = raw_days[sorted_raw[0]][0]
            _fill_interval(
                by_day,
                TzIntervalSpec(
                    start_day,
                    pre_end,
                    first_offset,
                    "assumed",
                    _label_for_offset(first_offset, cfg.offset_labels),
                ),
                "overlay",
            )

        cur = date.fromisoformat(m_start)
        end = date.fromisoformat(m_end)
        last_offset = cfg.pre_tracker.offset_min if cfg.pre_tracker is not None else raw_days[sorted_raw[0]][0]
        while cur <= end:
            ds = cur.isoformat()
            if ds in raw_days:
                offset_min, _, src = raw_days[ds]
                last_offset = offset_min
                detail = src
            else:
                offset_min = last_offset
                detail = "interpolated"
            by_day[ds] = TzDayEntry(
                day=ds,
                offset_min=offset_min,
                status="measured",
                label=_label_for_offset(offset_min, cfg.offset_labels),
                source_detail=detail,
            )
            cur += timedelta(days=1)

        if not cfg.post_tracker_overlay and end_day > m_end:
            post_start = (date.fromisoformat(m_end) + timedelta(days=1)).isoformat()
            _fill_interval(
                by_day,
                TzIntervalSpec(
                    post_start,
                    end_day,
                    last_offset,
                    "assumed",
                    _label_for_offset(last_offset, cfg.offset_labels),
                ),
                "overlay",
            )

    # 3. Post-tracker confirmed overlay (if configured)
    if cfg.post_tracker_overlay:
        for spec in cfg.post_tracker_overlay:
            _fill_interval(by_day, spec, "overlay")

        last_spec = cfg.post_tracker_overlay[-1]
        if end_day > last_spec.to_day:
            next_day = (date.fromisoformat(last_spec.to_day) + timedelta(days=1)).isoformat()
            _fill_interval(
                by_day,
                TzIntervalSpec(next_day, end_day, last_spec.offset_min, last_spec.status, last_spec.label),
                "overlay",
            )

    return TzTimelineResult(by_day=by_day, stats=stats)


def lookup_tz_for_epoch(epoch_sec: int, by_day: dict[str, TzDayEntry]) -> TzDayEntry:
    """Resolve the effective timezone entry for a UTC epoch timestamp."""
    dt_utc = datetime.fromtimestamp(epoch_sec, tz=timezone.utc)
    utc_day = dt_utc.date().isoformat()
    base = by_day.get(utc_day)
    if base is None:
        sorted_days = sorted(by_day.keys())
        if not sorted_days:
            return TzDayEntry(utc_day, 0, "assumed", "UTC+0", "default")
        if utc_day < sorted_days[0]:
            base = by_day[sorted_days[0]]
        else:
            base = by_day[sorted_days[-1]]
    local_day = (dt_utc + timedelta(minutes=base.offset_min)).date().isoformat()
    return by_day.get(local_day, base)


def collapse_intervals(by_day: dict[str, TzDayEntry]) -> list[TzIntervalSpec]:
    """Collapse consecutive days with identical `(offset_min, status, label)` into intervals."""
    if not by_day:
        return []
    days = sorted(by_day.keys())
    intervals: list[TzIntervalSpec] = []
    first = by_day[days[0]]
    cur_start = first.day
    cur_end = first.day
    cur_offset = first.offset_min
    cur_status = first.status
    cur_label = first.label

    for day in days[1:]:
        entry = by_day[day]
        expected_next = (date.fromisoformat(cur_end) + timedelta(days=1)).isoformat()
        if (
            day == expected_next
            and entry.offset_min == cur_offset
            and entry.status == cur_status
            and entry.label == cur_label
        ):
            cur_end = day
        else:
            intervals.append(TzIntervalSpec(cur_start, cur_end, cur_offset, cur_status, cur_label))
            cur_start = day
            cur_end = day
            cur_offset = entry.offset_min
            cur_status = entry.status
            cur_label = entry.label

    intervals.append(TzIntervalSpec(cur_start, cur_end, cur_offset, cur_status, cur_label))
    return intervals
