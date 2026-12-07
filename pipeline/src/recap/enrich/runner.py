"""Resumable SQLite-cached enrichment orchestrator (2026 -> 2020 -> remaining subscriptions)."""

from __future__ import annotations

import json
import sqlite3
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, TypeVar

import httpx

from recap.config import Settings
from recap.db import connect_db, init_schema
from recap.enrich.api import QuotaExceededError, YouTubeApiClient
from recap.enrich.shorts_verify import classify_shorts_tier1, verify_short_head

BATCH_SIZE = 50
_T = TypeVar("_T")
_R = TypeVar("_R")


def _stale_cutoff_iso(refresh_older_than_days: int | None) -> str | None:
    if refresh_older_than_days is None:
        return None
    return (datetime.now(timezone.utc) - timedelta(days=refresh_older_than_days)).isoformat()


def _build_year_and_cache_filter(
    years: list[int] | None,
    stale_cutoff: str | None,
    cache_alias: str,
    pk_col: str,
) -> tuple[str, str, list[Any]]:
    year_filter = ""
    params: list[Any] = []
    if years:
        placeholders = ",".join("?" for _ in years)
        year_filter = f"AND w.year_utc IN ({placeholders})"
        params.extend(years)
    if stale_cutoff is None:
        cache_clause = f"{cache_alias}.{pk_col} IS NULL"
    else:
        cache_clause = f"({cache_alias}.{pk_col} IS NULL OR {cache_alias}.fetched_at < ?)"
        params.append(stale_cutoff)
    return year_filter, cache_clause, params


def _select_pending_videos(
    conn: sqlite3.Connection,
    years: list[int] | None,
    stale_cutoff: str | None,
) -> list[tuple[str, str]]:
    """Return `(video_id, latest_watch_day)` ordered newest-watched first (2026 -> 2020)."""
    year_filter, cache_clause, params = _build_year_and_cache_filter(years, stale_cutoff, "vc", "video_id")
    sql = f"""
        SELECT
            w.video_id,
            MAX(w.epoch_sec) AS max_epoch,
            SUBSTR(MAX(w.ts_utc), 1, 10) AS latest_day
        FROM watch_events w
        LEFT JOIN video_cache vc ON vc.video_id = w.video_id
        WHERE w.kind = 'video'
          AND w.video_id IS NOT NULL
          {year_filter}
          AND {cache_clause}
        GROUP BY w.video_id
        ORDER BY max_epoch DESC
    """
    rows = conn.execute(sql, params).fetchall()
    return [(str(r["video_id"]), str(r["latest_day"])) for r in rows]


def _select_pending_channels(
    conn: sqlite3.Connection,
    years: list[int] | None,
    stale_cutoff: str | None,
) -> list[str]:
    """Return channel IDs ordered by most recently watched (2026 -> 2020), then remaining subscriptions."""
    year_filter, cache_clause, params = _build_year_and_cache_filter(years, stale_cutoff, "cc", "channel_id")
    watched_sql = f"""
        SELECT
            w.channel_id,
            MAX(w.epoch_sec) AS max_epoch
        FROM watch_events w
        LEFT JOIN channel_cache cc ON cc.channel_id = w.channel_id
        WHERE w.kind IN ('video', 'post')
          AND w.channel_id IS NOT NULL
          {year_filter}
          AND {cache_clause}
        GROUP BY w.channel_id
        ORDER BY max_epoch DESC
    """
    watched_cids = [str(r["channel_id"]) for r in conn.execute(watched_sql, params).fetchall()]
    seen = set(watched_cids)

    stale_clause = "cc.channel_id IS NULL" if stale_cutoff is None else "(cc.channel_id IS NULL OR cc.fetched_at < ?)"
    extra_params = [] if stale_cutoff is None else [stale_cutoff]

    for r in conn.execute(
        f"SELECT DISTINCT vc.channel_id FROM video_cache vc LEFT JOIN channel_cache cc ON cc.channel_id = vc.channel_id "
        f"WHERE vc.channel_id IS NOT NULL AND {stale_clause}",
        extra_params,
    ).fetchall():
        cid = str(r["channel_id"])
        if cid not in seen:
            seen.add(cid)
            watched_cids.append(cid)

    if not years:
        for r in conn.execute(
            f"SELECT s.channel_id FROM subscriptions s LEFT JOIN channel_cache cc ON cc.channel_id = s.channel_id WHERE {stale_clause}",
            extra_params,
        ).fetchall():
            cid = str(r["channel_id"])
            if cid not in seen:
                seen.add(cid)
                watched_cids.append(cid)

    return watched_cids


