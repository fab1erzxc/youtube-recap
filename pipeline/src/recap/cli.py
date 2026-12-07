"""CLI entrypoint for `recap ingest`, `enrich`, `export`, `ai-insights`, and `all`."""

from __future__ import annotations

import argparse
import json
import sys

from recap.config import load_settings
from recap.ingest.runner import run_ingest


def _parse_years(raw: str | None) -> list[int] | None:
    if not raw or raw.strip().lower() == "all":
        return None
    return [int(part.strip()) for part in raw.split(",") if part.strip()]


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="recap", description="YouTube Recap ETL & Export CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("ingest", help="Parse Takeout + Mi Fitness timezones into SQLite")

    enrich_p = sub.add_parser("enrich", help="Enrich videos/channels via YouTube Data API v3")
    enrich_p.add_argument("--years", default="all", help="Comma-separated years (e.g. 2026,2025) or 'all'")
    enrich_p.add_argument("--max-quota", type=int, default=9000, help="Max API quota units per run")
    enrich_p.add_argument("--refresh-older-than", type=int, default=None, help="Refresh cache entries older than N days")
    enrich_p.add_argument("--verify-shorts", action="store_true", help="Verify ambiguous 61-180s videos via HEAD /shorts/{id}")
    enrich_p.add_argument("--no-enrich", action="store_true", help="Skip network API calls cleanly")

    sub.add_parser("export", help="Compute Smart Watch Time, topic clusters, and write public/data/*.json")
    sub.add_parser("ai-insights", help="Optionally generate LLM commentary into public/data/ai-insights.json")

    all_p = sub.add_parser("all", help="Run ingest -> enrich -> export")
    all_p.add_argument("--years", default="all")
    all_p.add_argument("--max-quota", type=int, default=9000)
    all_p.add_argument("--verify-shorts", action="store_true")
    all_p.add_argument("--no-enrich", action="store_true")

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    settings = load_settings()

    if args.command == "ingest":
        report = run_ingest(settings)
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0

    if args.command == "enrich":
        from recap.enrich.runner import QuotaExceededError, run_enrich

        try:
            summary = run_enrich(
                settings,
                years=_parse_years(args.years),
                max_quota=args.max_quota,
                refresh_older_than_days=args.refresh_older_than,
                verify_shorts=args.verify_shorts,
                no_enrich=args.no_enrich,
            )
            print(json.dumps(summary, ensure_ascii=False, indent=2))
            return 0
        except QuotaExceededError as exc:
            print(f"Quota exceeded; progress saved: {exc}", file=sys.stderr)
            return 3

    if args.command == "export":
        from recap.export.writer import run_export

        summary = run_export(settings)
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 0

    if args.command == "ai-insights":
        from recap.ai.insights import run_ai_insights

        summary = run_ai_insights(settings)
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 0

    if args.command == "all":
        from recap.enrich.runner import QuotaExceededError, run_enrich
        from recap.export.writer import run_export

        ingest_report = run_ingest(settings)
        print("Ingest complete:", ingest_report["video_events"], "videos")
        try:
            enrich_summary = run_enrich(
                settings,
                years=_parse_years(args.years),
                max_quota=args.max_quota,
                verify_shorts=args.verify_shorts,
                no_enrich=args.no_enrich,
            )
            print("Enrich complete:", enrich_summary)
        except QuotaExceededError as exc:
            print(f"Quota exceeded during enrich (progress saved); exiting 3: {exc}", file=sys.stderr)
            return 3
        export_summary = run_export(settings)
        print("Export complete:", export_summary)
        return 0

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
