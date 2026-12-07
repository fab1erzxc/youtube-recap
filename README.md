# Персональный YouTube Recap (2020–2026)

Локальный статический аналитический комплекс **Obsidian Editorial Studio** для глубокого разбора выгрузки Google Takeout (`YouTube и YouTube Music`) с восстановлением реальной географии часовых поясов из Mi Fitness и обогащением метаданных через YouTube Data API v3.

## Архитектура

1. **Python ETL & SQLite Cache (`pipeline/`)**
   - `ingest`: читает read-only папку `YouTube и YouTube Music/`, классифицирует события по взаимоисключающей таксономии (`page_click → ad → post → video → survey → unknown`), очищает имена каналов от пробелов, склеивает переименованные каналы по `channelId` и строит 100%-покрытый таймлайн часовых поясов из Mi Fitness (`*aggregated_fitness_data.csv` + `*fitness_data.csv`) с подтверждённым оверлеем.
   - `enrich`: батч-клиент YouTube Data API v3 (`videos.list`, `channels.list`, `videoCategories.list`, по 50 ID, порядок `2026 → 2020`) + двухуровневый классификатор Shorts (`--verify-shorts` через `HEAD /shorts/{id}` без траты квоты) с вечным SQLite-кэшем в `data/recap.db`.
   - `export`: глобальная сквозная сессионизация через границы лет, модель **Smart Watch Time**, семантические тематические кластеры (Wikipedia `topicCategories` + словари) и генерация словарных JSON-чанков в `public/data/`.
   - `ai-insights` *(опционально)*: генерация LLM-комментария в `public/data/ai-insights.json` строго по компактному агрегату (~3–4 КБ).
2. **Static Web App (`src/`)**
   - Единая чистая математика метрик в `src/analytics/*.ts`.
   - **Режим 1: Wrapped Stories** — 10 слайдов с клавиатурной навигацией, тумблером «По часам ↔ По кликам», экспортом PNG (`9:16` / `16:9`) и **Приватным режимом**.
   - **Режим 2: Deep Explorer** — 12 интерактивных разделов, календарь `365×1` с лентой часовых поясов, хитмап `7×24`, поиск `minisearch`, «Кроличьи норы», аудит подписок, Drawers дня и канала, виртуализованная таблица всех событий с CSV-экспортом и кнопкой «Скопировать досье для LLM».

## Быстрый старт

```bash
# 1. Зависимости JS и Python
pnpm install
# (на Windows Python-скрипты автоматически используют %LOCALAPPDATA%/youtube-recap-venv через scripts/run-py.mjs)

# 2. Переменные окружения (.env не коммитится)
cp .env.example .env
# Впишите YOUTUBE_DATA_API_V3=...

# 3. Полный прогон ETL + обогащение + экспорт + zod-валидация
pnpm recap

# 4. Локальный предпросмотр
pnpm dev
# или production-сборка:
pnpm build && pnpm preview
```

## Команды

- `pnpm ingest` — парсинг Takeout + Mi Fitness TZ в `data/recap.db`
- `pnpm enrich -- --years 2026 --verify-shorts` — обогащение API v3 (или `--refresh-older-than 30` по политикам YouTube)
- `pnpm export` — пересборка JSON-чанков в `public/data/`
- `pnpm ai-insights` — опциональный LLM-разбор при наличии `LLM_API_KEY`
- `pnpm validate-data` — строгая `zod`-проверка `manifest.json` и `years/*.json`
- `pnpm verify` — полный прогон `pytest`, `validate-data`, `tsc -b`, `vitest`, `vite build` и `check-secrets`

## Методика и допущения

- **Smart Watch Time**: т.к. Google Takeout не хранит время удержания, используется гибридная оценка внутри 45-минутных сессий: `0с` превью и быстрые скипы (`<10с` на длинных роликах) обнуляются, Shorts ограничены `min(1.15 × D, gap)`, а конечные видео сессии — `0.85 × D` (≤30 мин) или `min(0.65 × D, 3600с)` (>30 мин). Рядом в интерфейсе всегда показывается сырой хронометраж (`Raw Duration Hours`).
- **Приватность**: `.env`, `data/`, `public/data/`, `*.db`, `*.pdf`, локальные конфиги (`tz_config.local.json`) и `YouTube и YouTube Music/` исключены в `.gitignore`, страница помечена `noindex`, ключ API физически изолирован от клиентского бандла (проверяется `pnpm check-secrets`).
