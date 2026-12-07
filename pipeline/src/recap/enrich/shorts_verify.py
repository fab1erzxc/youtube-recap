"""Two-tier Shorts classifier (180s October 2024 cutoff + optional HEAD /shorts/{id} check)."""

from __future__ import annotations

import httpx

from recap.config import SHORTS_180S_CUTOFF_DATE


def classify_shorts_tier1(
    *,
    duration_sec: int | None,
    is_live_or_vod: bool,
    title: str | None,
    tags: list[str] | None,
    latest_watch_day: str | None,
    published_at: str | None,
) -> str:
    """Classify a video using duration, live flag, #shorts tags, and 2024-10-15 cutoff.

    Returns one of: 'short', 'long', 'ambiguous', 'unknown'.
    """
    if duration_sec is None:
        return "unknown"
    if is_live_or_vod or duration_sec > 180:
        return "long"
    if duration_sec <= 60:
        return "short"

    # 61..180 seconds
    haystack = (title or "").lower()
    tag_text = " ".join(tags or []).lower()
    if "#short" in haystack or "#short" in tag_text:
        return "short"

    ref_day = (published_at or "")[:10] or (latest_watch_day or "")
    if ref_day and ref_day < SHORTS_180S_CUTOFF_DATE:
        return "long"

    return "ambiguous"


def verify_short_head(video_id: str, client: httpx.Client) -> str:
    """Probe `HEAD https://www.youtube.com/shorts/{id}` without redirects (0 API quota).

    Returns `'verified_short'` on 200, `'verified_long'` on 3xx, or `'ambiguous'` on error.
    """
    url = f"https://www.youtube.com/shorts/{video_id}"
    try:
        resp = client.head(url, follow_redirects=False)
    except httpx.HTTPError:
        return "ambiguous"
    if resp.status_code == 200:
        return "verified_short"
    if resp.status_code in (301, 302, 303, 307, 308):
        return "verified_long"
    return "ambiguous"
