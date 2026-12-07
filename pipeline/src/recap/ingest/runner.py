"""End-to-end Takeout + Mi Fitness ingestion into SQLite."""

from __future__ import annotations

import json
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from recap.config import Settings
from recap.db import clear_fact_tables, connect_db, init_schema
from recap.ingest.taxonomy import (
    ParsedWatchEvent,
    classify_search_event,
    classify_watch_event,
    parse_subscriptions_rows,
)
from recap.ingest.timezone import build_tz_timeline, lookup_tz_for_epoch


def _locate_takeout_files(takeout_dir: Path) -> tuple[Path, Path, Path]:
    watch_path = takeout_dir / "история" / "история-просмотров.json"
    search_path = takeout_dir / "история" / "история_поиска.json"
    subs_path = takeout_dir / "подписки" / "подписки.csv"
    for p in (watch_path, search_path, subs_path):
        if not p.exists():
            raise FileNotFoundError(f"Required Takeout file not found: {p}")
    return watch_path, search_path, subs_path


def run_ingest(settings: Settings) -> dict[str, Any]:
    """Parse Takeout JSON/CSV + Mi Fitness timezones and populate SQLite fact tables."""
    watch_path, search_path, subs_path = _locate_takeout_files(settings.takeout_dir)

    with watch_path.open("r", encoding="utf-8") as f:
        raw_watch: list[dict] = json.load(f)
    with search_path.open("r", encoding="utf-8") as f:
        raw_search: list[dict] = json.load(f)
    with subs_path.open("r", encoding="utf-8", newline="") as f:
        subs_rows = parse_subscriptions_rows(f)

    # 1. Classify watch events and track golden diagnostics
    parsed_watch: list[tuple[int, ParsedWatchEvent, bool]] = []
    kind_counts: dict[str, int] = defaultdict(int)
    ad_detail_records = 0
    ts_groups: dict[str, list[str]] = defaultdict(list)

    spaces_vp: set[str] = set()
    spaces_video: set[str] = set()
    spaces_occ_vp = 0

    for idx, raw in enumerate(raw_watch):
        details = raw.get("details") or []
        if any(isinstance(d, dict) and d.get("name") == "Из рекламы Google" for d in details):
            ad_detail_records += 1
        ev = classify_watch_event(raw)
        kind_counts[ev.kind] += 1
        ts_groups[ev.ts_utc].append(ev.kind)

        if ev.kind in ("video", "post") and ev.had_channel_spaces and ev.channel_name_raw is not None:
            spaces_vp.add(ev.channel_name_raw)
            spaces_occ_vp += 1
            if ev.kind == "video":
                spaces_video.add(ev.channel_name_raw)

        parsed_watch.append((idx, ev, False))

    # Duplicate timestamp breakdown
    dup_ts_extra_total = 0
    dup_ts_posts = 0
    dup_ts_videos = 0
    dup_ts_other = 0
    for kinds in ts_groups.values():
        if len(kinds) > 1:
            extra = len(kinds) - 1
            dup_ts_extra_total += extra
            if all(k == "post" for k in kinds):
                dup_ts_posts += extra
            elif all(k == "video" for k in kinds):
                dup_ts_videos += extra
            else:
                dup_ts_other += extra

    # Deduplicate video events on (ts_utc, video_id)
    seen_video_ts: set[tuple[str, str]] = set()
    dedup_removed_videos = 0
    kept_watch: list[tuple[int, ParsedWatchEvent]] = []
    for idx, ev, _ in parsed_watch:
        if ev.kind == "video" and ev.video_id:
            key = (ev.ts_utc, ev.video_id)
            if key in seen_video_ts:
                dedup_removed_videos += 1
                continue
            seen_video_ts.add(key)
        kept_watch.append((idx, ev))

    # Sort chronologically (oldest first; preserve original order tie-breaker descending raw_order since Takeout is newest-first)
    kept_watch.sort(key=lambda pair: (pair[1].epoch_sec, pair[1].ts_utc, -pair[0]))

    # Flag concurrent previews where consecutive video events share identical ts_utc with different video_ids
    video_positions = [pos for pos, (_, ev) in enumerate(kept_watch) if ev.kind == "video"]
    concurrent_preview_indices: set[int] = set()
    for p_idx in range(len(video_positions) - 1):
        pos_a = video_positions[p_idx]
        pos_b = video_positions[p_idx + 1]
        ev_a = kept_watch[pos_a][1]
        ev_b = kept_watch[pos_b][1]
        if ev_a.ts_utc == ev_b.ts_utc and ev_a.video_id != ev_b.video_id:
            concurrent_preview_indices.add(pos_a)

    # 2. Build canonical channel catalog (latest stripped name from watch/post, fallback subscription)
    subs_map = {cid: title for cid, _, title in subs_rows}
    latest_name: dict[str, tuple[int, str]] = {}
    first_seen: dict[str, int] = {}
    last_seen: dict[str, int] = {}
    all_channel_ids: set[str] = set(subs_map.keys())
    video_channel_ids: set[str] = set()
    vp_channel_ids: set[str] = set()
    video_2026_cids: set[str] = set()
    vp_2026_cids: set[str] = set()
    unique_video_ids: set[str] = set()
    unavailable_videos = 0
    video_youtube = 0
    video_music = 0

    for _, ev in kept_watch:
        if ev.kind == "video":
            if ev.platform == "music":
                video_music += 1
            else:
                video_youtube += 1
            if ev.video_id:
                unique_video_ids.add(ev.video_id)
            if ev.unavailable:
                unavailable_videos += 1
        if ev.kind in ("video", "post") and ev.channel_id:
            cid = ev.channel_id
            all_channel_ids.add(cid)
            vp_channel_ids.add(cid)
            if ev.kind == "video":
                video_channel_ids.add(cid)
            if ev.year_utc == 2026:
                vp_2026_cids.add(cid)
                if ev.kind == "video":
                    video_2026_cids.add(cid)
            first_seen[cid] = min(first_seen.get(cid, ev.epoch_sec), ev.epoch_sec)
            last_seen[cid] = max(last_seen.get(cid, ev.epoch_sec), ev.epoch_sec)
            if ev.channel_name:
                prev = latest_name.get(cid)
                if prev is None or ev.epoch_sec >= prev[0]:
                    latest_name[cid] = (ev.epoch_sec, ev.channel_name)

    channel_rows: list[tuple[str, str, int | None, int | None, int, int]] = []
    renamed_count = 0
    for cid in sorted(all_channel_ids):
        hist_title = latest_name[cid][1] if cid in latest_name else None
        sub_title = subs_map.get(cid)
        canonical = hist_title or sub_title or cid
        is_sub = 1 if cid in subs_map else 0
        renamed = 1 if (hist_title and sub_title and hist_title != sub_title) else 0
        if renamed:
            renamed_count += 1
        channel_rows.append((cid, canonical, first_seen.get(cid), last_seen.get(cid), is_sub, renamed))

    canonical_by_cid = {row[0]: row[1] for row in channel_rows}

    # 3. Search history
    parsed_search = [classify_search_event(raw) for raw in raw_search]
    parsed_search.sort(key=lambda s: s.epoch_sec)
    search_counts: dict[str, int] = defaultdict(int)
    norm_queries: set[str] = set()
    music_searches = 0
    for s in parsed_search:
        search_counts[s.kind] += 1
        if s.kind == "search":
            if s.query_norm:
                norm_queries.add(s.query_norm)
            if s.platform == "music":
                music_searches += 1

    # 4. Timezone timeline spanning full watch/search date range
    all_epochs = [ev.epoch_sec for _, ev in kept_watch] + [s.epoch_sec for s in parsed_search]
    min_day = datetime.fromtimestamp(min(all_epochs), tz=timezone.utc).date().isoformat() if all_epochs else "2020-01-01"
    max_day = datetime.fromtimestamp(max(all_epochs), tz=timezone.utc).date().isoformat() if all_epochs else "2026-12-31"
    tz_result = build_tz_timeline(
        settings.mi_fitness_dir,
        start_day=min_day,
        end_day=max_day,
        tz_config=settings.tz_config,
    )

    tz_status_counts: dict[str, int] = defaultdict(int)
    tz_offset_counts: dict[int, int] = defaultdict(int)
    covered_videos = 0
    for _, ev in kept_watch:
        if ev.kind == "video":
            tz_entry = lookup_tz_for_epoch(ev.epoch_sec, tz_result.by_day)
            tz_status_counts[tz_entry.status] += 1
            tz_offset_counts[tz_entry.offset_min] += 1
            covered_videos += 1

    tz_coverage_pct = round((covered_videos / max(1, kind_counts["video"])) * 100.0, 2)

    # 5. Persist into SQLite without disturbing API cache
    with connect_db(settings.db_path) as conn:
        init_schema(conn)
        clear_fact_tables(conn)

        conn.executemany(
            """
            INSERT INTO watch_events (
                ts_utc, epoch_sec, year_utc, kind, platform, is_ad, unavailable,
                is_concurrent_preview, video_id, channel_id, channel_name,
                title, title_url, page_domain, page_package, raw_order
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    ev.ts_utc,
                    ev.epoch_sec,
                    ev.year_utc,
                    ev.kind,
                    ev.platform,
                    1 if ev.is_ad else 0,
                    1 if ev.unavailable else 0,
                    1 if pos in concurrent_preview_indices else 0,
                    ev.video_id,
                    ev.channel_id,
                    canonical_by_cid.get(ev.channel_id, ev.channel_name) if ev.channel_id else ev.channel_name,
                    ev.title,
                    ev.title_url,
                    ev.page_domain,
                    ev.page_package,
                    raw_idx,
                )
                for pos, (raw_idx, ev) in enumerate(kept_watch)
            ],
        )

        conn.executemany(
            """
            INSERT INTO search_events (
                ts_utc, epoch_sec, year_utc, kind, platform, query_raw, query_norm
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (s.ts_utc, s.epoch_sec, s.year_utc, s.kind, s.platform, s.query_raw, s.query_norm)
                for s in parsed_search
            ],
        )

        conn.executemany(
            "INSERT INTO subscriptions (channel_id, channel_url, channel_title) VALUES (?, ?, ?)",
            subs_rows,
        )

        conn.executemany(
            """
            INSERT INTO channels_catalog (
                channel_id, canonical_title, first_seen_epoch, last_seen_epoch, is_subscribed, renamed_from_sub
            ) VALUES (?, ?, ?, ?, ?, ?)
            """,
            channel_rows,
        )

        conn.executemany(
            "INSERT INTO tz_timeline (day, offset_min, status, label, source_detail) VALUES (?, ?, ?, ?, ?)",
            [
                (e.day, e.offset_min, e.status, e.label, e.source_detail)
                for e in sorted(tz_result.by_day.values(), key=lambda x: x.day)
            ],
        )

        subs_set = set(subs_map.keys())
        report: dict[str, Any] = {
            "raw_watch_records": len(raw_watch),
            "video_events": kind_counts["video"] - dedup_removed_videos,
            "video_youtube": video_youtube,
            "video_music": video_music,
            "ad_events": kind_counts["ad"],
            "ad_detail_records": ad_detail_records,
            "post_events": kind_counts["post"],
            "page_click_events": kind_counts["page_click"],
            "survey_events": kind_counts["survey"],
            "unknown_watch_events": kind_counts["unknown"],
            "unique_video_ids": len(unique_video_ids),
            "unique_video_channel_ids": len(video_channel_ids),
            "unavailable_videos": unavailable_videos,
            "channel_spaces_unique_vp": len(spaces_vp),
            "channel_spaces_unique_video": len(spaces_video),
            "channel_spaces_occurrences_vp": spaces_occ_vp,
            "raw_search_records": len(raw_search),
            "real_searches": search_counts["search"],
            "unique_norm_searches": len(norm_queries),
            "music_searches": music_searches,
            "search_ad_videos": search_counts["ad_video"],
            "search_ad_pages": search_counts["ad_page"],
            "search_ad_surveys": search_counts["ad_survey"],
            "subscriptions_total": len(subs_set),
            "subs_watched_video_all_time": len(subs_set & video_channel_ids),
            "subs_watched_vp_all_time": len(subs_set & vp_channel_ids),
            "subs_ghosts_all_time": len(subs_set - video_channel_ids),
            "channels_renamed_from_sub": renamed_count,
            "channels_2026_vp": len(vp_2026_cids),
            "channels_2026_video": len(video_2026_cids),
            "subs_2026_vp": len(subs_set & vp_2026_cids),
            "subs_2026_video": len(subs_set & video_2026_cids),
            "unsub_2026_vp": len(vp_2026_cids - subs_set),
            "unsub_2026_video": len(video_2026_cids - subs_set),
            "dup_ts_extra_total": dup_ts_extra_total,
            "dup_ts_posts": dup_ts_posts,
            "dup_ts_videos": dup_ts_videos,
            "dup_ts_other": dup_ts_other,
            "dedup_removed_videos": dedup_removed_videos,
            "concurrent_previews": len(concurrent_preview_indices),
            "tz_aggregated_days": tz_result.stats.aggregated_days,
            "tz_fitness_days": tz_result.stats.fitness_days,
            "tz_merged_raw_days": tz_result.stats.merged_raw_days,
            "tz_used_fallback": tz_result.stats.used_fallback,
            "tz_coverage_pct": tz_coverage_pct,
            "tz_videos_by_status": dict(tz_status_counts),
            "tz_videos_by_offset_min": {str(k): v for k, v in tz_offset_counts.items()},
        }

        conn.executemany(
            "INSERT INTO ingest_report (key, value_json) VALUES (?, ?)",
            [(k, json.dumps(v, ensure_ascii=False)) for k, v in report.items()],
        )
        conn.commit()

    return report
