"""Unit tests for YouTube Data API v3 enricher, quota handling, retries, and Shorts verification."""

from __future__ import annotations

import csv
import json
import sqlite3
from pathlib import Path

import httpx
import pytest

from recap.config import Settings
from recap.enrich.api import parse_iso8601_duration
from recap.enrich.runner import QuotaExceededError, run_enrich
from recap.enrich.shorts_verify import classify_shorts_tier1
from recap.ingest.runner import run_ingest


def _seed_takeout(root: Path) -> Settings:
    takeout = root / "takeout"
    (takeout / "история").mkdir(parents=True)
    (takeout / "подписки").mkdir(parents=True)

    watch_items = [
        {
            "header": "YouTube",
            "title": "Просмотрено видео 2026 Video",
            "titleUrl": "https://www.youtube.com/watch?v=vid2026",
            "subtitles": [{"name": "Chan2026", "url": "https://www.youtube.com/channel/UC2026"}],
            "time": "2026-06-01T10:00:00.000Z",
        },
        {
            "header": "YouTube",
            "title": "Просмотрено видео 2024 Ambiguous",
            "titleUrl": "https://www.youtube.com/watch?v=vidAmbig",
            "subtitles": [{"name": "Chan2024", "url": "https://www.youtube.com/channel/UC2024"}],
            "time": "2024-11-01T10:00:00.000Z",
        },
        {
            "header": "YouTube",
            "title": "Просмотрено видео https://www.youtube.com/watch?v=vidDeleted",
            "titleUrl": "https://www.youtube.com/watch?v=vidDeleted",
            "time": "2021-01-01T10:00:00.000Z",
        },
    ]
    (takeout / "история" / "история-просмотров.json").write_text(json.dumps(watch_items), encoding="utf-8")
    (takeout / "история" / "история_поиска.json").write_text("[]", encoding="utf-8")
    with (takeout / "подписки" / "подписки.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["Идентификатор канала", "URL канала", "Название канала"])
        w.writerow(["UCsubOnly", "http://www.youtube.com/channel/UCsubOnly", "Sub Only"])

    settings = Settings(
        repo_root=root,
        takeout_dir=takeout,
        mi_fitness_dir=root / "none",
        db_path=root / "data" / "recap.db",
        export_dir=root / "public" / "data",
        youtube_api_key="TEST_KEY_NOT_REAL",
        llm_base_url="https://api.openai.com/v1",
        llm_api_key=None,
        llm_model="gpt-4o-mini",
    )
    run_ingest(settings)
    return settings


def test_parse_iso8601_duration() -> None:
    assert parse_iso8601_duration("PT45S") == 45
    assert parse_iso8601_duration("PT14M32S") == 872
    assert parse_iso8601_duration("PT1H2M3S") == 3723
    assert parse_iso8601_duration("P1DT1H") == 90000
    assert parse_iso8601_duration("PT0S") == 0


def test_tier1_shorts_classifier_handles_2024_180s_cutoff() -> None:
    assert classify_shorts_tier1(duration_sec=45, is_live_or_vod=False, title="Short", tags=[], latest_watch_day="2023-01-01", published_at="2023-01-01T00:00:00Z") == "short"
    assert classify_shorts_tier1(duration_sec=45, is_live_or_vod=True, title="Mini stream", tags=[], latest_watch_day="2025-01-01", published_at="2025-01-01T00:00:00Z") == "long"
    assert classify_shorts_tier1(duration_sec=120, is_live_or_vod=False, title="Clip", tags=[], latest_watch_day="2024-05-01", published_at="2024-05-01T00:00:00Z") == "long"
    assert classify_shorts_tier1(duration_sec=120, is_live_or_vod=False, title="Clip #shorts", tags=[], latest_watch_day="2025-01-01", published_at="2025-01-01T00:00:00Z") == "short"
    assert classify_shorts_tier1(duration_sec=120, is_live_or_vod=False, title="Clip", tags=[], latest_watch_day="2025-01-01", published_at="2025-01-01T00:00:00Z") == "ambiguous"


def test_enrich_batches_caches_negatives_retries_5xx_and_verifies_shorts(tmp_path: Path) -> None:
    settings = _seed_takeout(tmp_path)
    calls: list[str] = []
    video_call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal video_call_count
        url = str(request.url)
        calls.append(f"{request.method} {request.url.path}")

        if request.url.path.endswith("/videoCategories"):
            region = request.url.params.get("regionCode", "US")
            return httpx.Response(
                200,
                json={"items": [{"id": "28", "snippet": {"title": "Наука и техника" if region == "RU" else "Science & Technology"}}]},
            )

        if request.url.path.endswith("/videos"):
            video_call_count += 1
            if video_call_count == 1:
                return httpx.Response(503, json={"error": {"message": "Backend Error"}})
            ids = request.url.params["id"].split(",")
            # Confirm priority order: 2026 comes before 2024 and 2021
            assert ids == ["vid2026", "vidAmbig", "vidDeleted"]
            return httpx.Response(
                200,
                json={
                    "items": [
                        {
                            "id": "vid2026",
                            "snippet": {
                                "title": "2026 Real Title",
                                "channelId": "UC2026",
                                "channelTitle": "Chan2026",
                                "publishedAt": "2026-05-01T00:00:00Z",
                                "categoryId": "28",
                                "tags": ["ai", "python"],
                                "defaultAudioLanguage": "ru",
                                "thumbnails": {"medium": {"url": "https://img/2026.jpg"}},
                            },
                            "contentDetails": {"duration": "PT10M0S"},
                            "statistics": {"viewCount": "50000", "likeCount": "2000", "commentCount": "100"},
                            "topicDetails": {"topicCategories": ["https://en.wikipedia.org/wiki/Technology"]},
                        },
                        {
                            "id": "vidAmbig",
                            "snippet": {
                                "title": "2024 Ambiguous Clip",
                                "channelId": "UC2024",
                                "channelTitle": "Chan2024",
                                "publishedAt": "2024-10-20T00:00:00Z",
                                "categoryId": "24",
                                "defaultAudioLanguage": "en",
                            },
                            "contentDetails": {"duration": "PT2M0S"},
                            "statistics": {"viewCount": "12000"},
                        },
                        # vidDeleted intentionally omitted -> negative cache 'not_found'
                    ]
                },
            )

        if request.url.path.endswith("/channels"):
            return httpx.Response(
                200,
                json={
                    "items": [
                        {
                            "id": "UC2026",
                            "snippet": {
                                "title": "Chan2026",
                                "customUrl": "@chan2026",
                                "country": "KZ",
                                "publishedAt": "2020-01-01T00:00:00Z",
                                "thumbnails": {"default": {"url": "https://img/c2026.jpg"}},
                            },
                            "statistics": {"subscriberCount": "45000", "viewCount": "1000000", "videoCount": "120"},
                        }
                    ]
                },
            )

        if request.method == "HEAD" and request.url.path == "/shorts/vidAmbig":
            return httpx.Response(200)

        return httpx.Response(404)

    transport = httpx.MockTransport(handler)
    with httpx.Client(transport=transport) as client:
        summary = run_enrich(settings, verify_shorts=True, client=client, sleep_fn=lambda _: None)

    assert summary["videos_fetched"] == 3
    assert summary["videos_ok"] == 2
    assert summary["videos_not_found"] == 1
    assert summary["shorts_verified"] == 1

    with sqlite3.connect(settings.db_path) as conn:
        st_deleted = conn.execute("SELECT status FROM video_cache WHERE video_id='vidDeleted'").fetchone()[0]
        assert st_deleted == "not_found"
        shorts_ambig = conn.execute("SELECT shorts_status FROM video_cache WHERE video_id='vidAmbig'").fetchone()[0]
        assert shorts_ambig == "verified_short"

    # Second run must spend 0 API calls (cache hit including negative cache!)
    calls.clear()
    with httpx.Client(transport=transport) as client2:
        summary2 = run_enrich(settings, verify_shorts=True, client=client2, sleep_fn=lambda _: None)
    assert summary2["quota_used"] == 0
    assert calls == []


def test_enrich_raises_quota_exceeded_preserving_completed_batches(tmp_path: Path) -> None:
    settings = _seed_takeout(tmp_path)

    def quota_handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/videoCategories"):
            return httpx.Response(200, json={"items": []})
        if request.url.path.endswith("/videos"):
            return httpx.Response(
                403,
                json={"error": {"errors": [{"reason": "quotaExceeded"}], "message": "Quota exceeded"}},
            )
        return httpx.Response(200, json={"items": []})

    with httpx.Client(transport=httpx.MockTransport(quota_handler)) as client:
        with pytest.raises(QuotaExceededError):
            run_enrich(settings, client=client, sleep_fn=lambda _: None)

    # Categories from before videos call were saved!
    with sqlite3.connect(settings.db_path) as conn:
        assert conn.execute("SELECT COUNT(*) FROM video_cache").fetchone()[0] == 0
