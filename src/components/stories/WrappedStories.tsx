import { toPng } from 'html-to-image';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Flame,
  Sparkles,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { RecapReport } from '../../analytics';
import { AiInsightsPayload, Manifest } from '../../data/types';
import { formatDateRu, formatDecimal, formatHours, formatInt, formatPct } from '../../lib/format';
import { InfoTooltip } from '../ui/InfoTooltip';

interface WrappedStoriesProps {
  report: RecapReport;
  manifest: Manifest;
  aiInsights: AiInsightsPayload | null;
  onSelectChannel: (channelId: string) => void;
  onSelectDay: (day: string) => void;
  onSwitchToExplorer: () => void;
}

const SLIDE_TITLES = [
  'Твой масштаб',
  'Баттл форматов',
  'Пьедестал каналов',
  'Твоя персона',
  'Ритм и Пояса',
  'Одержимости и Реплеи',
  'Парадокс подписок',
  'Кроличьи норы поиска',
  'Семь лет (2020 → 2026)',
  'Итоговый постер',
];

export function WrappedStories({
  report,
  manifest,
  aiInsights,
  onSelectChannel,
  onSelectDay,
  onSwitchToExplorer,
}: WrappedStoriesProps) {
  const [slide, setSlide] = useState(0);
  const [rankBy, setRankBy] = useState<'hours' | 'views'>('hours');
  const [privacyMode, setPrivacyMode] = useState(false);
  const [exporting, setExporting] = useState<'9:16' | '16:9' | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const scopeTitle =
    report.view.filters.scope === 'all' ? '2020–2026' : String(report.view.filters.scope);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        setSlide((s) => Math.min(SLIDE_TITLES.length - 1, s + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setSlide((s) => Math.max(0, s - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const { volume, timing, channels, search, persona, evolutionByYear } = report;
  const useRawHours = report.view.filters.watchMetricMode === 'raw';
  const primaryHours = useRawHours ? volume.rawHours : volume.smartHours;
  const hoursLabel = useRawHours ? 'Raw Duration Hours' : 'Smart Watch Hours';

  const topChannels = [...report.channels.channels]
    .sort((a, b) =>
      rankBy === 'hours'
        ? (useRawHours ? b.rawHours - a.rawHours : b.smartHours - a.smartHours)
        : b.views - a.views,
    )
    .slice(0, 5);

  const handleDownloadPng = async (ratio: '9:16' | '16:9') => {
    if (!cardRef.current) return;
    setExporting(ratio);
    try {
      const width = ratio === '9:16' ? 540 : 960;
      const height = ratio === '9:16' ? 960 : 540;
      const dataUrl = await toPng(cardRef.current, {
        cacheBust: true,
        pixelRatio: 2,
        backgroundColor: '#09090B',
        width,
        height,
        style: {
          width: `${width}px`,
          height: `${height}px`,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
        },
      });
      const link = document.createElement('a');
      link.download = `youtube-recap-${scopeTitle}-${ratio.replace(':', 'x')}.png`;
      link.href = dataUrl;
      link.click();
    } finally {
      setExporting(null);
    }
  };

  const maskChannel = (name: string, index: number) =>
    privacyMode ? `Канал #${index + 1}` : name;

  const totals = manifest.totals as Record<string, number>;
  const is2026 = report.view.filters.scope === 2026;

  return (
    <section aria-label="Wrapped Stories" className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      {/* Progress bar */}
      <div className="mb-6 flex items-center gap-1.5">
        {SLIDE_TITLES.map((title, idx) => (
          <button
            key={title}
            type="button"
            onClick={() => setSlide(idx)}
            title={`${idx + 1}. ${title}`}
            aria-label={`Слайд ${idx + 1}: ${title}`}
            className={`h-1.5 flex-1 rounded-full transition-all ${
              idx === slide
                ? 'bg-[#FF2E4C] shadow-sm shadow-[#FF2E4C]/50'
                : idx < slide
                  ? 'bg-zinc-500'
                  : 'bg-zinc-800 hover:bg-zinc-700'
            }`}
          />
        ))}
      </div>

      {/* Slide stage */}
      <div className="relative min-h-[540px] overflow-hidden rounded-3xl border border-zinc-800/90 bg-gradient-to-br from-[#14141B] via-[#0E0E13] to-[#09090B] p-6 shadow-2xl sm:p-10">
        <div className="mb-6 flex items-center justify-between text-xs text-zinc-400">
          <span className="font-mono uppercase tracking-widest text-[#FF2E4C]">
            Слайд {slide + 1} / {SLIDE_TITLES.length} · {scopeTitle}
          </span>
          <span className="font-mono">{SLIDE_TITLES[slide]}</span>
        </div>

        {/* Slide 1: Scale */}
        {slide === 0 && (
          <div className="space-y-8">
            <div>
              <h1 className="font-display text-4xl font-bold tracking-tight text-white sm:text-6xl">
                {formatInt(volume.views)} <span className="text-[#FF2E4C]">просмотров</span>
              </h1>
              <p className="mt-3 max-w-2xl text-base text-zinc-300">
                За период <strong className="text-white">{scopeTitle}</strong> ты открыл(а){' '}
                <strong className="text-white">{formatInt(volume.uniqueVideos)}</strong> уникальных видео с{' '}
                <strong className="text-white">{formatInt(volume.uniqueChannels)}</strong> каналов
                {volume.isPartialScope && ' (с учётом неполных лет, нормировка на день)'}.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-2xl border border-zinc-800 bg-[#121217]/80 p-5">
                <div className="flex items-center text-xs text-zinc-400">
                  {hoursLabel}
                  <InfoTooltip
                    title={hoursLabel}
                    formula={useRawHours ? 'Σ durationSec / 3600' : 'Σ estWatchSec / 3600'}
                    note="Сессии 45 мин, обнуление 0с превью и скипов <10с, кап длинных стримов 1ч."
                    coveragePct={volume.apiCoveragePct}
                  />
                </div>
                <div className="mt-2 font-display text-3xl font-bold text-amber-400 tabular-nums">
                  {manifest.hasApiEnrichment ? formatHours(primaryHours) : 'Нужен API-ключ'}
                </div>
                <div className="mt-1 text-xs text-zinc-500">
                  {useRawHours
                    ? `Smart модель: ${formatHours(volume.smartHours)}`
                    : `Raw хронометраж: ${formatHours(volume.rawHours)}`}
                </div>
              </div>

              <div className="rounded-2xl border border-zinc-800 bg-[#121217]/80 p-5">
                <div className="text-xs text-zinc-400">Темп в день</div>
                <div className="mt-2 font-display text-3xl font-bold text-white tabular-nums">
                  {formatDecimal(volume.viewsPerPeriodDay, 1)} <span className="text-base text-zinc-400">/ дн</span>
                </div>
                {volume.deltaVsPrevDailyPct !== null && (
                  <div className="mt-1 text-xs text-zinc-400">
                    {volume.deltaVsPrevDailyPct >= 0 ? 'Рост' : 'Спад'} к прошлому году:{' '}
                    <span className={volume.deltaVsPrevDailyPct >= 0 ? 'text-emerald-400' : 'text-[#FF2E4C]'}>
                      {formatPct(volume.deltaVsPrevDailyPct)}
                    </span>
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-zinc-800 bg-[#121217]/80 p-5">
                <div className="text-xs text-zinc-400">Исчезнувшие видео</div>
                <div className="mt-2 font-display text-3xl font-bold text-zinc-200 tabular-nums">
                  {formatInt(volume.unavailableCount)}
                </div>
                <div className="mt-1 text-xs text-zinc-500">
                  {formatPct(volume.unavailablePct)} удалено или скрыто
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Slide 2: Formats battle */}
        {slide === 1 && (
          <div className="space-y-6">
            <h2 className="font-display text-3xl font-bold text-white sm:text-4xl">
              Баттл форматов: <span className="text-cyan-400">Long-form</span> vs{' '}
              <span className="text-[#FF2E4C]">Shorts</span>
            </h2>
            <p className="text-sm text-zinc-400">
              Клики и реальное время рассказывают две разные истории: короткие видео набирают массу кликов, но длинные забирают часы.
            </p>
            <div className="grid gap-6 sm:grid-cols-2">
              <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-5">
                <div className="text-xs font-medium text-zinc-400">По количеству просмотров</div>
                <div className="mt-4 space-y-3">
                  <div>
                    <div className="flex justify-between text-sm">
                      <span className="text-cyan-300">Длинные видео</span>
                      <span className="font-mono tabular-nums">{formatInt(volume.longViews)}</span>
                    </div>
                    <div className="mt-1.5 h-3 rounded-full bg-zinc-800 overflow-hidden">
                      <div
                        className="h-full bg-cyan-400"
                        style={{ width: `${volume.views > 0 ? (volume.longViews / volume.views) * 100 : 0}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-sm">
                      <span className="text-[#FF2E4C]">Shorts</span>
                      <span className="font-mono tabular-nums">{formatInt(volume.shortsViews)}</span>
                    </div>
                    <div className="mt-1.5 h-3 rounded-full bg-zinc-800 overflow-hidden">
                      <div
                        className="h-full bg-[#FF2E4C]"
                        style={{ width: `${volume.views > 0 ? (volume.shortsViews / volume.views) * 100 : 0}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-5">
                <div className="text-xs font-medium text-zinc-400">По Smart Watch Hours</div>
                {!manifest.hasApiEnrichment ? (
                  <div className="mt-4 text-sm text-amber-300">
                    Нужен ключ <code>YOUTUBE_DATA_API_V3</code> для расчёта длительности и часов просмотра.
                  </div>
                ) : (
                  <div className="mt-4 space-y-3">
                    <div>
                      <div className="flex justify-between text-sm">
                        <span className="text-cyan-300">Длинные видео</span>
                        <span className="font-mono tabular-nums">{formatHours(volume.longSmartHours)}</span>
                      </div>
                      <div className="mt-1.5 h-3 rounded-full bg-zinc-800 overflow-hidden">
                        <div
                          className="h-full bg-cyan-400"
                          style={{ width: `${volume.smartHours > 0 ? (volume.longSmartHours / volume.smartHours) * 100 : 0}%` }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-sm">
                        <span className="text-[#FF2E4C]">Shorts (с петлёй ×1.15)</span>
                        <span className="font-mono tabular-nums">{formatHours(volume.shortsSmartHours)}</span>
                      </div>
                      <div className="mt-1.5 h-3 rounded-full bg-zinc-800 overflow-hidden">
                        <div
                          className="h-full bg-[#FF2E4C]"
                          style={{ width: `${volume.smartHours > 0 ? (volume.shortsSmartHours / volume.smartHours) * 100 : 0}%` }}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Slide 3: Channel Podium */}
        {slide === 2 && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-3xl font-bold text-white">Пьедестал каналов</h2>
              <div className="inline-flex rounded-xl border border-zinc-800 bg-[#121217] p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setRankBy('hours')}
                  className={`rounded-lg px-3 py-1 transition ${
                    rankBy === 'hours' ? 'bg-[#FF2E4C] text-white' : 'text-zinc-400'
                  }`}
                >
                  По Smart-часам
                </button>
                <button
                  type="button"
                  onClick={() => setRankBy('views')}
                  className={`rounded-lg px-3 py-1 transition ${
                    rankBy === 'views' ? 'bg-[#FF2E4C] text-white' : 'text-zinc-400'
                  }`}
                >
                  По кликам
                </button>
              </div>
            </div>

            <div className="space-y-3">
              {topChannels.map((ch, idx) => (
                <button
                  key={ch.channelId}
                  type="button"
                  onClick={() => onSelectChannel(ch.channelId)}
                  className="flex w-full items-center justify-between rounded-2xl border border-zinc-800 bg-[#121217]/90 px-4 py-3 text-left transition hover:border-[#FF2E4C]/50"
                >
                  <div className="flex items-center gap-3.5">
                    <span className="w-6 font-mono text-lg font-bold text-zinc-500">#{idx + 1}</span>
                    {ch.avatarUrl ? (
                      <img src={ch.avatarUrl} alt={ch.title} referrerPolicy="no-referrer" className="h-10 w-10 rounded-full object-cover" />
                    ) : (
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-zinc-800 font-bold text-zinc-300">
                        {ch.title.slice(0, 1)}
                      </div>
                    )}
                    <div>
                      <div className="font-semibold text-white">{ch.title}</div>
                      <div className="text-xs text-zinc-400">
                        {ch.isSubscribed ? 'В подписках' : 'Без подписки'} · {formatInt(ch.uniqueVideos)} видео
                      </div>
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-sm font-bold text-amber-400">
                      {formatHours(useRawHours ? ch.rawHours : ch.smartHours)}
                    </div>
                    <div className="text-xs text-zinc-400">{formatInt(ch.views)} просм.</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Slide 4: Persona Radar + AI */}
        {slide === 3 && (
          <div className="grid gap-6 md:grid-cols-2 items-center">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-violet-500/15 px-3 py-1 text-xs font-medium text-violet-300">
                <Sparkles className="h-3.5 w-3.5" /> Твой архетип зрителя
              </div>
              <h2 className="font-display text-3xl font-bold text-white">{persona.archetype.title}</h2>
              <p className="text-sm text-zinc-300">{persona.archetype.tagline}</p>
              <p className="text-xs leading-relaxed text-zinc-400">{persona.archetype.description}</p>
              <div className="space-y-1.5 pt-2">
                {persona.axes.map((ax) => (
                  <div key={ax.id} className="flex items-center justify-between gap-4 text-xs">
                    <span className="shrink-0 text-zinc-300">{ax.label}</span>
                    <span className="text-right font-mono text-cyan-300 tabular-nums">{ax.score}/100 · {ax.evidence}</span>
                  </div>
                ))}
              </div>
              {aiInsights && (
                <div className="rounded-xl border border-violet-500/30 bg-violet-500/10 p-3 text-xs text-violet-100">
                  <div className="font-semibold">AI-рецензия ({aiInsights.model}): {aiInsights.headline}</div>
                  <div className="mt-1 text-violet-200/80">{aiInsights.summary}</div>
                </div>
              )}
            </div>
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={persona.axes} outerRadius="62%" margin={{ top: 18, right: 56, bottom: 18, left: 56 }}>
                  <PolarGrid stroke="#27272A" />
                  <PolarAngleAxis dataKey="label" tick={{ fill: '#A1A1AA', fontSize: 10 }} />
                  <Radar
                    dataKey="score"
                    stroke="#FF2E4C"
                    fill="#FF2E4C"
                    fillOpacity={0.35}
                  />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Slide 5: Circadian Rhythm & Peak Day */}
        {slide === 4 && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="font-display text-3xl font-bold text-white">Ритм и География поясов</h2>
                <p className="mt-1 text-sm text-zinc-400">
                  Суточный профиль с учётом {timing.geography.tzSwitches} смен часовых поясов (прайм-час: {timing.primeHour}:00, ночная доля 00–05: {formatPct(timing.nightShare)}).
                </p>
              </div>
              {timing.peakDay && (
                <button
                  type="button"
                  onClick={() => onSelectDay(timing.peakDay!.day)}
                  className="rounded-xl border border-[#FF2E4C]/40 bg-[#FF2E4C]/10 px-4 py-2 text-left text-xs transition hover:bg-[#FF2E4C]/20"
                >
                  <div className="text-[#FF2E4C] font-semibold">Пик: {formatDateRu(timing.peakDay.day)}</div>
                  <div className="font-mono text-white">{formatInt(timing.peakDay.views)} видео · открыть таймлайн →</div>
                </button>
              )}
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={timing.hourly}>
                  <XAxis dataKey="hour" tickFormatter={(h) => `${h}:00`} stroke="#52525B" fontSize={11} />
                  <YAxis stroke="#52525B" fontSize={11} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#18181F', borderColor: '#27272A', borderRadius: 12 }}
                    labelFormatter={(h) => `${String(h).padStart(2, '0')}:00`}
                  />
                  <Area type="monotone" dataKey="views" stroke="#06B6D4" fill="#06B6D4" fillOpacity={0.25} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Slide 6: Obsessions & Replays */}
        {slide === 5 && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h2 className="font-display text-3xl font-bold text-white">Одержимости и реплеи</h2>
              <div className="inline-flex items-center gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-2">
                <Flame className="h-5 w-5 text-amber-400" />
                <div className="text-xs">
                  <div className="font-bold text-white">{formatInt(volume.longestStreakDays)} дней подряд</div>
                  <div className="text-amber-200/80">Макс. пауза: {volume.maxPauseDays} дн.</div>
                </div>
              </div>
            </div>
            <div className="space-y-2.5">
              {channels.comfortVideos.slice(0, 6).map((v) => (
                <div
                  key={v.videoId}
                  className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-[#121217] px-4 py-3 text-sm"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-white">{v.title}</div>
                    <div className="text-xs text-zinc-400">{v.channelTitle ?? 'Без канала'}</div>
                  </div>
                  <div className="shrink-0 font-mono text-amber-400 font-bold tabular-nums">
                    {v.views}×
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Slide 7: Subscriptions Paradox */}
        {slide === 6 && (
          <div className="space-y-6">
            <h2 className="font-display text-3xl font-bold text-white">Парадокс подписок</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-5">
                <div className="text-xs text-zinc-400">Активные подписки (только видео)</div>
                <div className="mt-2 font-display text-4xl font-bold text-emerald-400 tabular-nums">
                  {formatPct(channels.subscriptionsAudit.activeSubsChannelPct)}
                </div>
                <div className="mt-1 text-xs text-zinc-300">
                  {formatInt(channels.subscriptionsAudit.activeSubsCount)} из{' '}
                  {formatInt(channels.subscriptionsAudit.totalSubscriptions)} подписок смотрелись в этом окне
                  {is2026 && totals.subs_2026_vp
                    ? ` (${formatInt(totals.subs_2026_vp)} / ${formatPct(totals.subs_2026_vp / totals.subscriptions_total)} с учётом постов)`
                    : ''}
                  .
                </div>
              </div>
              <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-5">
                <div className="text-xs text-zinc-400">Каналы без подписки</div>
                <div className="mt-2 font-display text-4xl font-bold text-[#FF2E4C] tabular-nums">
                  {formatPct(channels.subscriptionsAudit.unsubscribedChannelPct)}
                </div>
                <div className="mt-1 text-xs text-zinc-300">
                  {formatInt(channels.subscriptionsAudit.unsubscribedChannelsCount)} из{' '}
                  {formatInt(channels.channels.length)} просмотренных видео-каналов не в подписках
                  {is2026 && totals.unsub_2026_vp
                    ? ` (${formatInt(totals.unsub_2026_vp)} из ${formatInt(totals.channels_2026_vp)} с постами)`
                    : ''}
                  .
                </div>
              </div>
            </div>
            {channels.shyFans.length > 0 && (
              <div className="rounded-2xl border border-amber-500/25 bg-amber-500/5 p-4 text-sm text-amber-100">
                <strong>Застенчивый фанат:</strong> ты искал(а){' '}
                <span className="font-semibold text-white">«{channels.shyFans[0].title}»</span>{' '}
                {channels.shyFans[0].searchHits} раз(а), посмотрел(а) {channels.shyFans[0].views} видео, но так и не подписался(лась).
              </div>
            )}
          </div>
        )}

        {/* Slide 8: Search & Rabbit Holes */}
        {slide === 7 && (
          <div className="space-y-6">
            <h2 className="font-display text-3xl font-bold text-white">Кроличьи норы поиска</h2>
            <p className="text-sm text-zinc-400">
              {formatInt(search.totalSearches)} очищенных запросов ({formatInt(search.uniqueNormQueries)} уникальных). Конверсия в просмотр за 15 мин: {formatPct(search.conversionRate15m)}.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-4 space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Топ запросов</div>
                {search.topQueries.slice(0, 6).map((q) => (
                  <div key={q.queryNorm} className="flex justify-between text-xs">
                    <span className="truncate text-zinc-200">{q.displayQuery}</span>
                    <span className="font-mono text-amber-400">{q.count}×</span>
                  </div>
                ))}
              </div>
              <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-4 space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Самые глубокие норы</div>
                {search.rabbitHoles.slice(0, 4).map((rh, i) => (
                  <div key={i} className="rounded-lg bg-zinc-900/80 p-2 text-xs">
                    <div className="font-medium text-cyan-300">«{rh.queryRaw}» → {rh.chainLength} видео</div>
                    <div className="truncate text-zinc-400">{rh.firstVideoTitle}</div>
                  </div>
                ))}
                {search.rabbitHoles.length === 0 && (
                  <div className="text-xs text-zinc-500">Нет длинных поисковых цепочек в выбранном фильтре.</div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Slide 9: 7 Years Arc */}
        {slide === 8 && (
          <div className="space-y-6">
            <h2 className="font-display text-3xl font-bold text-white">Семь лет эволюции (2020–2026)</h2>
            <p className="text-sm text-zinc-400">
              Динамика просмотров, длительности и смена привычек по годам.
            </p>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={evolutionByYear}>
                  <XAxis dataKey="year" stroke="#71717A" fontSize={12} />
                  <YAxis stroke="#71717A" fontSize={11} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#18181F', borderColor: '#27272A', borderRadius: 12 }}
                  />
                  <Bar dataKey="views" name="Просмотры" fill="#FF2E4C" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Slide 10: Final Share Card */}
        {slide === 9 && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-2xl font-bold text-white">Итоговый постер</h2>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPrivacyMode((p) => !p)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                    privacyMode
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-zinc-700 bg-zinc-900 text-zinc-300'
                  }`}
                >
                  {privacyMode ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  {privacyMode ? 'Приватный режим: ВКЛ' : 'Приватный режим'}
                </button>
                <button
                  type="button"
                  disabled={exporting !== null}
                  onClick={() => handleDownloadPng('9:16')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF2E4C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#e11d48]"
                >
                  <Download className="h-3.5 w-3.5" />
                  {exporting === '9:16' ? 'Рендер…' : 'PNG 9:16'}
                </button>
                <button
                  type="button"
                  disabled={exporting !== null}
                  onClick={() => handleDownloadPng('16:9')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-zinc-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  {exporting === '16:9' ? 'Рендер…' : 'PNG 16:9'}
                </button>
              </div>
            </div>

            <div
              ref={cardRef}
              className="mx-auto max-w-xl rounded-3xl border border-zinc-700/80 bg-gradient-to-br from-[#181824] via-[#0E0E14] to-[#09090B] p-6 text-white shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
                <div>
                  <div className="font-mono text-xs uppercase tracking-widest text-[#FF2E4C]">
                    YOUTUBE RECAP · {scopeTitle}
                  </div>
                  <div className="mt-1 font-display text-2xl font-bold">{persona.archetype.title}</div>
                </div>
                <div className="text-right font-mono text-xs text-zinc-400">
                  <div>{formatInt(volume.views)} видео</div>
                  <div className="text-amber-400">{formatHours(primaryHours)} {useRawHours ? 'Raw' : 'Smart'}</div>
                </div>
              </div>

              <div className="my-5 grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-white/5 p-3">
                  <div className="text-zinc-400">Топ-каналы</div>
                  <ol className="mt-1.5 space-y-1">
                    {topChannels.slice(0, 5).map((ch, idx) => (
                      <li key={ch.channelId} className="flex justify-between gap-2">
                        <span className="truncate text-zinc-100">
                          {idx + 1}. {maskChannel(ch.title, idx)}
                        </span>
                        <span className="font-mono text-zinc-400">{ch.views}</span>
                      </li>
                    ))}
                  </ol>
                </div>
                <div className="rounded-xl bg-white/5 p-3">
                  <div className="text-zinc-400">Главные цифры</div>
                  <ul className="mt-1.5 space-y-1 font-mono text-zinc-200">
                    <li>Каналов: {formatInt(volume.uniqueChannels)}</li>
                    <li>Серия: {volume.longestStreakDays} дн.</li>
                    <li>Ночная доля: {formatPct(timing.nightShare)}</li>
                    <li>Shorts: {formatPct(volume.views > 0 ? volume.shortsViews / volume.views : 0)}</li>
                  </ul>
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-zinc-800 pt-3 text-[11px] text-zinc-500">
                <span>Obsidian Editorial Studio</span>
                <span>{privacyMode ? 'Каналы скрыты' : 'Локальный архив'}</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom controls */}
      <div className="mt-5 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setSlide((s) => Math.max(0, s - 1))}
          disabled={slide === 0}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-[#121217] px-4 py-2 text-xs font-medium text-zinc-200 disabled:opacity-40"
        >
          <ChevronLeft className="h-4 w-4" /> Назад
        </button>

        <button
          type="button"
          onClick={onSwitchToExplorer}
          className="text-xs font-medium text-zinc-400 underline-offset-4 hover:text-white hover:underline"
        >
          Перейти в Deep Explorer (12 разделов) →
        </button>

        <button
          type="button"
          onClick={() => setSlide((s) => Math.min(SLIDE_TITLES.length - 1, s + 1))}
          disabled={slide === SLIDE_TITLES.length - 1}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF2E4C] px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"
        >
          Далее <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </section>
  );
}
