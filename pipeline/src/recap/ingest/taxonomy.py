"""Mutually exclusive Takeout event taxonomy and safe URL/channel/CSV extractors."""

from __future__ import annotations

import csv
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Iterable, Literal, TextIO
from urllib.parse import parse_qs, unquote, urlparse

WatchKind = Literal["page_click", "ad", "post", "video", "survey", "unknown"]
SearchKind = Literal["search", "ad_video", "ad_page", "ad_survey", "unknown"]
Platform = Literal["youtube", "music"]

_CHANNEL_ID_RE = re.compile(r"/channel/(UC[\w-]+)")
_VIDEO_PREFIX = "Просмотрено видео"
_POST_PREFIX = "Просмотрена запись"
_SEARCH_PREFIX = "Выполнен поиск"
_AD_DETAIL_NAME = "Из рекламы Google"


@dataclass(frozen=True)
class ParsedWatchEvent:
    """Normalized watch-history record produced by `classify_watch_event`."""

    ts_utc: str
    epoch_sec: int
    year_utc: int
    kind: WatchKind
    platform: Platform
    is_ad: bool
    unavailable: bool
    video_id: str | None
    channel_id: str | None
    channel_name_raw: str | None
    channel_name: str | None
    had_channel_spaces: bool
    title: str | None
    title_url: str | None
    page_domain: str | None
    page_package: str | None


@dataclass(frozen=True)
class ParsedSearchEvent:
    """Normalized search-history record produced by `classify_search_event`."""

    ts_utc: str
    epoch_sec: int
    year_utc: int
    kind: SearchKind
    platform: Platform
    query_raw: str | None
    query_norm: str | None


def parse_utc_timestamp(ts_str: str) -> tuple[str, int, int]:
    """Parse ISO-8601 UTC string into `(canonical_iso, epoch_sec, year_utc)`."""
    dt = datetime.fromisoformat(ts_str.replace("Z", "+00:00")).astimezone(timezone.utc)
    return dt.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z", int(dt.timestamp()), dt.year


def extract_video_id(url: str | None) -> str | None:
    """Extract YouTube video ID via `urllib.parse`, supporting watch, shorts, youtu.be, live, embed."""
    if not url:
        return None
    parsed = urlparse(url)
    qs = parse_qs(parsed.query)
    if "v" in qs and qs["v"]:
        return qs["v"][0].strip() or None
    parts = [p for p in parsed.path.split("/") if p]
    if parsed.netloc.lower().endswith("youtu.be") and parts:
        return parts[0]
    if len(parts) >= 2 and parts[0] in ("shorts", "embed", "live", "v"):
        return parts[1]
    return None


def extract_channel_id(url: str | None) -> str | None:
    """Extract canonical `UC...` channel ID from a YouTube channel URL."""
    if not url:
        return None
    match = _CHANNEL_ID_RE.search(url)
    return match.group(1) if match else None


def extract_page_target(title_url: str | None, fallback_title: str = "") -> tuple[str | None, str | None]:
    """Extract `(domain, market_package)` from `google.com/url?q=...` or direct page URL."""
    candidate = ""
    if title_url:
        parsed = urlparse(title_url)
        qs = parse_qs(parsed.query)
        if "q" in qs and qs["q"]:
            candidate = unquote(qs["q"][0])
        else:
            candidate = title_url
    elif fallback_title.startswith("Посещена страница"):
        candidate = fallback_title[len("Посещена страница") :].strip()

    if not candidate:
        return None, None

    if candidate.startswith("market://"):
        parsed_market = urlparse(candidate)
        pkg = parse_qs(parsed_market.query).get("id", [None])[0]
        return "play.google.com", pkg

    parsed_target = urlparse(candidate)
    host = parsed_target.netloc.lower()
    if host.startswith("www."):
        host = host[4:]
    if not host:
        return None, None

    pkg = None
    if host == "play.google.com":
        pkg = parse_qs(parsed_target.query).get("id", [None])[0]
    return host, pkg


def _has_ad_details(raw: dict) -> bool:
    details = raw.get("details") or []
    return any(isinstance(d, dict) and d.get("name") == _AD_DETAIL_NAME for d in details)


