"""Batched YouTube Data API v3 client with exponential backoff and secret-safe errors."""

from __future__ import annotations

import re
import time
from typing import Any, Callable

import httpx

YOUTUBE_API_BASE = "https://www.googleapis.com/youtube/v3"
_ISO_DURATION_RE = re.compile(
    r"^P(?:(?P<days>\d+)D)?(?:T(?:(?P<hours>\d+)H)?(?:(?P<minutes>\d+)M)?(?:(?P<seconds>\d+)S)?)?$"
)


class QuotaExceededError(RuntimeError):
    """Raised when YouTube Data API v3 returns quotaExceeded or dailyLimitExceeded."""


class YouTubeApiError(RuntimeError):
    """Raised on unrecoverable non-retryable API responses."""


def parse_iso8601_duration(duration: str | None) -> int | None:
    """Convert ISO-8601 YouTube duration (e.g. `PT14M32S`, `P1DT2H`) to seconds."""
    if not duration:
        return None
    m = _ISO_DURATION_RE.match(duration.strip())
    if not m:
        return None
    days = int(m.group("days") or 0)
    hours = int(m.group("hours") or 0)
    minutes = int(m.group("minutes") or 0)
    seconds = int(m.group("seconds") or 0)
    return days * 86400 + hours * 3600 + minutes * 60 + seconds


def _pick_thumbnail(thumbnails: dict | None) -> str | None:
    if not thumbnails:
        return None
    for size in ("medium", "high", "default", "standard", "maxres"):
        entry = thumbnails.get(size)
        if isinstance(entry, dict) and entry.get("url"):
            return str(entry["url"])
    return None


def _is_quota_error(resp: httpx.Response) -> bool:
    if resp.status_code != 403:
        return False
    try:
        payload = resp.json()
    except Exception:
        return False
    errors = payload.get("error", {}).get("errors", [])
    reasons = {str(e.get("reason", "")) for e in errors if isinstance(e, dict)}
    return bool(reasons & {"quotaExceeded", "dailyLimitExceeded", "rateLimitExceeded"})


class YouTubeApiClient:
    """Thin batched YouTube Data API v3 HTTP wrapper using injected `httpx.Client`."""

    def __init__(
        self,
        api_key: str,
        client: httpx.Client,
        sleep_fn: Callable[[float], None] = time.sleep,
        max_retries: int = 4,
    ) -> None:
        self.api_key = api_key
        self.client = client
        self.sleep_fn = sleep_fn
        self.max_retries = max_retries
        self.quota_used = 0

    def _get_json(self, path: str, params: dict[str, str]) -> dict[str, Any]:
        full_params = {**params, "key": self.api_key}
        url = f"{YOUTUBE_API_BASE}/{path}"
        delay = 1.0
        for attempt in range(self.max_retries + 1):
            try:
                resp = self.client.get(url, params=full_params)
            except httpx.HTTPError as exc:
                if attempt >= self.max_retries:
                    raise YouTubeApiError(f"Network error calling YouTube API {path}: {type(exc).__name__}") from None
                self.sleep_fn(delay)
                delay *= 2
                continue

            if resp.status_code == 200:
                self.quota_used += 1
                return resp.json()

            if _is_quota_error(resp):
                raise QuotaExceededError(f"YouTube API quota exceeded at {path}")

            if resp.status_code in (429, 500, 502, 503, 504) and attempt < self.max_retries:
                self.sleep_fn(delay)
                delay *= 2
                continue

            raise YouTubeApiError(f"YouTube API {path} returned HTTP {resp.status_code}")

        raise YouTubeApiError(f"YouTube API {path} failed after retries")

    def fetch_categories(self, region_code: str) -> list[tuple[str, str]]:
        data = self._get_json(
            "videoCategories",
            {"part": "snippet", "regionCode": region_code, "hl": "ru" if region_code == "RU" else "en"},
        )
        out: list[tuple[str, str]] = []
        for item in data.get("items") or []:
            cid = str(item.get("id") or "")
            title = str((item.get("snippet") or {}).get("title") or "")
            if cid and title:
                out.append((cid, title))
        return out

    def fetch_videos_batch(self, video_ids: list[str]) -> dict[str, dict[str, Any]]:
        if not video_ids:
            return {}
        data = self._get_json(
            "videos",
            {
                "part": "snippet,contentDetails,statistics,topicDetails,liveStreamingDetails",
                "id": ",".join(video_ids),
                "maxResults": str(len(video_ids)),
            },
        )
        found: dict[str, dict[str, Any]] = {}
        for item in data.get("items") or []:
            vid = str(item.get("id") or "")
            if not vid:
                continue
            snippet = item.get("snippet") or {}
            content = item.get("contentDetails") or {}
            stats = item.get("statistics") or {}
            topics = item.get("topicDetails") or {}
            live = item.get("liveStreamingDetails")
            is_live_or_vod = bool(live) or snippet.get("liveBroadcastContent") in ("live", "upcoming")
            found[vid] = {
                "video_id": vid,
                "title": snippet.get("title"),
                "channel_id": snippet.get("channelId"),
                "channel_title": (snippet.get("channelTitle") or "").strip() or None,
                "published_at": snippet.get("publishedAt"),
                "duration_sec": parse_iso8601_duration(content.get("duration")),
                "category_id": snippet.get("categoryId"),
                "tags": snippet.get("tags") or [],
                "topic_categories": topics.get("topicCategories") or [],
                "default_audio_language": snippet.get("defaultAudioLanguage") or snippet.get("defaultLanguage"),
                "view_count": int(stats["viewCount"]) if "viewCount" in stats else None,
                "like_count": int(stats["likeCount"]) if "likeCount" in stats else None,
                "comment_count": int(stats["commentCount"]) if "commentCount" in stats else None,
                "thumbnail_url": _pick_thumbnail(snippet.get("thumbnails")),
                "is_live_or_vod": is_live_or_vod,
            }
        return found

    def fetch_channels_batch(self, channel_ids: list[str]) -> dict[str, dict[str, Any]]:
        if not channel_ids:
            return {}
        data = self._get_json(
            "channels",
            {
                "part": "snippet,statistics,topicDetails",
                "id": ",".join(channel_ids),
                "maxResults": str(len(channel_ids)),
            },
        )
        found: dict[str, dict[str, Any]] = {}
        for item in data.get("items") or []:
            cid = str(item.get("id") or "")
            if not cid:
                continue
            snippet = item.get("snippet") or {}
            stats = item.get("statistics") or {}
            topics = item.get("topicDetails") or {}
            found[cid] = {
                "channel_id": cid,
                "title": (snippet.get("title") or "").strip() or None,
                "custom_url": snippet.get("customUrl"),
                "country": snippet.get("country"),
                "published_at": snippet.get("publishedAt"),
                "subscriber_count": int(stats["subscriberCount"]) if "subscriberCount" in stats else None,
                "view_count": int(stats["viewCount"]) if "viewCount" in stats else None,
                "video_count": int(stats["videoCount"]) if "videoCount" in stats else None,
                "thumbnail_url": _pick_thumbnail(snippet.get("thumbnails")),
                "topic_categories": topics.get("topicCategories") or [],
            }
        return found
