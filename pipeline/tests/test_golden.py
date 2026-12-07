"""Optional local oracle verification against a user-supplied `golden_oracle.local.json` and Takeout snapshot."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path

import pytest

from recap.config import load_settings
from recap.ingest.runner import run_ingest

ORACLE_PATH = Path(__file__).parent / "golden_oracle.local.json"


@pytest.fixture(scope="module")
def ingested_real_report(tmp_path_factory: pytest.TempPathFactory) -> tuple[dict, Path]:
    settings = load_settings()
    if not ORACLE_PATH.exists() or not (settings.takeout_dir / "история" / "история-просмотров.json").exists():
        pytest.skip("Local golden oracle or Takeout directory not present")
    db_path = tmp_path_factory.mktemp("golden") / "recap.db"
    isolated = settings.__class__(
        repo_root=settings.repo_root,
        takeout_dir=settings.takeout_dir,
        mi_fitness_dir=settings.mi_fitness_dir,
        db_path=db_path,
        export_dir=settings.export_dir,
        youtube_api_key=None,
        llm_base_url=settings.llm_base_url,
        llm_api_key=None,
        llm_model=settings.llm_model,
        tz_config=settings.tz_config,
    )
    report = run_ingest(isolated)
    return report, db_path


def test_golden_oracle_matches_section_1(ingested_real_report: tuple[dict, Path]) -> None:
    report, db_path = ingested_real_report
    oracle = json.loads(ORACLE_PATH.read_text(encoding="utf-8"))

    for key, expected in oracle["watch_history"].items():
        assert report[key] == expected, f"watch_history mismatch for {key}: {report[key]} != {expected}"

    for key, expected in oracle["search_history"].items():
        assert report[key] == expected, f"search_history mismatch for {key}: {report[key]} != {expected}"

    for key, expected in oracle["subscriptions"].items():
        assert report[key] == expected, f"subscriptions mismatch for {key}: {report[key]} != {expected}"

    for key, expected in oracle["control_pairs_2026"].items():
        assert report[key] == expected, f"2026 pair mismatch for {key}: {report[key]} != {expected}"

    for key, expected in oracle["duplicates"].items():
        assert report[key] == expected, f"duplicates mismatch for {key}: {report[key]} != {expected}"

    assert report["tz_aggregated_days"] == oracle["timezone"]["aggregated_days"]
    assert report["tz_fitness_days"] == oracle["timezone"]["fitness_days"]
    assert report["tz_coverage_pct"] == oracle["timezone"]["coverage_pct"]

    with sqlite3.connect(db_path) as conn:
        video_rows = conn.execute("SELECT COUNT(*) FROM watch_events WHERE kind='video'").fetchone()[0]
        assert video_rows == oracle["watch_history"]["video_events"]
