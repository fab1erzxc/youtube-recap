"""Global chronological sessionization and hybrid Smart Watch Time estimation (§4.1)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Mapping, Sequence

from recap.config import WatchTimeConfig

CONF_ZERO_OR_PREVIEW = 0
CONF_IN_SESSION = 1
CONF_SESSION_END_MODEL = 2
CONF_QUICK_SKIP = 3
CONF_UNKNOWN_DURATION = 4


@dataclass(frozen=True)
class WatchEstimate:
    """Estimated watch seconds, gap to next watch, and confidence code for one event."""

    gap_next_sec: int
    est_watch_sec: int
    confidence: int


def default_session_end_cap(duration_sec: int | None, cfg: WatchTimeConfig) -> int:
    """Compute conservative end-of-session watch estimate for a known video duration."""
    if duration_sec is None or duration_sec <= 0:
        return 0
    if duration_sec <= cfg.session_end_short_threshold_sec:
        return round(duration_sec * cfg.session_end_normal_factor)
    return round(min(duration_sec * cfg.session_end_long_factor, cfg.session_end_long_cap_sec))


def compute_watch_times(
    events: Sequence[Mapping[str, object]],
    cfg: WatchTimeConfig,
) -> list[WatchEstimate]:
    """Compute `(gap_next_sec, est_watch_sec, confidence)` across chronologically sorted events."""
    n = len(events)
    if n == 0:
        return []

    results: list[WatchEstimate] = []
    for i, ev in enumerate(events):
        epoch = int(ev["epoch_sec"])  # type: ignore[arg-type]
        duration_raw = ev.get("duration_sec")
        duration_sec = int(duration_raw) if duration_raw is not None else None
        is_short = bool(ev.get("is_short"))
        is_preview = bool(ev.get("is_concurrent_preview"))

        if i < n - 1:
            next_epoch = int(events[i + 1]["epoch_sec"])  # type: ignore[arg-type]
            gap_sec = max(0, next_epoch - epoch)
            is_session_end = gap_sec > cfg.session_gap_sec
        else:
            gap_sec = 0
            is_session_end = True

        if is_preview or duration_sec == 0:
            results.append(WatchEstimate(gap_next_sec=gap_sec, est_watch_sec=0, confidence=CONF_ZERO_OR_PREVIEW))
            continue

        if is_session_end:
            if duration_sec is not None:
                est = default_session_end_cap(duration_sec, cfg)
                results.append(WatchEstimate(gap_next_sec=gap_sec, est_watch_sec=est, confidence=CONF_SESSION_END_MODEL))
            else:
                results.append(WatchEstimate(gap_next_sec=gap_sec, est_watch_sec=0, confidence=CONF_UNKNOWN_DURATION))
            continue

        # Inside a 45-minute active session
        if is_short:
            if duration_sec is not None:
                est = min(round(duration_sec * cfg.short_loop_multiplier), gap_sec)
                results.append(WatchEstimate(gap_next_sec=gap_sec, est_watch_sec=est, confidence=CONF_IN_SESSION))
            else:
                results.append(
                    WatchEstimate(gap_next_sec=gap_sec, est_watch_sec=min(gap_sec, 60), confidence=CONF_UNKNOWN_DURATION)
                )
            continue

        # Long / non-short video switched within <10s -> quick skip zeroed out
        if gap_sec < cfg.quick_skip_max_sec:
            results.append(WatchEstimate(gap_next_sec=gap_sec, est_watch_sec=0, confidence=CONF_QUICK_SKIP))
            continue

        if duration_sec is not None:
            est = min(duration_sec, gap_sec)
            results.append(WatchEstimate(gap_next_sec=gap_sec, est_watch_sec=est, confidence=CONF_IN_SESSION))
        else:
            est = min(gap_sec, cfg.unknown_duration_cap_sec)
            results.append(WatchEstimate(gap_next_sec=gap_sec, est_watch_sec=est, confidence=CONF_UNKNOWN_DURATION))

    return results
