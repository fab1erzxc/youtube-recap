"""Unit tests for Smart Watch Time (cross-year sessions), semantic topics, and JSON chunk export."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

from recap.config import Settings, WatchTimeConfig
from recap.db import connect_db, init_schema
from recap.export.topics import detect_language, map_topic_cluster
from recap.export.watch_time import compute_watch_times
from recap.export.writer import run_export
from recap.ingest.runner import run_ingest


def test_smart_watch_time_crosses_year_boundary_and_handles_skips_and_caps() -> None:
    cfg = WatchTimeConfig()
    dec31 = int(datetime(2024, 12, 31, 23, 55, 0, tzinfo=timezone.utc).timestamp())
    jan01 = int(datetime(2025, 1, 1, 0, 5, 0, tzinfo=timezone.utc).timestamp())  # +600s -> same session!
    skip_next = jan01 + 5  # 5s quick skip on a long video -> est_watch_sec = 0
    long_end = skip_next + 1200  # +20m, then 3h gap -> session end!
    after_gap = long_end + 10800  # 3h later -> new session; short video ends session

    events = [
        {"epoch_sec": dec31, "duration_sec": 900, "is_short": False, "is_concurrent_preview": False},
        {"epoch_sec": jan01, "duration_sec": 1200, "is_short": False, "is_concurrent_preview": False},
        {"epoch_sec": skip_next, "duration_sec": 7200, "is_short": False, "is_concurrent_preview": False},
        {"epoch_sec": long_end, "duration_sec": 7200, "is_short": False, "is_concurrent_preview": False},
        {"epoch_sec": after_gap, "duration_sec": 40, "is_short": True, "is_concurrent_preview": False},
    ]
    res = compute_watch_times(events, cfg)

    # 1. Dec 31 video -> Jan 01 video gap is 600s (<=900s duration) -> 600s, same session
    assert res[0].gap_next_sec == 600
    assert res[0].est_watch_sec == 600
    assert res[0].confidence == 1

    # 2. Jan 01 video switched in 5s (<10s on long video) -> quick skip 0s
    assert res[1].gap_next_sec == 5
    assert res[1].est_watch_sec == 0
    assert res[1].confidence == 3

    # 3. 20m video bounded by gap 1200s
    assert res[2].est_watch_sec == 1200

    # 4. 2h stream at end of session -> capped at min(0.65 * 7200, 3600) = 3600
    assert res[3].est_watch_sec == 3600
    assert res[3].confidence == 2

    # 5. Last short at end of session -> round(40 * 0.85) = 34
    assert res[4].est_watch_sec == 34
    assert res[4].confidence == 2


def test_topic_cluster_and_language_detection() -> None:
    cluster = map_topic_cluster(
        topic_urls=["https://en.wikipedia.org/wiki/Artificial_intelligence"],
        category_id="28",
        title="LLM Agents in Python",
        tags=["ai", "coding"],
        channel_title="Dev Channel",
    )
    assert cluster == "ai_tech"

    cluster_auto = map_topic_cluster(
        topic_urls=[],
        category_id="2",
        title="Обзор нового авто",
        tags=[],
        channel_title="Auto Review Channel",
    )
    assert cluster_auto == "auto"

    # Regression: "автор" and "победа" must NOT false-trigger "авто" or "еда"
    cluster_no_false = map_topic_cluster(
        topic_urls=["https://en.wikipedia.org/wiki/History"],
        category_id="27",
        title="Автор рассказывает про великую победу",
        tags=[],
        channel_title="История",
    )
    assert cluster_no_false == "essays_history"

    assert detect_language("en-US", "Привет мир") == "en"
    assert detect_language(None, "Разбор истории Рима") == "ru"
    assert detect_language(None, "Deep Dive Into TypeScript") == "en"


def test_export_writes_manifest_and_dictionary_encoded_year_chunks(tmp_path: Path) -> None:
    takeout = tmp_path / "takeout"
    (takeout / "история").mkdir(parents=True)
    (takeout / "подписки").mkdir(parents=True)
    (takeout / "история" / "история-просмотров.json").write_text(
        json.dumps(
            [
                {
                    "header": "YouTube",
                    "title": "Просмотрено видео Coding Tutorial",
                    "titleUrl": "https://www.youtube.com/watch?v=vid1",
                    "subtitles": [{"name": "CodeChan ", "url": "https://www.youtube.com/channel/UCc1"}],
                    "time": "2026-03-10T18:00:00.000Z",
                }
            ]
        ),
        encoding="utf-8",
    )
    (takeout / "история" / "история_поиска.json").write_text(
        json.dumps(
            [
                {
                    "header": "YouTube",
                    "title": "Выполнен поиск python tutorial",
                    "titleUrl": "https://www.youtube.com/results?search_query=python",
                    "time": "2026-03-10T17:58:00.000Z",
                }
            ]
        ),
        encoding="utf-8",
    )
    (takeout / "подписки" / "подписки.csv").write_text(
        "Идентификатор канала,URL канала,Название канала\nUCc1,http://youtube.com/channel/UCc1,CodeChan\n",
        encoding="utf-8",
    )

    settings = Settings(
        repo_root=tmp_path,
        takeout_dir=takeout,
        mi_fitness_dir=tmp_path / "no_fit",
        db_path=tmp_path / "data" / "recap.db",
        export_dir=tmp_path / "public" / "data",
        youtube_api_key=None,
        llm_base_url="https://api.openai.com/v1",
        llm_api_key=None,
        llm_model="gpt-4o-mini",
    )
    run_ingest(settings)
    with connect_db(settings.db_path) as conn:
        init_schema(conn)
        conn.execute(
            """
            INSERT INTO video_cache(
                video_id, status, title, channel_id, channel_title, published_at, duration_sec,
                category_id, tags_json, topic_categories_json, default_audio_language,
                view_count, is_live_or_vod, shorts_status, fetched_at
            ) VALUES (?, 'ok', ?, 'UCc1', 'CodeChan', '2026-03-01T00:00:00Z', 600, '28', '["python"]', '[]', 'en', 10000, 0, 'long', '2026-12-01T00:00:00Z')
            """,
            ("vid1", "Coding Tutorial"),
        )
        conn.commit()

    summary = run_export(settings)
    assert summary["years"] == [2026]

    manifest = json.loads((settings.export_dir / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["schemaVersion"] == 1
    assert manifest["coverageByYear"]["2026"]["apiOk"] == 1
    assert len(manifest["tzTimeline"]) >= 1

    chunk = json.loads((settings.export_dir / "years" / "2026.json").read_text(encoding="utf-8"))
    assert chunk["year"] == 2026
    assert chunk["channels"][0][0] == "UCc1"
    assert chunk["channels"][0][1] == "CodeChan"
    assert chunk["channels"][0][6] == 1  # isSubscribed
    assert chunk["videos"][0][0] == "vid1"
    assert chunk["videos"][0][3] == 600
    assert (chunk["videos"][0][10] & 16) == 16  # apiOk flag
    assert len(chunk["events"]) == 1
    assert chunk["events"][0][4] > 0
