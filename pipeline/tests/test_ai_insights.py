"""Tests for optional LLM insights builder and SQLite caching."""

from __future__ import annotations

import json
from pathlib import Path

import httpx

from recap.ai.insights import build_compact_aggregate, run_ai_insights
from recap.config import Settings
from recap.export.writer import run_export
from recap.ingest.runner import run_ingest


def _make_exported_settings(tmp_path: Path, llm_key: str | None) -> Settings:
    takeout = tmp_path / "takeout"
    (takeout / "история").mkdir(parents=True)
    (takeout / "подписки").mkdir(parents=True)
    (takeout / "история" / "история-просмотров.json").write_text(
        json.dumps(
            [
                {
                    "header": "YouTube",
                    "title": "Просмотрено видео Test Essay",
                    "titleUrl": "https://www.youtube.com/watch?v=v1",
                    "subtitles": [{"name": "EssayChan", "url": "https://www.youtube.com/channel/UC1"}],
                    "time": "2026-05-01T12:00:00.000Z",
                }
            ]
        ),
        encoding="utf-8",
    )
    (takeout / "история" / "история_поиска.json").write_text("[]", encoding="utf-8")
    (takeout / "подписки" / "подписки.csv").write_text(
        "Идентификатор канала,URL канала,Название канала\nUC1,http://youtube.com/channel/UC1,EssayChan\n",
        encoding="utf-8",
    )

    settings = Settings(
        repo_root=tmp_path,
        takeout_dir=takeout,
        mi_fitness_dir=tmp_path / "none",
        db_path=tmp_path / "data" / "recap.db",
        export_dir=tmp_path / "public" / "data",
        youtube_api_key=None,
        llm_base_url="https://api.example.com/v1",
        llm_api_key=llm_key,
        llm_model="test-llm",
    )
    run_ingest(settings)
    run_export(settings)
    return settings


def test_ai_insights_skips_gracefully_without_key(tmp_path: Path) -> None:
    settings = _make_exported_settings(tmp_path, llm_key=None)
    res = run_ai_insights(settings)
    assert res["skipped"] is True


def test_ai_insights_calls_llm_once_and_caches_in_sqlite(tmp_path: Path) -> None:
    settings = _make_exported_settings(tmp_path, llm_key="sk-test-123")
    agg = build_compact_aggregate(settings)
    assert len(json.dumps(agg)) < 8192
    assert agg["topChannels"][0]["title"] == "EssayChan"

    calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        assert request.headers["Authorization"] == "Bearer sk-test-123"
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": json.dumps(
                                {
                                    "headline": "Исследователь эссе",
                                    "summary": "Короткая тестовая сводка.",
                                    "chapters": [{"title": "Ритм", "body": "Днём"}],
                                    "predictions": ["Больше эссе"],
                                }
                            )
                        }
                    }
                ]
            },
        )

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        r1 = run_ai_insights(settings, client=client)
        r2 = run_ai_insights(settings, client=client)

    assert calls == 1
    assert r1["cached"] is False
    assert r2["cached"] is True
    out = json.loads((settings.export_dir / "ai-insights.json").read_text(encoding="utf-8"))
    assert out["headline"] == "Исследователь эссе"
