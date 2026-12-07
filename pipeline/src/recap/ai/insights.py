"""Optional LLM insight generator (`recap ai-insights`) strictly on compact JSON aggregates."""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

from recap.config import Settings
from recap.db import connect_db, init_schema


def build_compact_aggregate(settings: Settings) -> dict[str, Any]:
    """Read exported `manifest.json` + year chunks and distill a ~3-4 KB privacy-minimal summary."""
    manifest_path = settings.export_dir / "manifest.json"
    if not manifest_path.exists():
        raise FileNotFoundError(f"Export manifest not found at {manifest_path}. Run `recap export` first.")

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    years_dir = settings.export_dir / "years"

    year_summaries = []
    channel_totals: dict[str, dict[str, Any]] = {}
    query_totals: dict[str, int] = {}
    topic_totals: dict[str, float] = {}

    clusters = {idx: c["labelRu"] for idx, c in enumerate(manifest.get("topicClusters") or [])}

    for ym in manifest.get("years") or []:
        yr = int(ym["year"])
        chunk_path = years_dir / f"{yr}.json"
        if not chunk_path.exists():
            continue
        chunk = json.loads(chunk_path.read_text(encoding="utf-8"))
        channels = chunk["channels"]
        videos = chunk["videos"]
        events = chunk["events"]

        smart_sec = 0
        shorts = 0
        for _, v_idx, _, _, est_sec, _ in events:
            smart_sec += est_sec
            v = videos[v_idx]
            if v[10] & 1:
                shorts += 1
            t_label = clusters.get(v[6], "Другое")
            topic_totals[t_label] = topic_totals.get(t_label, 0.0) + est_sec / 3600.0
            c_idx = v[2]
            if c_idx is not None:
                ch = channels[c_idx]
                cid = ch[0]
                entry = channel_totals.setdefault(cid, {"title": ch[1], "views": 0, "hours": 0.0, "sub": bool(ch[6])})
                entry["views"] += 1
                entry["hours"] += est_sec / 3600.0

        for _, q_raw, _ in chunk.get("searches") or []:
            qn = q_raw.strip().lower()
            if qn:
                query_totals[qn] = query_totals.get(qn, 0) + 1

        year_summaries.append(
            {
                "year": yr,
                "views": len(events),
                "smartHours": round(smart_sec / 3600.0, 1),
                "shortsShare": round(shorts / max(1, len(events)), 3),
                "ads": len(chunk.get("ads") or []),
                "searches": len(chunk.get("searches") or []),
            }
        )

    top_channels = sorted(channel_totals.values(), key=lambda x: x["hours"], reverse=True)[:25]
    top_queries = sorted(query_totals.items(), key=lambda x: x[1], reverse=True)[:20]
    top_topics = sorted(topic_totals.items(), key=lambda x: x[1], reverse=True)[:10]

    return {
        "years": year_summaries,
        "topChannels": [
            {"title": c["title"], "views": c["views"], "hours": round(c["hours"], 1), "subscribed": c["sub"]}
            for c in top_channels
        ],
        "topQueries": [{"query": q, "count": n} for q, n in top_queries],
        "topTopicsHours": [{"topic": t, "hours": round(h, 1)} for t, h in top_topics],
        "totals": {
            "videoEvents": manifest.get("totals", {}).get("video_events"),
            "subscriptions": manifest.get("totals", {}).get("subscriptions_total"),
            "realSearches": manifest.get("totals", {}).get("real_searches"),
        },
    }


def run_ai_insights(
    settings: Settings,
    *,
    client: httpx.Client | None = None,
) -> dict[str, Any]:
    """Generate optional LLM commentary into `public/data/ai-insights.json` and cache in SQLite."""
    if not settings.llm_api_key:
        return {
            "skipped": True,
            "reason": "missing LLM_API_KEY (deterministic analytics and browser LLM dossier export remain available)",
        }

    aggregate = build_compact_aggregate(settings)
    agg_json = json.dumps(aggregate, ensure_ascii=False, sort_keys=True)
    cache_key = hashlib.sha256(f"{settings.llm_model}:{agg_json}".encode("utf-8")).hexdigest()

    out_path = settings.export_dir / "ai-insights.json"
    with connect_db(settings.db_path) as conn:
        init_schema(conn)
        cached = conn.execute(
            "SELECT payload_json FROM ai_insights_cache WHERE cache_key = ?", (cache_key,)
        ).fetchone()
        if cached:
            payload = json.loads(cached["payload_json"])
            out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
            return {"skipped": False, "cached": True, "path": str(out_path), "model": settings.llm_model}

    owns_client = client is None
    http_client = client or httpx.Client(timeout=45.0)
    try:
        endpoint = settings.llm_base_url.rstrip("/") + "/chat/completions"
        prompt = (
            "Ты аналитик зрительского профиля YouTube за 2020–2026 годы. "
            "Верни строго JSON с ключами: headline (строка), summary (2-3 предложения на русском), "
            "chapters (массив объектов {title, body}), predictions (массив 3 коротких прогнозов).\n\n"
            f"Компактный агрегат:\n{agg_json}"
        )
        resp = http_client.post(
            endpoint,
            headers={"Authorization": f"Bearer {settings.llm_api_key}"},
            json={
                "model": settings.llm_model,
                "response_format": {"type": "json_object"},
                "messages": [{"role": "user", "content": prompt}],
                "temperature": 0.4,
            },
        )
        resp.raise_for_status()
        content = resp.json()["choices"][0]["message"]["content"]
        parsed = json.loads(content)
    finally:
        if owns_client:
            http_client.close()

    payload = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "model": settings.llm_model,
        "scope": "all",
        "headline": str(parsed.get("headline") or "Персональный портрет зрителя"),
        "summary": str(parsed.get("summary") or ""),
        "chapters": parsed.get("chapters") or [],
        "predictions": parsed.get("predictions") or [],
    }

    with connect_db(settings.db_path) as conn:
        init_schema(conn)
        conn.execute(
            "INSERT OR REPLACE INTO ai_insights_cache(cache_key, scope, model, payload_json, created_at) VALUES (?, ?, ?, ?, ?)",
            (cache_key, "all", settings.llm_model, json.dumps(payload, ensure_ascii=False), payload["generatedAt"]),
        )
        conn.commit()

    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"skipped": False, "cached": False, "path": str(out_path), "model": settings.llm_model}
