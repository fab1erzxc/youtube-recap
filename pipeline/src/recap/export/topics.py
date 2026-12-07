"""Semantic topic clusters (Wikipedia topicCategories + YouTube categoryId + safe word-boundary dictionaries)."""

from __future__ import annotations

import re
from dataclasses import dataclass


@dataclass(frozen=True)
class TopicClusterDef:
    """Topic cluster metadata exported into `manifest.json`."""

    idx: int
    id: str
    label_ru: str
    color: str


TOPIC_CLUSTERS: tuple[TopicClusterDef, ...] = (
    TopicClusterDef(0, "ai_tech", "AI, Код & Гаджеты", "#06B6D4"),
    TopicClusterDef(1, "gaming", "Гейминг & Киберспорт", "#8B5CF6"),
    TopicClusterDef(2, "essays_history", "Эссе, История & Разборы", "#F59E0B"),
    TopicClusterDef(3, "music", "Музыка", "#EC4899"),
    TopicClusterDef(4, "cinema_anime", "Кино, Сериалы & Аниме", "#FF2E4C"),
    TopicClusterDef(5, "auto", "Авто и Техника", "#F97316"),
    TopicClusterDef(6, "science_edu", "Наука & Образование", "#10B981"),
    TopicClusterDef(7, "podcasts_interviews", "Подкасты & Интервью", "#6366F1"),
    TopicClusterDef(8, "humor_shows", "Юмор & Шоу", "#EAB308"),
    TopicClusterDef(9, "news_society", "Общество & Политика", "#94A3B8"),
    TopicClusterDef(10, "sports_fitness", "Спорт & Здоровье", "#22C55E"),
    TopicClusterDef(11, "lifestyle_vlog", "Лайфстайл & Влоги", "#14B8A6"),
    TopicClusterDef(12, "other", "Другое", "#52525B"),
)

CLUSTER_ID_TO_IDX: dict[str, int] = {c.id: c.idx for c in TOPIC_CLUSTERS}

_WIKI_TOPIC_MAP: list[tuple[tuple[str, ...], str]] = [
    (("Artificial_intelligence", "Machine_learning", "Software", "Computer", "Technology", "Smartphone", "Consumer_electronics"), "ai_tech"),
    (("Video_game", "Action-adventure_game", "Role-playing_video_game", "Strategy_video_game", "Sports_game", "Puzzle_video_game", "Esports"), "gaming"),
    (("History", "Philosophy", "Literature", "Art", "Biography"), "essays_history"),
    (("Music", "Hip_hop", "Pop_music", "Electronic_music", "Rock_music", "Classical_music", "Singing"), "music"),
    (("Film", "Television", "Animation", "Anime", "Manga", "Comic"), "cinema_anime"),
    (("Automobile", "Motorsport", "Vehicle", "Motorcycle"), "auto"),
    (("Science", "Physics", "Mathematics", "Biology", "Space", "Education", "Knowledge"), "science_edu"),
    (("Podcast", "Interview", "Talk_show"), "podcasts_interviews"),
    (("Humour", "Humor", "Comedy", "Stand-up"), "humor_shows"),
    (("Society", "Politics", "News", "Economics", "Business", "Law", "Military"), "news_society"),
    (("Sport", "Football", "Basketball", "Fitness", "Health", "Physical_fitness", "Martial_art"), "sports_fitness"),
    (("Lifestyle", "Food", "Travel", "Fashion", "Beauty", "Vlog", "Hobby"), "lifestyle_vlog"),
]

