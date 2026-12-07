"""Explicit script to review and update `golden_oracle.local.json` when a new Takeout export arrives."""

from __future__ import annotations

import json
from pathlib import Path

from recap.config import load_settings
from recap.ingest.runner import run_ingest


def main() -> None:
    settings = load_settings()
    report = run_ingest(settings)
    oracle_path = Path(__file__).parent / "golden_oracle.local.json"
    old_oracle = json.loads(oracle_path.read_text(encoding="utf-8")) if oracle_path.exists() else {}

    new_oracle = {
        "snapshot_date": "updated",
        "watch_history": {k: report[k] for k in old_oracle.get("watch_history", {}) if k in report},
        "search_history": {k: report[k] for k in old_oracle.get("search_history", {}) if k in report},
        "subscriptions": {k: report[k] for k in old_oracle.get("subscriptions", {}) if k in report},
        "timezone": {
            "aggregated_days": report["tz_aggregated_days"],
            "fitness_days": report["tz_fitness_days"],
            "coverage_pct": report["tz_coverage_pct"],
        },
        "control_pairs_2026": {k: report[k] for k in old_oracle.get("control_pairs_2026", {}) if k in report},
        "duplicates": {k: report[k] for k in old_oracle.get("duplicates", {}) if k in report},
    }
    print(json.dumps(new_oracle, ensure_ascii=False, indent=2))
    print("\nReview the diff above carefully before overwriting golden_oracle.local.json.")


if __name__ == "__main__":
    main()