def _detect_platform(raw: dict, url: str | None) -> Platform:
    if raw.get("header") == "YouTube Музыка":
        return "music"
    if url and "music.youtube.com" in url.lower():
        return "music"
    return "youtube"


def _extract_first_subtitle(raw: dict) -> tuple[str | None, str | None, str | None, bool]:
    subs = raw.get("subtitles") or []
    if not subs or not isinstance(subs[0], dict):
        return None, None, None, False
    first = subs[0]
    raw_name = first.get("name")
    stripped = raw_name.strip() if isinstance(raw_name, str) else None
    had_spaces = isinstance(raw_name, str) and raw_name != stripped
    channel_id = extract_channel_id(first.get("url"))
    return channel_id, raw_name if isinstance(raw_name, str) else None, stripped, had_spaces


def classify_watch_event(raw: dict) -> ParsedWatchEvent:
    """Classify one watch-history entry using strict mutually exclusive priority:
    `page_click -> ad -> post -> video -> survey -> unknown`.
    """
    title_raw = str(raw.get("title") or "")
    title_url = raw.get("titleUrl")
    has_ad_detail = _has_ad_details(raw)
    _, epoch_sec, year_utc = parse_utc_timestamp(str(raw["time"]))
    ts_utc = str(raw["time"])
    platform = _detect_platform(raw, title_url)

    # 1. page_click
    if title_raw.startswith("Посещена страница"):
        domain, pkg = extract_page_target(title_url, title_raw)
        return ParsedWatchEvent(
            ts_utc=ts_utc,
            epoch_sec=epoch_sec,
            year_utc=year_utc,
            kind="page_click",
            platform=platform,
            is_ad=True,
            unavailable=False,
            video_id=None,
            channel_id=None,
            channel_name_raw=None,
            channel_name=None,
            had_channel_spaces=False,
            title=None,
            title_url=title_url,
            page_domain=domain,
            page_package=pkg,
        )

    # 2. ad (never substring search on "реклама")
    if has_ad_detail or title_raw.startswith("Просмотрена реклама"):
        return ParsedWatchEvent(
            ts_utc=ts_utc,
            epoch_sec=epoch_sec,
            year_utc=year_utc,
            kind="ad",
            platform=platform,
            is_ad=True,
            unavailable=False,
            video_id=extract_video_id(title_url),
            channel_id=None,
            channel_name_raw=None,
            channel_name=None,
            had_channel_spaces=False,
            title=None,
            title_url=title_url,
            page_domain=None,
            page_package=None,
        )

    # 3. post
    if title_raw.startswith(_POST_PREFIX):
        cid, raw_name, stripped_name, had_spaces = _extract_first_subtitle(raw)
        post_title = title_raw[len(_POST_PREFIX) :].strip()
        if post_title.startswith(","):
            post_title = title_raw.strip()
        return ParsedWatchEvent(
            ts_utc=ts_utc,
            epoch_sec=epoch_sec,
            year_utc=year_utc,
            kind="post",
            platform=platform,
            is_ad=False,
            unavailable=False,
            video_id=None,
            channel_id=cid,
            channel_name_raw=raw_name,
            channel_name=stripped_name,
            had_channel_spaces=had_spaces,
            title=post_title or None,
            title_url=title_url,
            page_domain=None,
            page_package=None,
        )

    # 4. video
    if title_raw.startswith(_VIDEO_PREFIX):
        vid = extract_video_id(title_url)
        cid, raw_name, stripped_name, had_spaces = _extract_first_subtitle(raw)
        clean_title: str | None = title_raw[len(_VIDEO_PREFIX) :].strip()
        unavailable = False
        if not raw.get("subtitles") and clean_title and clean_title.startswith(("http://", "https://")):
            unavailable = True
            clean_title = None
        return ParsedWatchEvent(
            ts_utc=ts_utc,
            epoch_sec=epoch_sec,
            year_utc=year_utc,
            kind="video",
            platform=platform,
            is_ad=False,
            unavailable=unavailable,
            video_id=vid,
            channel_id=cid,
            channel_name_raw=raw_name,
            channel_name=stripped_name,
            had_channel_spaces=had_spaces,
            title=clean_title or None,
            title_url=title_url,
            page_domain=None,
            page_package=None,
        )

    # 5. survey (never access subtitles[0] assuming channel structure)
    if title_raw.startswith("Вы ответили"):
        return ParsedWatchEvent(
            ts_utc=ts_utc,
            epoch_sec=epoch_sec,
            year_utc=year_utc,
            kind="survey",
            platform=platform,
            is_ad=has_ad_detail,
            unavailable=False,
            video_id=None,
            channel_id=None,
            channel_name_raw=None,
            channel_name=None,
            had_channel_spaces=False,
            title=title_raw.strip() or None,
            title_url=title_url,
            page_domain=None,
            page_package=None,
        )

    # 6. unknown fallback (recorded, never crashes)
    return ParsedWatchEvent(
        ts_utc=ts_utc,
        epoch_sec=epoch_sec,
        year_utc=year_utc,
        kind="unknown",
        platform=platform,
        is_ad=has_ad_detail,
        unavailable=False,
        video_id=extract_video_id(title_url),
        channel_id=None,
        channel_name_raw=None,
        channel_name=None,
        had_channel_spaces=False,
        title=title_raw.strip() or None,
        title_url=title_url,
        page_domain=None,
        page_package=None,
    )