def _sync_categories(conn: sqlite3.Connection, api: YouTubeApiClient, max_quota: int) -> int:
    existing = conn.execute("SELECT COUNT(*) FROM video_categories").fetchone()[0]
    if existing > 0 or max_quota < 2:
        return 0
    ru = dict(api.fetch_categories("RU"))
    us = dict(api.fetch_categories("US"))
    all_ids = sorted(set(ru.keys()) | set(us.keys()))
    conn.executemany(
        "INSERT OR REPLACE INTO video_categories(category_id, title_ru, title_en) VALUES (?, ?, ?)",
        [(cid, ru.get(cid), us.get(cid)) for cid in all_ids],
    )
    conn.commit()
    return 2


def _run_waves(
    chunks: list[_T],
    workers: int,
    fetch_fn: Callable[[_T], _R],
    handle_fn: Callable[[_R, int], None],
) -> None:
    """Execute chunks in bounded priority-ordered waves so commits and quota caps stay strict."""
    if workers == 1:
        for idx, chunk in enumerate(chunks):
            handle_fn(fetch_fn(chunk), idx)
        return
    wave_size = workers * 4
    for w_start in range(0, len(chunks), wave_size):
        wave = chunks[w_start : w_start + wave_size]
        with ThreadPoolExecutor(max_workers=workers) as ex:
            for offset_i, res in enumerate(ex.map(fetch_fn, wave)):
                handle_fn(res, w_start + offset_i)


