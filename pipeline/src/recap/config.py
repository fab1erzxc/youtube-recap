"""Configuration, paths, calibrated Smart Watch Time constants, and timezone config loader."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv


def find_repo_root(start: Path | None = None) -> Path:
    """Resolve the repository root containing `package.json`."""
    cur = (start or Path(__file__)).resolve()
    if cur.is_file():
        cur = cur.parent
    for candidate in (cur, *cur.parents):
        if (candidate / "package.json").exists():
            return candidate
    return Path.cwd().resolve()


@dataclass(frozen=True)
class WatchTimeConfig:
    """Calibrated parameters for the Smart Watch Time model."""

    session_gap_sec: int = 2700  # 45 minutes
    quick_skip_max_sec: int = 10
    short_loop_multiplier: float = 1.15
    unknown_duration_cap_sec: int = 600
    session_end_short_threshold_sec: int = 1800
    session_end_normal_factor: float = 0.85
    session_end_long_factor: float = 0.65
    session_end_long_cap_sec: int = 3600


@dataclass(frozen=True)
class TzIntervalSpec:
    """Confirmed or assumed timezone interval overlay."""

    from_day: str
    to_day: str
    offset_min: int
    status: str  # "measured" | "user_reported" | "assumed"
    label: str


@dataclass(frozen=True)
class TzTimelineConfig:
    """Optional local timezone overrides loaded from `tz_config.local.json` or generic UTC defaults."""

    pre_tracker: TzIntervalSpec | None = None
    measured_start: str | None = None
    measured_end: str | None = None
    post_tracker_overlay: tuple[TzIntervalSpec, ...] = ()
    measured_fallback: tuple[TzIntervalSpec, ...] = ()
    offset_labels: dict[int, str] = field(default_factory=dict)
    default_offset_min: int = 0


def _spec_from_dict(raw: dict) -> TzIntervalSpec:
    return TzIntervalSpec(
        from_day=str(raw["from_day"]),
        to_day=str(raw["to_day"]),
        offset_min=int(raw["offset_min"]),
        status=str(raw["status"]),
        label=str(raw["label"]),
    )


def load_tz_config(path: Path, default_offset_min: int = 0) -> TzTimelineConfig:
    """Load optional local timezone intervals/labels JSON if present, otherwise return generic defaults."""
    if not path.exists():
        return TzTimelineConfig(default_offset_min=default_offset_min)

    data = json.loads(path.read_text(encoding="utf-8"))
    pre_raw = data.get("pre_tracker")
    labels_raw = data.get("offset_labels") or {}
    return TzTimelineConfig(
        pre_tracker=_spec_from_dict(pre_raw) if isinstance(pre_raw, dict) else None,
        measured_start=data.get("measured_start"),
        measured_end=data.get("measured_end"),
        post_tracker_overlay=tuple(_spec_from_dict(x) for x in data.get("post_tracker_overlay") or []),
        measured_fallback=tuple(_spec_from_dict(x) for x in data.get("measured_fallback") or []),
        offset_labels={int(k): str(v) for k, v in labels_raw.items()},
        default_offset_min=int(data.get("default_offset_min", default_offset_min)),
    )


SHORTS_180S_CUTOFF_DATE = "2024-10-15"


@dataclass(frozen=True)
class Settings:
    """Resolved runtime paths and environment variables."""

    repo_root: Path
    takeout_dir: Path
    mi_fitness_dir: Path
    db_path: Path
    export_dir: Path
    youtube_api_key: str | None
    llm_base_url: str
    llm_api_key: str | None
    llm_model: str
    watch_time: WatchTimeConfig = WatchTimeConfig()
    tz_config: TzTimelineConfig = TzTimelineConfig()


def _resolve_repo_path(root: Path, raw: str) -> Path:
    p = Path(raw)
    return p if p.is_absolute() else (root / p).resolve()


def load_settings(repo_root: Path | None = None) -> Settings:
    """Load settings from `.env` at repository root and environment variables."""
    root = repo_root or find_repo_root()
    load_dotenv(root / ".env", override=False)

    takeout_dir = _resolve_repo_path(root, os.getenv("TAKEOUT_DIR", "./YouTube и YouTube Music"))
    mi_fitness_dir = _resolve_repo_path(root, os.getenv("MI_FITNESS_DIR", "./mi-fitness/extracted"))
    db_path = _resolve_repo_path(root, os.getenv("RECAP_DB_PATH", "./data/recap.db"))
    export_dir = _resolve_repo_path(root, os.getenv("RECAP_EXPORT_DIR", "./public/data"))
    tz_cfg_path = _resolve_repo_path(root, os.getenv("TZ_CONFIG_PATH", "./tz_config.local.json"))

    default_offset_min = int(os.getenv("DEFAULT_TZ_OFFSET_MIN", "0").strip() or "0")
    tz_config = load_tz_config(tz_cfg_path, default_offset_min=default_offset_min)

    api_key = os.getenv("YOUTUBE_DATA_API_V3") or os.getenv("YOUTUBE_API_KEY") or None
    if api_key is not None:
        api_key = api_key.strip() or None

    llm_key = os.getenv("LLM_API_KEY") or None
    if llm_key is not None:
        llm_key = llm_key.strip() or None

    return Settings(
        repo_root=root,
        takeout_dir=takeout_dir,
        mi_fitness_dir=mi_fitness_dir,
        db_path=db_path,
        export_dir=export_dir,
        youtube_api_key=api_key,
        llm_base_url=os.getenv("LLM_BASE_URL", "https://api.openai.com/v1").strip(),
        llm_api_key=llm_key,
        llm_model=os.getenv("LLM_MODEL", "gpt-4o-mini").strip(),
        tz_config=tz_config,
    )
