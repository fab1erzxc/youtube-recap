"""Dictionary-encoded JSON chunk writer (`manifest.json` + `years/{year}.json`)."""

from __future__ import annotations

import json
import sqlite3
from collections import defaultdict
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

from recap.config import Settings
from recap.db import connect_db
from recap.export.topics import CLUSTER_ID_TO_IDX, TOPIC_CLUSTERS, detect_language, map_topic_cluster
from recap.export.watch_time import compute_watch_times, default_session_end_cap
from recap.ingest.timezone import TzDayEntry, collapse_intervals, lookup_tz_for_epoch

FLAG_IS_SHORT = 1
FLAG_IS_VERIFIED_SHORT = 2
FLAG_IS_LIVE_OR_VOD = 4
FLAG_UNAVAILABLE = 8
FLAG_API_OK = 16


def _epoch_day_from_iso(iso_str: str | None) -> int | None:
    if not iso_str:
        return None
    try:
        d = date.fromisoformat(iso_str[:10])
        return (d - date(1970, 1, 1)).days
    except ValueError:
        return None


def _parse_json_list(raw: str | None) -> list[str]:
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
        return [str(x) for x in parsed] if isinstance(parsed, list) else []
    except json.JSONDecodeError:
        return []


def run_export(settings: Settings) -> dict[str, Any]:
    """Read SQLite facts + API caches, compute Smart Watch Time & topics, and emit `public/data/`."""
    export_dir: Path = settings.export_dir
    years_dir = export_dir / "years"
    years_dir.mkdir(parents=True, exist_ok=True)

    with connect_db(settings.db_path) as conn:
        # 1. Load report & metadata
        report_rows = conn.execute("SELECT key, value_json FROM ingest_report").fetchall()
        totals = {str(r["key"]): json.loads(r["value_json"]) for r in report_rows}

        cat_rows = conn.execute("SELECT category_id, title_ru, title_en FROM video_categories").fetchall()
        categories = {
            str(r["category_id"]): {"ru": r["title_ru"] or r["title_en"] or str(r["category_id"]), "en": r["title_en"] or ""}
            for r in cat_rows
        }

        tz_rows = conn.execute("SELECT day, offset_min, status, label, source_detail FROM tz_timeline ORDER BY day").fetchall()
        tz_by_day = {
            str(r["day"]): TzDayEntry(
                day=str(r["day"]),
                offset_min=int(r["offset_min"]),
                status=str(r["status"]),
                label=str(r["label"]),
                source_detail=str(r["source_detail"]),
            )
            for r in tz_rows
        }
        tz_intervals = collapse_intervals(tz_by_day)

        # 2. Load channels catalog + channel_cache + subscriptions
        ch_rows = conn.execute(
            """
            SELECT
                cat.channel_id,
                cat.canonical_title,
                cat.is_subscribed,
                cc.status AS api_status,
                cc.title AS api_title,
                cc.subscriber_count,
                cc.country,
                cc.thumbnail_url,
                cc.video_count
            FROM channels_catalog cat
            LEFT JOIN channel_cache cc ON cc.channel_id = cat.channel_id
            """
        ).fetchall()
        channel_info: dict[str, dict[str, Any]] = {}
        for r in ch_rows:
            cid = str(r["channel_id"])
            title = (r["canonical_title"] or r["api_title"] or cid).strip()
            channel_info[cid] = {
                "channel_id": cid,
                "title": title,
                "subscriber_count": r["subscriber_count"],
                "country": r["country"],
                "avatar_url": r["thumbnail_url"],
                "video_count": r["video_count"],
                "is_subscribed": int(r["is_subscribed"]),
            }

        # Include any channel present only in channel_cache
        extra_cc = conn.execute(
            "SELECT channel_id, title, subscriber_count, country, thumbnail_url, video_count FROM channel_cache"
        ).fetchall()
        for r in extra_cc:
            cid = str(r["channel_id"])
            if cid not in channel_info:
                channel_info[cid] = {
                    "channel_id": cid,
                    "title": (r["title"] or cid).strip(),
                    "subscriber_count": r["subscriber_count"],
                    "country": r["country"],
                    "avatar_url": r["thumbnail_url"],
                    "video_count": r["video_count"],
                    "is_subscribed": 0,
                }

        # 3. Load video_cache
        vc_rows = conn.execute("SELECT * FROM video_cache").fetchall()
        video_cache: dict[str, sqlite3.Row] = {str(r["video_id"]): r for r in vc_rows}

        # 4. Load chronologically ordered video watch events for global Smart Watch Time
        video_events = conn.execute(
            """
            SELECT id, ts_utc, epoch_sec, year_utc, platform, unavailable, is_concurrent_preview,
                   video_id, channel_id, channel_name, title
            FROM watch_events
            WHERE kind = 'video'
            ORDER BY epoch_sec ASC, id ASC
            """
        ).fetchall()

        wt_inputs: list[dict[str, object]] = []
        for ev in video_events:
            vid = ev["video_id"]
            vc = video_cache.get(str(vid)) if vid else None
            duration_sec = int(vc["duration_sec"]) if (vc and vc["duration_sec"] is not None) else None
            shorts_status = str(vc["shorts_status"]) if vc else "unknown"
            is_short = shorts_status in ("short", "verified_short")
            wt_inputs.append(
                {
                    "epoch_sec": int(ev["epoch_sec"]),
                    "duration_sec": duration_sec,
                    "is_short": is_short,
                    "is_concurrent_preview": bool(ev["is_concurrent_preview"]),
                }
            )

        wt_estimates = compute_watch_times(wt_inputs, settings.watch_time)

        # Group other events by year_utc
        posts_by_year: dict[int, list[sqlite3.Row]] = defaultdict(list)
        ads_by_year: dict[int, list[int]] = defaultdict(list)
        clicks_by_year: dict[int, list[sqlite3.Row]] = defaultdict(list)
        searches_by_year: dict[int, list[sqlite3.Row]] = defaultdict(list)

        for r in conn.execute(
            "SELECT year_utc, epoch_sec, kind, channel_id, channel_name, title, page_domain, page_package FROM watch_events WHERE kind != 'video' ORDER BY epoch_sec ASC, id ASC"
        ).fetchall():
            yr = int(r["year_utc"])
            if r["kind"] == "post":
                posts_by_year[yr].append(r)
            elif r["kind"] == "ad":
                ads_by_year[yr].append(int(r["epoch_sec"]))
            elif r["kind"] == "page_click":
                clicks_by_year[yr].append(r)

        for r in conn.execute(
            "SELECT year_utc, epoch_sec, platform, query_raw FROM search_events WHERE kind = 'search' AND query_raw IS NOT NULL ORDER BY epoch_sec ASC, id ASC"
        ).fetchall():
            searches_by_year[int(r["year_utc"])].append(r)

    # 5. Partition video events by year_utc & build dictionary-encoded year chunks
    videos_by_year: dict[int, list[tuple[sqlite3.Row, Any]]] = defaultdict(list)
    for ev, est in zip(video_events, wt_estimates):
        videos_by_year[int(ev["year_utc"])].append((ev, est))

    all_years = sorted(
        set(videos_by_year.keys())
        | set(posts_by_year.keys())
        | set(ads_by_year.keys())
        | set(clicks_by_year.keys())
        | set(searches_by_year.keys())
    )

    coverage_by_year: dict[str, dict[str, int]] = {}
    years_meta: list[dict[str, Any]] = []
    total_api_ok_events = 0

    for yr in all_years:
        yr_channels: list[list[Any]] = []
        cid_to_idx: dict[str, int] = {}

        def ensure_channel(cid: str | None, fallback_name: str | None = None) -> int | None:
            if not cid:
                return None
            if cid in cid_to_idx:
                return cid_to_idx[cid]
            info = channel_info.get(cid)
            if info is None:
                info = {
                    "channel_id": cid,
                    "title": (fallback_name or cid).strip(),
                    "subscriber_count": None,
                    "country": None,
                    "avatar_url": None,
                    "video_count": None,
                    "is_subscribed": 0,
                }
            idx = len(yr_channels)
            cid_to_idx[cid] = idx
            yr_channels.append(
                [
                    info["channel_id"],
                    info["title"],
                    info["subscriber_count"],
                    info["country"],
                    info["avatar_url"],
                    info["video_count"],
                    info["is_subscribed"],
                ]
            )
            return idx

        yr_videos: list[list[Any]] = []
        vid_to_idx: dict[str, int] = {}

        def ensure_video(ev: sqlite3.Row) -> int:
            raw_vid = str(ev["video_id"] or f"missing_{ev['id']}")
            if raw_vid in vid_to_idx:
                return vid_to_idx[raw_vid]

            vc = video_cache.get(raw_vid)
            api_ok = vc is not None and vc["status"] == "ok"
            unavail = bool(ev["unavailable"]) or (vc is not None and vc["status"] == "not_found" and not ev["title"])

            eff_cid = (ev["channel_id"] or (vc["channel_id"] if vc else None))
            eff_cname = ev["channel_name"] or (vc["channel_title"] if vc else None)
            ch_idx = ensure_channel(str(eff_cid) if eff_cid else None, str(eff_cname) if eff_cname else None)

            eff_title: str | None
            if ev["title"]:
                eff_title = str(ev["title"])
            elif api_ok and vc["title"]:
                eff_title = str(vc["title"])
            else:
                eff_title = None

            duration_sec = int(vc["duration_sec"]) if (vc and vc["duration_sec"] is not None) else None
            est_cap = default_session_end_cap(duration_sec, settings.watch_time)
            category_id = str(vc["category_id"]) if (vc and vc["category_id"]) else None
            tags = _parse_json_list(vc["tags_json"] if vc else None)
            topic_urls = _parse_json_list(vc["topic_categories_json"] if vc else None)
            cluster_id = map_topic_cluster(
                topic_urls=topic_urls,
                category_id=category_id,
                title=eff_title,
                tags=tags,
                channel_title=eff_cname,
            )
            cluster_idx = CLUSTER_ID_TO_IDX.get(cluster_id, CLUSTER_ID_TO_IDX["other"])
            lang = detect_language(vc["default_audio_language"] if vc else None, eff_title)
            pub_day = _epoch_day_from_iso(vc["published_at"] if vc else None)
            view_count = int(vc["view_count"]) if (vc and vc["view_count"] is not None) else None

            shorts_status = str(vc["shorts_status"]) if vc else "unknown"
            is_short = shorts_status in ("short", "verified_short")
            is_verified_short = shorts_status == "verified_short"
            is_live = bool(vc["is_live_or_vod"]) if vc else False

            flags = 0
            if is_short:
                flags |= FLAG_IS_SHORT
            if is_verified_short:
                flags |= FLAG_IS_VERIFIED_SHORT
            if is_live:
                flags |= FLAG_IS_LIVE_OR_VOD
            if unavail:
                flags |= FLAG_UNAVAILABLE
            if api_ok:
                flags |= FLAG_API_OK

            idx = len(yr_videos)
            vid_to_idx[raw_vid] = idx
            yr_videos.append(
                [
                    raw_vid,
                    eff_title,
                    ch_idx,
                    duration_sec,
                    est_cap,
                    category_id,
                    cluster_idx,
                    lang,
                    pub_day,
                    view_count,
                    flags,
                ]
            )
            return idx

        yr_events: list[list[int]] = []
        active_local_days: set[str] = set()
        resolved_videos = 0
        unavail_events = 0
        api_ok_events = 0
        music_events = 0

        for ev, est in videos_by_year.get(yr, []):
            v_idx = ensure_video(ev)
            v_flags = yr_videos[v_idx][10]
            if v_flags & FLAG_API_OK:
                api_ok_events += 1
                total_api_ok_events += 1
            if not (v_flags & FLAG_UNAVAILABLE):
                resolved_videos += 1
            else:
                unavail_events += 1

            p_flag = 1 if ev["platform"] == "music" else 0
            if p_flag:
                music_events += 1

            epoch_sec = int(ev["epoch_sec"])
            tz_entry = lookup_tz_for_epoch(epoch_sec, tz_by_day)
            local_day = datetime.fromtimestamp(epoch_sec + tz_entry.offset_min * 60, tz=timezone.utc).date().isoformat()
            active_local_days.add(local_day)

            yr_events.append([epoch_sec, v_idx, p_flag, est.gap_next_sec, est.est_watch_sec, est.confidence])

        yr_posts: list[list[Any]] = []
        for p in posts_by_year.get(yr, []):
            c_idx = ensure_channel(str(p["channel_id"]) if p["channel_id"] else None, str(p["channel_name"]) if p["channel_name"] else None)
            snippet = str(p["title"] or "").replace("\n", " ").strip()[:240]
            yr_posts.append([int(p["epoch_sec"]), c_idx, snippet])

        yr_ads = ads_by_year.get(yr, [])
        yr_clicks = [
            [int(c["epoch_sec"]), c["page_domain"], c["page_package"]]
            for c in clicks_by_year.get(yr, [])
        ]
        yr_searches = [
            [int(s["epoch_sec"]), str(s["query_raw"]), 1 if s["platform"] == "music" else 0]
            for s in searches_by_year.get(yr, [])
        ]

        chunk_payload = {
            "year": yr,
            "channels": yr_channels,
            "videos": yr_videos,
            "events": yr_events,
            "posts": yr_posts,
            "ads": yr_ads,
            "pageClicks": yr_clicks,
            "searches": yr_searches,
        }
        (years_dir / f"{yr}.json").write_text(
            json.dumps(chunk_payload, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )

        # Year metadata & partial-year period days
        total_yr_events = len(yr_events)
        coverage_by_year[str(yr)] = {
            "resolved": resolved_videos,
            "unavailable": unavail_events,
            "apiOk": api_ok_events,
            "total": total_yr_events,
        }
        if yr_events:
            first_day = datetime.fromtimestamp(yr_events[0][0], tz=timezone.utc).date().isoformat()
            last_day = datetime.fromtimestamp(yr_events[-1][0], tz=timezone.utc).date().isoformat()
            yr_start = date(yr, 1, 1)
            yr_end = date(yr, 12, 31)
            period_start = max(yr_start, date.fromisoformat(first_day)) if yr == all_years[0] else yr_start
            period_end = min(yr_end, date.fromisoformat(last_day)) if yr == all_years[-1] else yr_end
            days_in_period = (period_end - period_start).days + 1
            full_year_days = (yr_end - yr_start).days + 1
            partial = days_in_period < full_year_days
        else:
            first_day = f"{yr}-01-01"
            last_day = f"{yr}-12-31"
            days_in_period = 365
            partial = False

        years_meta.append(
            {
                "year": yr,
                "partial": partial,
                "firstDay": first_day,
                "lastDay": last_day,
                "activeDays": len(active_local_days),
                "daysInPeriod": days_in_period,
                "eventCount": total_yr_events,
                "musicEventCount": music_events,
                "postCount": len(yr_posts),
                "adCount": len(yr_ads),
                "pageClickCount": len(yr_clicks),
                "searchCount": len(yr_searches),
            }
        )

    manifest = {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "hasApiEnrichment": total_api_ok_events > 0,
        "totals": totals,
        "coverageByYear": coverage_by_year,
        "tzTimeline": [
            {
                "fromDay": iv.from_day,
                "toDay": iv.to_day,
                "offsetMin": iv.offset_min,
                "status": iv.status,
                "label": iv.label,
            }
            for iv in tz_intervals
        ],
        "categories": categories,
        "topicClusters": [
            {"id": c.id, "labelRu": c.label_ru, "color": c.color} for c in TOPIC_CLUSTERS
        ],
        "watchModelConfig": {
            "sessionGapSec": settings.watch_time.session_gap_sec,
            "quickSkipMaxSec": settings.watch_time.quick_skip_max_sec,
            "shortLoopMultiplier": settings.watch_time.short_loop_multiplier,
            "unknownDurationCapSec": settings.watch_time.unknown_duration_cap_sec,
            "sessionEndShortThresholdSec": settings.watch_time.session_end_short_threshold_sec,
            "sessionEndNormalFactor": settings.watch_time.session_end_normal_factor,
            "sessionEndLongFactor": settings.watch_time.session_end_long_factor,
            "sessionEndLongCapSec": settings.watch_time.session_end_long_cap_sec,
        },
        "years": years_meta,
    }
    (export_dir / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    return {
        "years": all_years,
        "totalVideoEvents": len(video_events),
        "totalApiOkEvents": total_api_ok_events,
        "exportDir": str(export_dir),
    }
