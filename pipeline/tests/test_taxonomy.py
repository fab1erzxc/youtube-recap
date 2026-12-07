"""Unit tests for Takeout classification, URL parsing, search taxonomy, and subscriptions CSV."""

from __future__ import annotations

from io import StringIO

from recap.ingest.taxonomy import (
    classify_search_event,
    classify_watch_event,
    extract_channel_id,
    extract_page_target,
    extract_video_id,
    parse_subscriptions_rows,
)


def test_watch_priority_page_click_beats_ad_details() -> None:
    event = {
        "header": "YouTube",
        "title": "Посещена страница https://ads.example.com?gad_source=2",
        "titleUrl": "https://www.google.com/url?q=https://ads.example.com%3Fgad_source%3D2&usg=abc",
        "time": "2025-12-02T19:14:05.103Z",
        "details": [{"name": "Из рекламы Google"}],
    }
    parsed = classify_watch_event(event)
    assert parsed.kind == "page_click"
    assert parsed.is_ad is True
    assert parsed.page_domain == "ads.example.com"
    assert parsed.page_package is None


def test_watch_page_click_extracts_market_package() -> None:
    event = {
        "header": "YouTube",
        "title": "Посещена страница market://details?id=com.example.game&referrer=1",
        "titleUrl": "https://www.google.com/url?q=market://details?id%3Dcom.example.game%26referrer%3D1",
        "time": "2022-06-01T12:00:00.000Z",
        "details": [{"name": "Из рекламы Google"}],
    }
    parsed = classify_watch_event(event)
    assert parsed.kind == "page_click"
    assert parsed.page_domain == "play.google.com"
    assert parsed.page_package == "com.example.game"


def test_watch_ad_not_triggered_by_word_reklama_in_video_title() -> None:
    event = {
        "header": "YouTube",
        "title": "Просмотрено видео Разбор — РЕКЛАМА И ЭКСПЕРИМЕНТЫ",
        "titleUrl": "https://www.youtube.com/watch?v=abc12345678",
        "subtitles": [
            {"name": "Тестовый Канал ", "url": "https://www.youtube.com/channel/UC1234567890abcdef"},
        ],
        "time": "2025-02-01T10:00:00Z",
    }
    parsed = classify_watch_event(event)
    assert parsed.kind == "video"
    assert parsed.is_ad is False
    assert parsed.channel_name == "Тестовый Канал"
    assert parsed.had_channel_spaces is True


def test_watch_ad_by_details_or_banner_title() -> None:
    ad_detail = {
        "header": "YouTube",
        "title": "Просмотрено видео Ad Video",
        "titleUrl": "https://www.youtube.com/watch?v=ad123",
        "details": [{"name": "Из рекламы Google"}],
        "time": "2022-05-01T10:00:00Z",
    }
    ad_banner = {
        "header": "YouTube",
        "title": "Просмотрена реклама на главной странице YouTube",
        "time": "2026-12-05T14:32:49.652Z",
    }
    assert classify_watch_event(ad_detail).kind == "ad"
    assert classify_watch_event(ad_banner).kind == "ad"


def test_watch_survey_handles_two_subtitles_safely() -> None:
    survey = {
        "header": "YouTube",
        "title": "Вы ответили на вопрос",
        "subtitles": [{"name": "Вопрос: Тест"}, {"name": "Ответ: Нет"}],
        "time": "2022-12-26T07:58:32.324Z",
    }
    parsed = classify_watch_event(survey)
    assert parsed.kind == "survey"
    assert parsed.channel_id is None


def test_watch_unavailable_video_nulls_title_and_keeps_video_id() -> None:
    deleted = {
        "header": "YouTube",
        "title": "Просмотрено видео https://www.youtube.com/watch?v=deadbeef123",
        "titleUrl": "https://www.youtube.com/watch?v=deadbeef123",
        "time": "2023-01-01T00:00:00Z",
    }
    parsed = classify_watch_event(deleted)
    assert parsed.kind == "video"
    assert parsed.unavailable is True
    assert parsed.title is None
    assert parsed.video_id == "deadbeef123"


def test_watch_music_platform_detection_and_post() -> None:
    music = {
        "header": "YouTube Музыка",
        "title": "Просмотрено видео Track Name",
        "titleUrl": "https://music.youtube.com/watch?v=mus123&list=RDAMVM",
        "subtitles": [{"name": "Artist", "url": "https://www.youtube.com/channel/UCartist1"}],
        "time": "2024-03-01T08:00:00Z",
    }
    post = {
        "header": "YouTube",
        "title": "Просмотрена запись Poll\nSecond line",
        "titleUrl": "https://www.youtube.com/post/Ugkx123",
        "subtitles": [{"name": "Creator", "url": "https://www.youtube.com/channel/UCcreator1"}],
        "time": "2026-12-04T11:33:30.826Z",
    }
    p_music = classify_watch_event(music)
    p_post = classify_watch_event(post)
    assert p_music.kind == "video"
    assert p_music.platform == "music"
    assert p_music.video_id == "mus123"
    assert p_post.kind == "post"
    assert p_post.channel_id == "UCcreator1"


def test_url_and_channel_extractors() -> None:
    assert extract_video_id("https://www.youtube.com/watch?v=abc_123&t=45") == "abc_123"
    assert extract_video_id("https://www.youtube.com/shorts/short99?feature=share") == "short99"
    assert extract_video_id("https://youtu.be/tiny88?si=xyz") == "tiny88"
    assert extract_channel_id("https://www.youtube.com/channel/UC0000000000000000000001") == "UC0000000000000000000001"
    assert extract_page_target("https://www.google.com/url?q=https://sub.example.com/path?a=1") == ("sub.example.com", None)


def test_search_classification_and_subscriptions_csv() -> None:
    real_search = {
        "header": "YouTube Музыка",
        "title": "Выполнен поиск   Synthwave Mix  ",
        "titleUrl": "https://music.youtube.com/search?q=Synthwave+Mix",
        "time": "2025-05-01T12:00:00Z",
    }
    ad_search = {
        "header": "YouTube",
        "title": "Просмотрено видео Promo Ad",
        "details": [{"name": "Из рекламы Google"}],
        "time": "2022-05-01T12:00:00Z",
    }
    p_real = classify_search_event(real_search)
    p_ad = classify_search_event(ad_search)
    assert p_real.kind == "search"
    assert p_real.platform == "music"
    assert p_real.query_norm == "synthwave mix"
    assert p_ad.kind == "ad_video"

    csv_data = StringIO(
        'Идентификатор канала,URL канала,Название канала\n'
        'UC1,http://www.youtube.com/channel/UC1,"Channel, With Comma"\n'
        ',,\n'
        '\n'
    )
    subs = parse_subscriptions_rows(csv_data)
    assert len(subs) == 1
    assert subs[0] == ("UC1", "http://www.youtube.com/channel/UC1", "Channel, With Comma")
