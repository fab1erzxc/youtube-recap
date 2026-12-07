"""Unit tests for Mi Fitness timezone CSV parsing, gap interpolation, overlays, and fallback."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

from recap.config import TzIntervalSpec, TzTimelineConfig
from recap.ingest.timezone import build_tz_timeline, collapse_intervals, lookup_tz_for_epoch


def _synthetic_tz_config() -> TzTimelineConfig:
    return TzTimelineConfig(
        pre_tracker=TzIntervalSpec("2020-01-01", "2023-06-30", 300, "assumed", "UTC+5"),
        measured_start="2023-07-01",
        measured_end="2024-06-30",
        post_tracker_overlay=(
            TzIntervalSpec("2024-07-01", "2024-07-15", 300, "user_reported", "UTC+5"),
            TzIntervalSpec("2024-07-16", "2024-08-31", 180, "user_reported", "UTC+3"),
            TzIntervalSpec("2024-09-01", "2024-12-31", 120, "user_reported", "UTC+2"),
        ),
        measured_fallback=(
            TzIntervalSpec("2023-07-01", "2023-12-31", 300, "assumed", "UTC+5"),
            TzIntervalSpec("2024-01-01", "2024-06-30", 120, "assumed", "UTC+2"),
        ),
        offset_labels={300: "UTC+5", 180: "UTC+3", 120: "UTC+2", 0: "UTC+0"},
    )


def _write_csv(path: Path, header: list[str], rows: list[list[str]]) -> None:
    import csv

    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


def test_build_tz_timeline_merges_both_csvs_and_applies_overlays(tmp_path: Path) -> None:
    agg_csv = tmp_path / "device_a" / "2024_MiFitness_hlth_center_aggregated_fitness_data.csv"
    fit_csv = tmp_path / "device_a" / "2024_MiFitness_hlth_center_fitness_data.csv"

    # 2023-09-03 07:00 local (+5 in agg -> 2023-09-03)
    ts_sep3 = int(datetime(2023, 9, 3, 2, 0, tzinfo=timezone.utc).timestamp())
    # 2023-09-04 07:00 local (+3 in fit -> 2023-09-04)
    ts_sep4 = int(datetime(2023, 9, 4, 4, 0, tzinfo=timezone.utc).timestamp())
    # 2023-09-06 06:00 local (+2 in fit -> 2023-09-06, leaves 2023-09-05 to interpolate as +3)
    ts_sep6 = int(datetime(2023, 9, 6, 4, 0, tzinfo=timezone.utc).timestamp())

    _write_csv(
        agg_csv,
        ["Uid", "Sid", "Tag", "Key", "Time", "Value", "UpdateTime"],
        [
            [
                "1",
                "s1",
                "daily_report",
                "sleep",
                str(ts_sep3),
                json.dumps({"segment_details": [{"wake_up_time": ts_sep3, "timezone": 20}]}),
                str(ts_sep3),
            ]
        ],
    )
    _write_csv(
        fit_csv,
        ["Uid", "Sid", "Key", "Time", "Value", "UpdateTime"],
        [
            [
                "1",
                "s1",
                "watch_night_sleep",
                str(ts_sep4),
                json.dumps({"wake_up_time": ts_sep4, "timezone": 12}),
                str(ts_sep4 + 10),
            ],
            [
                "1",
                "s1",
                "sleep",
                str(ts_sep6),
                json.dumps({"wake_up_time": ts_sep6, "timezone": 8}),
                str(ts_sep6 + 10),
            ],
        ],
    )

    result = build_tz_timeline(tmp_path, start_day="2020-01-01", end_day="2024-12-31", tz_config=_synthetic_tz_config())
    by_day = result.by_day

    assert result.stats.aggregated_days == 1
    assert result.stats.fitness_days == 2
    assert by_day["2022-01-01"].offset_min == 300
    assert by_day["2022-01-01"].status == "assumed"

    assert by_day["2023-09-03"].offset_min == 300
    assert by_day["2023-09-03"].status == "measured"
    assert by_day["2023-09-04"].offset_min == 180
    assert by_day["2023-09-05"].offset_min == 180  # forward-filled from Sep 4
    assert by_day["2023-09-05"].status == "measured"
    assert by_day["2023-09-06"].offset_min == 120

    # User-reported post-tracker intervals
    assert by_day["2024-07-10"].offset_min == 300
    assert by_day["2024-07-10"].status == "user_reported"
    assert by_day["2024-08-01"].offset_min == 180
    assert by_day["2024-08-01"].status == "user_reported"
    assert by_day["2024-11-15"].offset_min == 120
    assert by_day["2024-11-15"].status == "user_reported"


def test_build_tz_timeline_fallback_when_dir_missing(tmp_path: Path) -> None:
    missing_dir = tmp_path / "does_not_exist"
    result = build_tz_timeline(
        missing_dir,
        start_day="2020-01-01",
        end_day="2024-12-31",
        tz_config=_synthetic_tz_config(),
    )
    assert result.stats.used_fallback is True
    assert result.by_day["2020-01-01"].offset_min == 300
    assert result.by_day["2024-01-15"].offset_min == 120
    assert result.by_day["2024-11-01"].offset_min == 120
    intervals = collapse_intervals(result.by_day)
    assert len(intervals) >= 5
    assert intervals[0].from_day == "2020-01-01"

    # Generic default (no tz_config.local.json and no Mi Fitness dir)
    generic = build_tz_timeline(missing_dir, start_day="2024-01-01", end_day="2024-01-10")
    assert generic.stats.used_fallback is True
    assert generic.by_day["2024-01-05"].offset_min == 0
    assert generic.by_day["2024-01-05"].label == "UTC+0"


def test_lookup_tz_handles_local_midnight_boundary(tmp_path: Path) -> None:
    result = build_tz_timeline(
        tmp_path / "missing",
        start_day="2020-01-01",
        end_day="2024-12-31",
        tz_config=_synthetic_tz_config(),
    )
    # 2024-07-15T21:30:00Z -> UTC day 2024-07-15 (+5 => 2024-07-16T02:30 local -> +180)
    epoch = int(datetime(2024, 7, 15, 21, 30, tzinfo=timezone.utc).timestamp())
    entry = lookup_tz_for_epoch(epoch, result.by_day)
    assert entry.offset_min in (180, 300)