# Word-boundary guarded patterns (prefix match on stems >=4 chars or whole-word match for short tokens)
_KEYWORD_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (
        re.compile(
            r"(?<![a-z0-9\u0400-\u04ff])("
            r"llm|gpt|claude|gemini|openai|python|typescript|react|javascript|rust|linux|"
            r"код(?:ир|инг)?|программ\w*|нейросет\w*|айти|разработ\w*|iphone|pixel|samsung|"
            r"ноутбук\w*|смартфон\w*|процессор\w*|видеокарт\w*|гаджет\w*"
            r")(?![a-z0-9\u0400-\u04ff])",
            re.IGNORECASE,
        ),
        "ai_tech",
    ),
    (
        re.compile(
            r"(?<![a-z0-9\u0400-\u04ff])("
            r"minecraft|dota|cs2|cs:go|valorant|elden\s+ring|gta|cyberpunk|rpg|"
            r"прохождени\w*|геймпле\w*|майнкрафт\w*|дота|киберспорт\w*|игр[аыуеой]"
            r")(?![a-z0-9\u0400-\u04ff])",
            re.IGNORECASE,
        ),
        "gaming",
    ),
    (
        re.compile(
            r"(?<![a-z0-9\u0400-\u04ff])("
            r"истори[яиюей]|разбор\w*|эссе|цивилиз\w*|рим\w*|ссср|революц\w*"
            r")(?![a-z0-9\u0400-\u04ff])",
            re.IGNORECASE,
        ),
        "essays_history",
    ),
    (
        re.compile(
            r"(?<![a-z0-9\u0400-\u04ff])("
            r"type\s+beat|remix|official\s+audio|official\s+music|lyrics|phonk|pluggnb|"
            r"клип\w*|трек\w*|песн\w*|альбом\w*|музык\w*"
            r")(?![a-z0-9\u0400-\u04ff])",
            re.IGNORECASE,
        ),
        "music",
    ),
    (
        re.compile(
            r"(?<![a-z0-9\u0400-\u04ff])("
            r"трейлер\w*|аниме|сериал\w*|кино|фильм\w*|манг[аиуе]|anime|trailer|movie|cinema"
            r")(?![a-z0-9\u0400-\u04ff])",
            re.IGNORECASE,
        ),
        "cinema_anime",
    ),
    (
        re.compile(
            r"(?<![a-z0-9\u0400-\u04ff])("
            r"авто|тачк\w*|машин\w*|тест-драйв\w*|bmw|mercedes|porsche|двигател\w*|car\s+review"
            r")(?![a-z0-9\u0400-\u04ff])",
            re.IGNORECASE,
        ),
        "auto",
    ),
    (
        re.compile(
            r"(?<![a-z0-9\u0400-\u04ff])("
            r"физик\w*|математ\w*|космос\w*|наук\w*|лекци\w*|veritasium|3blue1brown|science"
            r")(?![a-z0-9\u0400-\u04ff])",
            re.IGNORECASE,
        ),
        "science_edu",
    ),
    (
        re.compile(
            r"(?<![a-z0-9\u0400-\u04ff])(подкаст\w*|интервью|podcast|interview)(?![a-z0-9\u0400-\u04ff])",
            re.IGNORECASE,
        ),
        "podcasts_interviews",
    ),
    (
        re.compile(
            r"(?<![a-z0-9\u0400-\u04ff])(стендап\w*|standup|прикол\w*|мем\w*|челлендж\w*|юмор\w*)(?![a-z0-9\u0400-\u04ff])",
            re.IGNORECASE,
        ),
        "humor_shows",
    ),
    (
        re.compile(
            r"(?<![a-z0-9\u0400-\u04ff])(новост\w*|политик\w*|экономик\w*|рынок|крипт\w*|финанс\w*|geopolitics)(?![a-z0-9\u0400-\u04ff])",
            re.IGNORECASE,
        ),
        "news_society",
    ),
    (
        re.compile(
            r"(?<![a-z0-9\u0400-\u04ff])(тренировк\w*|футбол\w*|ufc|бокс|спорт\w*|бег|фитнес\w*|workout|gym)(?![a-z0-9\u0400-\u04ff])",
            re.IGNORECASE,
        ),
        "sports_fitness",
    ),
    (
        re.compile(
            r"(?<![a-z0-9\u0400-\u04ff])(влог\w*|vlog|путешеств\w*|переезд\w*|рецепт\w*|еда)(?![a-z0-9\u0400-\u04ff])",
            re.IGNORECASE,
        ),
        "lifestyle_vlog",
    ),
]

_CATEGORY_ID_MAP: dict[str, str] = {
    "1": "cinema_anime",      # Film & Animation
    "2": "auto",              # Autos & Vehicles
    "10": "music",            # Music
    "15": "lifestyle_vlog",   # Pets & Animals
    "17": "sports_fitness",   # Sports
    "19": "lifestyle_vlog",   # Travel & Events
    "20": "gaming",           # Gaming
    "23": "humor_shows",      # Comedy
    "25": "news_society",     # News & Politics
    "26": "lifestyle_vlog",   # Howto & Style
    "27": "science_edu",      # Education
    "28": "ai_tech",          # Science & Technology
}

_CYRILLIC_RE = re.compile(r"[\u0400-\u04FF]")
_LATIN_RE = re.compile(r"[A-Za-z]")
_CJK_RE = re.compile(r"[\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]")


def map_topic_cluster(
    *,
    topic_urls: list[str] | None,
    category_id: str | None,
    title: str | None,
    tags: list[str] | None,
    channel_title: str | None,
) -> str:
    """Classify video using Wikipedia topicCategories first, then categoryId + word-boundary dictionaries."""
    text = " ".join(part for part in (title or "", channel_title or "", " ".join(tags or [])) if part)

    # 1. Wikipedia topicCategories URIs from YouTube Data API v3 (highest-trust primary signal)
    wiki_joined = " ".join(topic_urls or [])
    if wiki_joined:
        for tokens, cluster in _WIKI_TOPIC_MAP:
            if any(tok in wiki_joined for tok in tokens):
                # Refine generic Technology/Knowledge/Society via strong domain keywords if present
                if cluster in ("ai_tech", "science_edu", "news_society", "lifestyle_vlog"):
                    for pattern, kw_cluster in _KEYWORD_PATTERNS:
                        if kw_cluster in ("ai_tech", "essays_history", "podcasts_interviews") and pattern.search(text):
                            return kw_cluster
                return cluster

    # 2. Word-boundary RU/EN keyword refinement
    if text:
        for pattern, cluster in _KEYWORD_PATTERNS:
            if pattern.search(text):
                return cluster

    # 3. YouTube categoryId fallback
    if category_id and category_id in _CATEGORY_ID_MAP:
        return _CATEGORY_ID_MAP[category_id]

    return "other"


def detect_language(default_audio_language: str | None, title: str | None) -> str:
    """Detect normalized content language ('ru', 'en', 'other', or 'unknown')."""
    if default_audio_language:
        norm = default_audio_language.strip().lower().split("-")[0].split("_")[0]
        if norm in ("ru", "uk", "be", "kk"):
            return "ru"
        if norm == "en":
            return "en"
        if norm:
            return "other"

    if not title:
        return "unknown"
    cyrl = len(_CYRILLIC_RE.findall(title))
    latn = len(_LATIN_RE.findall(title))
    cjk = len(_CJK_RE.findall(title))
    total = cyrl + latn + cjk
    if total == 0:
        return "unknown"
    if cyrl / total >= 0.30:
        return "ru"
    if latn >= cyrl and latn / total >= 0.30:
        return "en"
    return "other"