def run_enrich(
    settings: Settings,
    *,
    years: list[int] | None = None,
    max_quota: int = 9000,
    refresh_older_than_days: int | None = None,
    verify_shorts: bool = False,
    no_enrich: bool = False,
    client: httpx.Client | None = None,
    sleep_fn: Callable[[float], None] = time.sleep,
    progress_every: int = 100,
    max_workers: int = 6,
) -> dict[str, Any]:
    """Run resumable YouTube Data API v3 enrichment and optional Shorts HEAD verification."""
    if no_enrich or not settings.youtube_api_key:
        return {
            "skipped": True,
            "reason": "no-enrich flag" if no_enrich else "missing YOUTUBE_DATA_API_V3",
            "quota_used": 0,
            "videos_fetched": 0,
            "videos_ok": 0,
            "videos_not_found": 0,
            "channels_fetched": 0,
            "shorts_verified": 0,
        }

    stale_cutoff = _stale_cutoff_iso(refresh_older_than_days)
    owns_client = client is None
    workers = 1 if client is not None else max(1, max_workers)
    thread_local = threading.local()
    created_clients: list[httpx.Client] = []
    clients_lock = threading.Lock()

    def get_http_client() -> httpx.Client:
        if client is not None:
            return client
        c = getattr(thread_local, "client", None)
        if c is None:
            c = httpx.Client(timeout=20.0)
            thread_local.client = c
            with clients_lock:
                created_clients.append(c)
        return c

    videos_fetched = 0
    videos_ok = 0
    videos_not_found = 0
    channels_fetched = 0
    shorts_verified = 0
    quota_used = 0
    quota_cap_reached = False

    try:
        api_key = settings.youtube_api_key
        with connect_db(settings.db_path) as conn:
            init_schema(conn)
            main_api = YouTubeApiClient(api_key, get_http_client(), sleep_fn=sleep_fn)
            quota_used += _sync_categories(conn, main_api, max_quota)

            pending_videos = _select_pending_videos(conn, years, stale_cutoff)
            now_iso = datetime.now(timezone.utc).isoformat()
            video_chunks = [pending_videos[i : i + BATCH_SIZE] for i in range(0, len(pending_videos), BATCH_SIZE)]
            available_batches = max(0, max_quota - quota_used)
            if len(video_chunks) > available_batches:
                video_chunks = video_chunks[:available_batches]
                quota_cap_reached = True

            def fetch_video_chunk(chunk: list[tuple[str, str]]) -> tuple[list[tuple[str, str]], dict[str, dict[str, Any]]]:
                worker_api = YouTubeApiClient(api_key, get_http_client(), sleep_fn=sleep_fn)
                return chunk, worker_api.fetch_videos_batch([vid for vid, _ in chunk])

            def process_video_result(res: tuple[list[tuple[str, str]], dict[str, dict[str, Any]]], batch_idx: int) -> None:
                nonlocal videos_fetched, videos_ok, videos_not_found, quota_used
                chunk, found = res
                quota_used += 1
                id_to_day = dict(chunk)
                rows = []
                for vid, _ in chunk:
                    item = found.get(vid)
                    if item is None:
                        videos_not_found += 1
                        rows.append(
                            (vid, "not_found", None, None, None, None, None, None, None, None, None, None, None, None, None, 0, "unknown", None, now_iso)
                        )
                    else:
                        videos_ok += 1
                        tier1 = classify_shorts_tier1(
                            duration_sec=item["duration_sec"],
                            is_live_or_vod=item["is_live_or_vod"],
                            title=item["title"],
                            tags=item["tags"],
                            latest_watch_day=id_to_day[vid],
                            published_at=item["published_at"],
                        )
                        rows.append(
                            (
                                vid,
                                "ok",
                                item["title"],
                                item["channel_id"],
                                item["channel_title"],
                                item["published_at"],
                                item["duration_sec"],
                                item["category_id"],
                                json.dumps(item["tags"], ensure_ascii=False),
                                json.dumps(item["topic_categories"], ensure_ascii=False),
                                item["default_audio_language"],
                                item["view_count"],
                                item["like_count"],
                                item["comment_count"],
                                item["thumbnail_url"],
                                1 if item["is_live_or_vod"] else 0,
                                tier1,
                                None,
                                now_iso,
                            )
                        )
                    videos_fetched += 1

                conn.executemany(
                    """
                    INSERT OR REPLACE INTO video_cache (
                        video_id, status, title, channel_id, channel_title, published_at,
                        duration_sec, category_id, tags_json, topic_categories_json,
                        default_audio_language, view_count, like_count, comment_count,
                        thumbnail_url, is_live_or_vod, shorts_status, shorts_verified_at, fetched_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    rows,
                )
                conn.commit()
                if progress_every and (batch_idx + 1) % progress_every == 0:
                    print(f"[enrich] videos {(batch_idx + 1) * BATCH_SIZE}/{len(pending_videos)} (quota={quota_used})", flush=True)

            _run_waves(video_chunks, workers, fetch_video_chunk, process_video_result)

            pending_channels = _select_pending_channels(conn, years, stale_cutoff)
            channel_chunks = [pending_channels[i : i + BATCH_SIZE] for i in range(0, len(pending_channels), BATCH_SIZE)]
            available_ch_batches = max(0, max_quota - quota_used)
            if len(channel_chunks) > available_ch_batches:
                channel_chunks = channel_chunks[:available_ch_batches]
                quota_cap_reached = True

            def fetch_channel_chunk(chunk: list[str]) -> tuple[list[str], dict[str, dict[str, Any]]]:
                worker_api = YouTubeApiClient(api_key, get_http_client(), sleep_fn=sleep_fn)
                return chunk, worker_api.fetch_channels_batch(chunk)

            def process_channel_result(res: tuple[list[str], dict[str, dict[str, Any]]], batch_idx: int) -> None:
                nonlocal channels_fetched, quota_used
                chunk, found = res
                quota_used += 1
                rows = []
                for cid in chunk:
                    item = found.get(cid)
                    if item is None:
                        rows.append((cid, "not_found", None, None, None, None, None, None, None, None, None, now_iso))
                    else:
                        rows.append(
                            (
                                cid,
                                "ok",
                                item["title"],
                                item["custom_url"],
                                item["country"],
                                item["published_at"],
                                item["subscriber_count"],
                                item["view_count"],
                                item["video_count"],
                                item["thumbnail_url"],
                                json.dumps(item["topic_categories"], ensure_ascii=False),
                                now_iso,
                            )
                        )
                    channels_fetched += 1

                conn.executemany(
                    """
                    INSERT OR REPLACE INTO channel_cache (
                        channel_id, status, title, custom_url, country, published_at,
                        subscriber_count, view_count, video_count, thumbnail_url,
                        topic_categories_json, fetched_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    rows,
                )
                conn.commit()
                if progress_every and (batch_idx + 1) % progress_every == 0:
                    print(f"[enrich] channels {(batch_idx + 1) * BATCH_SIZE}/{len(pending_channels)} (quota={quota_used})", flush=True)

            _run_waves(channel_chunks, workers, fetch_channel_chunk, process_channel_result)

            if verify_shorts:
                ambig_rows = [
                    str(r["video_id"])
                    for r in conn.execute(
                        "SELECT video_id FROM video_cache WHERE status='ok' AND shorts_status='ambiguous' AND shorts_verified_at IS NULL"
                    ).fetchall()
                ]
                verified_at = datetime.now(timezone.utc).isoformat()
                if workers == 1:
                    updates = [(verify_short_head(vid, get_http_client()), verified_at, vid) for vid in ambig_rows]
                else:
                    def check_head(vid: str) -> tuple[str, str, str]:
                        return (verify_short_head(vid, get_http_client()), verified_at, vid)

                    with ThreadPoolExecutor(max_workers=min(10, workers * 2)) as ex:
                        updates = list(ex.map(check_head, ambig_rows))
                shorts_verified = len(updates)
                if updates:
                    conn.executemany(
                        "UPDATE video_cache SET shorts_status=?, shorts_verified_at=? WHERE video_id=?",
                        updates,
                    )
                    conn.commit()

        return {
            "skipped": False,
            "quota_used": quota_used,
            "quota_cap_reached": quota_cap_reached,
            "videos_fetched": videos_fetched,
            "videos_ok": videos_ok,
            "videos_not_found": videos_not_found,
            "channels_fetched": channels_fetched,
            "shorts_verified": shorts_verified,
        }
    finally:
        if owns_client:
            for c in created_clients:
                c.close()
