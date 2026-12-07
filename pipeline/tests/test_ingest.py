"""Integration tests for Takeout ingest runner: dedup, renames, cache preservation."""

from __future__ import annotations

import csv
import json
import sqlite3
from pathlib import Path

from recap.config import Settings
from recap.db import connect_db, init_schema
from recap.ingest.runner import run_ingest


def _make_takeout(root: Path) -> Path:
    takeout = root / "takeout"
    hist = takeout / "история"
    subs = takeout / "подписки"
    hist.mkdir(parents=True)
    subs.mkdir(parents=True)

    watch_items = [
        # Duplicate (ts, video_id) pair -> should dedup to 1
        {
            "header": "YouTube",
            "title": "Просмотрено видео First Video",
            "titleUrl": "https://www.youtube.com/watch?v=vid_dup",
            "subtitles": [{"name": "Old Name", "url": "https://www.youtube.com/channel/UCchan1"}],
            "time": "2024-01-01T10:00:00.000Z",
        },
        {
            "header": "YouTube",
            "title": "Просмотрено видео First Video",
            "titleUrl": "https://www.youtube.com/watch?v=vid_dup",
            "subtitles": [{"name": "Old Name", "url": "https://www.youtube.com/channel/UCchan1"}],
            "time": "2024-01-01T10:00:00.000Z",
        },
        # Concurrent preview: same ts, different video_id + newer channel name with trailing spaces
        {
            "header": "YouTube",
            "title": "Просмотрено видео Second Video",
            "titleUrl": "https://www.youtube.com/watch?v=vid_a",
            "subtitles": [{"name": "New Name ", "url": "https://www.youtube.com/channel/UCchan1"}],
            "time": "2025-05-01T12:00:00.000Z",
        },
        {
            "header": "YouTube",
            "title": "Просмотрено видео Third Video",
            "titleUrl": "https://www.youtube.com/watch?v=vid_b",
            "subtitles": [{"name": "New Name ", "url": "https://www.youtube.com/channel/UCchan1"}],
            "time": "2025-05-01T12:00:00.000Z",
        },
    ]
    (hist / "история-просмотров.json").write_text(json.dumps(watch_items, ensure_ascii=False), encoding="utf-8")

    search_items = [
        {
            "header": "YouTube",
            "title": "Выполнен поиск synthetic query",
            "titleUrl": "https://www.youtube.com/results?search_query=synthetic+query",
            "time": "2025-05-01T11:58:00.000Z",
        }
    ]
    (hist / "история_поиска.json").write_text(json.dumps(search_items, ensure_ascii=False), encoding="utf-8")

    with (subs / "подписки.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["Идентификатор канала", "URL канала", "Название канала"])
        w.writerow(["UCchan1", "http://www.youtube.com/channel/UCchan1", "Old Name"])
        w.writerow(["UCghost", "http://www.youtube.com/channel/UCghost", "Ghost Channel"])
        w.writerow([])

    return takeout


def test_ingest_dedups_canonicalizes_and_preserves_api_cache(tmp_path: Path) -> None:
    takeout = _make_takeout(tmp_path)
    db_path = tmp_path / "data" / "recap.db"
    settings = Settings(
        repo_root=tmp_path,
        takeout_dir=takeout,
        mi_fitness_dir=tmp_path / "no_fitness",
        db_path=db_path,
        export_dir=tmp_path / "public" / "data",
        youtube_api_key=None,
        llm_base_url="https://api.openai.com/v1",
        llm_api_key=None,
        llm_model="gpt-4o-mini",
    )

    # Pre-seed video_cache to confirm ingest never deletes API cache
    with connect_db(db_path) as conn:
        init_schema(conn)
        conn.execute(
            "INSERT INTO video_cache(video_id, status, title, fetched_at) VALUES (?, ?, ?, ?)",
            ("vid_a", "ok", "Cached API Title", "2026-12-01T00:00:00Z"),
        )
        conn.commit()

    report = run_ingest(settings)
    assert report["raw_watch_records"] == 4
    assert report["dedup_removed_videos"] == 1
    assert report["video_events"] == 3

    with sqlite3.connect(db_path) as conn:
        # API cache preserved
        row = conn.execute("SELECT title FROM video_cache WHERE video_id='vid_a'").fetchone()
        assert row == ("Cached API Title",)

        # Channel canonicalized to latest stripped name and flagged as renamed
        ch = conn.execute(
            "SELECT canonical_title, is_subscribed, renamed_from_sub FROM channels_catalog WHERE channel_id='UCchan1'"
        ).fetchone()
        assert ch == ("New Name", 1, 1)

        # Concurrent preview flagged on one of the two same-timestamp videos
        previews = conn.execute("SELECT COUNT(*) FROM watch_events WHERE is_concurrent_preview=1").fetchone()[0]
        assert previews == 1

        # Subscriptions count excludes empty row
        subs_count = conn.execute("SELECT COUNT(*) FROM subscriptions").fetchone()[0]
        assert subs_count == 2