def classify_search_event(raw: dict) -> ParsedSearchEvent:
    """Classify one search-history entry, separating real searches from embedded ads."""
    title_raw = str(raw.get("title") or "")
    title_url = raw.get("titleUrl")
    has_ad = _has_ad_details(raw)
    _, epoch_sec, year_utc = parse_utc_timestamp(str(raw["time"]))
    ts_utc = str(raw["time"])
    platform = _detect_platform(raw, title_url)

    if has_ad:
        if title_raw.startswith("Посещена страница"):
            kind: SearchKind = "ad_page"
        elif title_raw.startswith("Вы ответили"):
            kind = "ad_survey"
        else:
            kind = "ad_video"
        return ParsedSearchEvent(ts_utc, epoch_sec, year_utc, kind, platform, None, None)

    if title_raw.startswith(_SEARCH_PREFIX):
        query_raw = title_raw[len(_SEARCH_PREFIX) :].strip()
        if not query_raw and title_url:
            qs = parse_qs(urlparse(title_url).query)
            query_raw = (qs.get("search_query") or qs.get("q") or [""])[0].strip()
        query_norm = query_raw.strip().lower() if query_raw else None
        return ParsedSearchEvent(ts_utc, epoch_sec, year_utc, "search", platform, query_raw or None, query_norm)

    if title_raw.startswith("Посещена страница"):
        return ParsedSearchEvent(ts_utc, epoch_sec, year_utc, "ad_page", platform, None, None)
    if title_raw.startswith("Вы ответили"):
        return ParsedSearchEvent(ts_utc, epoch_sec, year_utc, "ad_survey", platform, None, None)
    if title_raw.startswith(_VIDEO_PREFIX):
        return ParsedSearchEvent(ts_utc, epoch_sec, year_utc, "ad_video", platform, None, None)

    return ParsedSearchEvent(ts_utc, epoch_sec, year_utc, "unknown", platform, None, None)


def parse_subscriptions_rows(stream: TextIO | Iterable[str]) -> list[tuple[str, str, str]]:
    """Parse Takeout subscriptions CSV via `csv.reader`, skipping header and empty rows."""
    reader = csv.reader(stream)
    results: list[tuple[str, str, str]] = []
    seen: set[str] = set()
    for row in reader:
        if not row or not any(cell.strip() for cell in row):
            continue
        channel_id = row[0].strip()
        if not channel_id or channel_id in ("Идентификатор канала", "Channel Id", "Channel ID"):
            continue
        if channel_id in seen:
            continue
        seen.add(channel_id)
        channel_url = row[1].strip() if len(row) > 1 else f"https://www.youtube.com/channel/{channel_id}"
        channel_title = row[2].strip() if len(row) > 2 else channel_id
        results.append((channel_id, channel_url, channel_title))
    return results
