"""SQLite schema and connection helpers separating Takeout facts from persistent API cache."""

from __future__ import annotations

import sqlite3
from pathlib import Path


def connect_db(db_path: Path) -> sqlite3.Connection:
    """Open SQLite connection with WAL mode and foreign keys disabled for bulk ingest speed."""
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    return conn


def init_schema(conn: sqlite3.Connection) -> None:
    """Create both Takeout fact tables and persistent API/AI cache tables if missing."""
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS watch_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ts_utc TEXT NOT NULL,
            epoch_sec INTEGER NOT NULL,
            year_utc INTEGER NOT NULL,
            kind TEXT NOT NULL,
            platform TEXT NOT NULL,
            is_ad INTEGER NOT NULL,
            unavailable INTEGER NOT NULL,
            is_concurrent_preview INTEGER NOT NULL DEFAULT 0,
            video_id TEXT,
            channel_id TEXT,
            channel_name TEXT,
            title TEXT,
            title_url TEXT,
            page_domain TEXT,
            page_package TEXT,
            raw_order INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_watch_epoch ON watch_events(epoch_sec);
        CREATE INDEX IF NOT EXISTS idx_watch_year_kind ON watch_events(year_utc, kind);
        CREATE INDEX IF NOT EXISTS idx_watch_video ON watch_events(video_id);
        CREATE INDEX IF NOT EXISTS idx_watch_channel ON watch_events(channel_id);

        CREATE TABLE IF NOT EXISTS search_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ts_utc TEXT NOT NULL,
            epoch_sec INTEGER NOT NULL,
            year_utc INTEGER NOT NULL,
            kind TEXT NOT NULL,
            platform TEXT NOT NULL,
            query_raw TEXT,
            query_norm TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_search_epoch ON search_events(epoch_sec);
        CREATE INDEX IF NOT EXISTS idx_search_kind ON search_events(kind);

        CREATE TABLE IF NOT EXISTS subscriptions (
            channel_id TEXT PRIMARY KEY,
            channel_url TEXT NOT NULL,
            channel_title TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS channels_catalog (
            channel_id TEXT PRIMARY KEY,
            canonical_title TEXT NOT NULL,
            first_seen_epoch INTEGER,
            last_seen_epoch INTEGER,
            is_subscribed INTEGER NOT NULL DEFAULT 0,
            renamed_from_sub INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS tz_timeline (
            day TEXT PRIMARY KEY,
            offset_min INTEGER NOT NULL,
            status TEXT NOT NULL,
            label TEXT NOT NULL,
            source_detail TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS ingest_report (
            key TEXT PRIMARY KEY,
            value_json TEXT NOT NULL
        );

        -- Persistent API & AI caches: NEVER wiped during ingest!
        CREATE TABLE IF NOT EXISTS video_cache (
            video_id TEXT PRIMARY KEY,
            status TEXT NOT NULL,
            title TEXT,
            channel_id TEXT,
            channel_title TEXT,
            published_at TEXT,
            duration_sec INTEGER,
            category_id TEXT,
            tags_json TEXT,
            topic_categories_json TEXT,
            default_audio_language TEXT,
            view_count INTEGER,
            like_count INTEGER,
            comment_count INTEGER,
            thumbnail_url TEXT,
            is_live_or_vod INTEGER NOT NULL DEFAULT 0,
            shorts_status TEXT NOT NULL DEFAULT 'unknown',
            shorts_verified_at TEXT,
            fetched_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS channel_cache (
            channel_id TEXT PRIMARY KEY,
            status TEXT NOT NULL,
            title TEXT,
            custom_url TEXT,
            country TEXT,
            published_at TEXT,
            subscriber_count INTEGER,
            view_count INTEGER,
            video_count INTEGER,
            thumbnail_url TEXT,
            topic_categories_json TEXT,
            fetched_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS video_categories (
            category_id TEXT PRIMARY KEY,
            title_ru TEXT,
            title_en TEXT
        );

        CREATE TABLE IF NOT EXISTS ai_insights_cache (
            cache_key TEXT PRIMARY KEY,
            scope TEXT NOT NULL,
            model TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        """
    )
    conn.commit()


def clear_fact_tables(conn: sqlite3.Connection) -> None:
    """Clear only rebuildable Takeout fact tables, leaving API/AI caches intact."""
    conn.executescript(
        """
        DELETE FROM watch_events;
        DELETE FROM search_events;
        DELETE FROM subscriptions;
        DELETE FROM channels_catalog;
        DELETE FROM tz_timeline;
        DELETE FROM ingest_report;
        """
    )
    conn.commit()
