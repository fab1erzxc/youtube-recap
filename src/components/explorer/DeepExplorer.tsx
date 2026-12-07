import {
  AlertTriangle,
  Copy,
  Flame,
  Globe,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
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
import { formatDateRu, formatDecimal, formatDuration, formatHours, formatInt, formatPct } from '../../lib/format';
import { CalendarHeatmapWithTz } from '../charts/CalendarHeatmapWithTz';
import { ChannelTreemap } from '../charts/ChannelTreemap';
import { WeeklyHourHeatmap } from '../charts/WeeklyHourHeatmap';
import { MetricCard } from '../ui/MetricCard';
import { RawEventsTable } from './RawEventsTable';
import { SearchExplorerSection } from './SearchExplorerSection';

interface DeepExplorerProps {
  report: RecapReport;
  manifest: Manifest;
  aiInsights: AiInsightsPayload | null;
  sessionGapSec: number;
  onSessionGapChange: (sec: number) => void;
  onSelectChannel: (channelId: string) => void;
  onSelectDay: (day: string) => void;
  onCopyDossier: () => void;
}

const SECTIONS = [
  ['section-hero', '1. Hero & Инсайты'],
  ['section-calendar', '2. Карта года'],
  ['section-channels', '3. Каналы'],
  ['section-rhythm', '4. Ритм и Биндж'],
  ['section-geography', '5. Пояса'],
  ['section-content', '6. Жанры и Свежесть'],
  ['section-subscriptions', '7. Подписки'],
  ['section-search', '8. Поиск и Норы'],
  ['section-ads', '9. Реклама и Посты'],
  ['section-deleted', '10. Удалённое'],
  ['section-evolution', '11. Семь лет'],
  ['section-raw', '12. Сырые данные'],
] as const;

export function DeepExplorer({
  report,
  manifest,
  aiInsights,
  sessionGapSec,
  onSessionGapChange,
  onSelectChannel,
  onSelectDay,
  onCopyDossier,
}: DeepExplorerProps) {
  const { volume, timing, channels, content, search, ads, persona, insights, evolutionByYear, channelRetention } = report;
  const [channelSort, setChannelSort] = useState<'views' | 'smartHours'>('smartHours');
  const [channelFilter, setChannelFilter] = useState('');
  const [calYear, setCalYear] = useState<number>(
    typeof report.view.filters.scope === 'number' ? report.view.filters.scope : 2026,
  );

  const effectiveCalYear = typeof report.view.filters.scope === 'number' ? report.view.filters.scope : calYear;

  const useRawHours = report.view.filters.watchMetricMode === 'raw';

  const sortedChannels = useMemo(() => {
    const q = channelFilter.trim().toLowerCase();
    const list = q
      ? channels.channels.filter((c) => c.title.toLowerCase().includes(q))
      : channels.channels;
    return [...list].sort((a, b) =>
      channelSort === 'smartHours'
        ? (useRawHours ? b.rawHours - a.rawHours : b.smartHours - a.smartHours)
        : b.views - a.views,
    );
  }, [channels.channels, channelSort, channelFilter, useRawHours]);

  const scopeLabel = report.view.filters.scope === 'all' ? '2020–2026' : String(report.view.filters.scope);
  const totals = manifest.totals as Record<string, number>;

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-14">
      {/* Quick Section Nav */}
      <nav aria-label="Разделы Deep Explorer" className="flex flex-wrap gap-1.5">
        {SECTIONS.map(([id, label]) => (
          <a
            key={id}
            href={`#${id}`}
            className="rounded-lg border border-zinc-800/80 bg-[#121217] px-2.5 py-1 text-[11px] font-medium text-zinc-400 transition hover:border-zinc-700 hover:text-white"
          >
            {label}
          </a>
        ))}
      </nav>

      {/* Graceful degradation warning if API enrichment missing or < 80% */}
      {(!manifest.hasApiEnrichment || volume.apiCoveragePct < 0.8) && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
          <div>
            {!manifest.hasApiEnrichment ? (
              <span>
                <strong>Режим без обогащения API:</strong> ключ <code>YOUTUBE_DATA_API_V3</code> не применён, поэтому блоки длительности и жанров показывают доступную часть данных.
              </span>
            ) : (
              <span>
                <strong>Частичное покрытие метаданных ({formatPct(volume.apiCoveragePct)}):</strong> оставшиеся видео — удалённые/скрытые (см. раздел 10), Smart Watch Hours посчитаны по доступной части.
              </span>
            )}
          </div>
        </div>
      )}

      {/* 1. Hero & Top-5 Insights */}
      <section id="section-hero" className="space-y-6 scroll-mt-32">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="font-mono text-xs uppercase tracking-widest text-[#FF2E4C]">
              DEEP ANALYTICS STUDIO · {scopeLabel}
            </div>
            <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-white sm:text-5xl">
              Твоя анатомия YouTube
            </h1>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-[#121217] px-4 py-2 text-xs text-zinc-300">
            Архетип: <strong className="text-white">{persona.archetype.title}</strong> · {persona.archetype.tagline}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard
            label="Просмотры видео"
            value={formatInt(volume.views)}
            delta={volume.deltaVsPrevDailyPct}
            sublabel={`${formatDecimal(volume.viewsPerPeriodDay, 1)} / день · уник. видео ${formatInt(volume.uniqueVideos)}`}
            accent="ruby"
            formula="count(watch_events WHERE kind='video')"
            note="Исключены рекламные импрессии (details='Из рекламы Google'), посты сообщества, опросы и клики."
            coveragePct={volume.apiCoveragePct}
          />
          <MetricCard
            label={useRawHours ? 'Raw Duration Hours' : 'Smart Watch Hours'}
            value={manifest.hasApiEnrichment ? formatHours(useRawHours ? volume.rawHours : volume.smartHours) : 'Нужен API'}
            sublabel={
              useRawHours
                ? `Smart оценка: ${formatHours(volume.smartHours)} · ~${formatPct(volume.avgCompletionRatio)} досмотра`
                : `Raw Duration: ${formatHours(volume.rawHours)} · ~${formatPct(volume.avgCompletionRatio)} досмотра`
            }
            accent="amber"
            formula={useRawHours ? 'Σ durationSec / 3600' : 'Σ estWatchSec / 3600 (сессии 45м, 0с превью, <10с скип = 0, кап 1ч)'}
            note="Модельная оценка реального внимания, откалиброванная на превью, скипах и ночных стримах."
            coveragePct={volume.apiCoveragePct}
          />
          <MetricCard
            label="Уникальные каналы"
            value={formatInt(volume.uniqueChannels)}
            sublabel={`HHI = ${formatInt(channels.hhi)} · Подписки: ${channels.subscriptionsAudit.activeSubsCount}`}
            accent="cyan"
            formula="count(distinct channelId) по канонизированным UC-ID"
            note="Склеивает переименованные каналы и имена с лишними пробелами по UC-ID."
            coveragePct={volume.apiCoveragePct}
          />
          <MetricCard
            label="Серия / Активные дни"
            value={`${volume.longestStreakDays} дн.`}
            sublabel={`${formatInt(volume.activeDays)} из ${formatInt(volume.daysInPeriod)} дн. · макс. пауза ${volume.maxPauseDays} дн.`}
            accent="violet"
            icon={<Flame className="h-4 w-4 text-amber-400" />}
            formula="max подряд идущих локальных дней с ≥1 просмотром"
            coveragePct={volume.apiCoveragePct}
          />
        </div>

        {/* Top-5 Insights */}
        <div className="grid gap-3 md:grid-cols-5">
          {insights.slice(0, 5).map((ins) => (
            <a
              key={ins.id}
              href={`#${ins.sectionId}`}
              className="rounded-2xl border border-zinc-800/80 bg-[#121217] p-4 transition hover:border-[#FF2E4C]/40"
            >
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#FF2E4C]">
                Сила {Math.round(ins.strength)}
              </div>
              <div className="mt-1 font-display text-sm font-bold text-white">{ins.title}</div>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{ins.summary}</p>
            </a>
          ))}
        </div>

        {/* Persona 6-axis + optional AI */}
        <div className="grid gap-6 rounded-3xl border border-zinc-800/80 bg-[#121217] p-6 lg:grid-cols-2 items-center">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-violet-500/15 px-3 py-1 text-xs font-medium text-violet-300">
              <Sparkles className="h-3.5 w-3.5" /> 6-осевой профиль: {persona.archetype.title}
            </div>
            <p className="text-sm text-zinc-300">{persona.archetype.description}</p>
            <div className="space-y-2 pt-2">
              {persona.axes.map((ax) => (
                <div key={ax.id} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-zinc-200">{ax.label}</span>
                    <span className="font-mono text-cyan-300">{ax.score}/100 · {ax.evidence}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                    <div className="h-full bg-[#FF2E4C]" style={{ width: `${ax.score}%` }} />
                  </div>
                </div>
              ))}
            </div>
            {aiInsights && (
              <div className="mt-3 rounded-xl border border-violet-500/30 bg-violet-500/10 p-3.5 text-xs text-violet-100">
                <div className="font-semibold">AI-инсайт ({aiInsights.model}): {aiInsights.headline}</div>
                <p className="mt-1 text-violet-200/85">{aiInsights.summary}</p>
              </div>
            )}
          </div>
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={persona.axes} outerRadius="64%" margin={{ top: 18, right: 56, bottom: 18, left: 56 }}>
                <PolarGrid stroke="#27272A" />
                <PolarAngleAxis dataKey="label" tick={{ fill: '#A1A1AA', fontSize: 10 }} />
                <Radar dataKey="score" stroke="#FF2E4C" fill="#FF2E4C" fillOpacity={0.35} />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* 2. Calendar + TZ Strip */}
      <section id="section-calendar" className="space-y-4 scroll-mt-32">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">2. Карта года и Лента часовых поясов</h2>
            <p className="text-xs text-zinc-400">Нажмите на любой день, чтобы открыть поминутный таймлайн просмотров и поисков.</p>
          </div>
          {report.view.filters.scope === 'all' && (
            <div className="flex gap-1 rounded-xl border border-zinc-800 bg-[#121217] p-1">
              {manifest.years.map((ym) => (
                <button
                  key={ym.year}
                  type="button"
                  onClick={() => setCalYear(ym.year)}
                  className={`rounded-lg px-2.5 py-1 font-mono text-xs ${
                    effectiveCalYear === ym.year ? 'bg-[#FF2E4C] text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {ym.year}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="rounded-3xl border border-zinc-800/80 bg-[#121217] p-5">
          <CalendarHeatmapWithTz
            year={effectiveCalYear}
            dailyMap={timing.dailyMap}
            tzTimeline={manifest.tzTimeline}
            onSelectDay={onSelectDay}
          />
        </div>
      </section>

      {/* 3. Top Channels & Careers */}
      <section id="section-channels" className="space-y-5 scroll-mt-32">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">3. Топ-каналы и Карьера (2020–2026)</h2>
            <p className="text-xs text-zinc-400">
              HHI концентрации: <strong className="text-white">{formatInt(channels.hhi)}</strong> · Новизна: <strong className="text-cyan-300">{formatPct(channels.noveltyRate)}</strong> · Клик в канал открывает Drawer.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value)}
              placeholder="Фильтр каналов..."
              className="rounded-xl border border-zinc-800 bg-[#121217] px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:border-[#FF2E4C] focus:outline-none"
            />
            <div className="inline-flex rounded-xl border border-zinc-800 bg-[#121217] p-1 text-xs">
              <button
                type="button"
                onClick={() => setChannelSort('smartHours')}
                className={`rounded-lg px-2.5 py-1 ${channelSort === 'smartHours' ? 'bg-[#FF2E4C] text-white' : 'text-zinc-400'}`}
              >
                Smart ч
              </button>
              <button
                type="button"
                onClick={() => setChannelSort('views')}
                className={`rounded-lg px-2.5 py-1 ${channelSort === 'views' ? 'bg-[#FF2E4C] text-white' : 'text-zinc-400'}`}
              >
                Клики
              </button>
            </div>
          </div>
        </div>

        {/* Interactive Treemap of Top-15 Channels */}
        <ChannelTreemap
          channels={sortedChannels}
          useRawHours={useRawHours}
          sortBy={channelSort}
          onSelectChannel={onSelectChannel}
        />

        {/* Sortable Table of Top Channels */}
        <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-[#121217] p-4">
          <div className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Топ-30 каналов ({sortedChannels.length} в срезе)
          </div>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-800 font-mono text-zinc-500">
                <th className="py-2 pr-3">#</th>
                <th className="py-2 pr-4">Канал</th>
                <th className="py-2 px-2 text-right">Просмотры</th>
                <th className="py-2 px-2 text-right">{useRawHours ? 'Raw ч' : 'Smart ч'}</th>
                <th className="py-2 px-2 text-right">Уник. видео</th>
                <th className="py-2 px-2 text-right">Доля</th>
                <th className="py-2 pl-2 text-right">Подписка</th>
              </tr>
            </thead>
            <tbody>
              {sortedChannels.slice(0, 30).map((ch, idx) => (
                <tr
                  key={ch.channelId}
                  onClick={() => onSelectChannel(ch.channelId)}
                  className="cursor-pointer border-b border-zinc-900 hover:bg-zinc-900/60"
                >
                  <td className="py-2 pr-3 font-mono text-zinc-500">{idx + 1}</td>
                  <td className="py-2 pr-4">
                    <div className="flex items-center gap-2">
                      {ch.avatarUrl && (
                        <img src={ch.avatarUrl} alt={ch.title} referrerPolicy="no-referrer" className="h-6 w-6 rounded-full object-cover" />
                      )}
                      <span className="font-medium text-zinc-100">{ch.title}</span>
                    </div>
                  </td>
                  <td className="py-2 px-2 text-right font-mono text-zinc-200 tabular-nums">{formatInt(ch.views)}</td>
                  <td className="py-2 px-2 text-right font-mono text-amber-400 tabular-nums">
                    {formatHours(useRawHours ? ch.rawHours : ch.smartHours)}
                  </td>
                  <td className="py-2 px-2 text-right font-mono text-zinc-400 tabular-nums">{formatInt(ch.uniqueVideos)}</td>
                  <td className="py-2 px-2 text-right font-mono text-cyan-300 tabular-nums">{formatPct(ch.sharePct)}</td>
                  <td className="py-2 pl-2 text-right">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] ${ch.isSubscribed ? 'bg-emerald-500/15 text-emerald-300' : 'bg-zinc-800 text-zinc-400'}`}>
                      {ch.isSubscribed ? 'Да' : 'Нет'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Career matrix 2020-2026 */}
        <div className="overflow-x-auto rounded-2xl border border-zinc-800 bg-[#121217] p-4">
          <div className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Карьера топ-каналов по годам (просмотры)
          </div>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-800 font-mono text-zinc-500">
                <th className="py-2 pr-4">Канал</th>
                {[2020, 2021, 2022, 2023, 2024, 2025, 2026].map((y) => (
                  <th key={y} className="py-2 px-2 text-right">{y}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {channels.careerMatrix.slice(0, 10).map((ch) => (
                <tr
                  key={ch.channelId}
                  onClick={() => onSelectChannel(ch.channelId)}
                  className="cursor-pointer border-b border-zinc-900 hover:bg-zinc-900/60"
                >
                  <td className="py-2 pr-4 font-medium text-zinc-200">{ch.title}</td>
                  {[2020, 2021, 2022, 2023, 2024, 2025, 2026].map((y) => {
                    const v = ch.yearlyViews[y] ?? 0;
                    return (
                      <td
                        key={y}
                        className={`py-2 px-2 text-right font-mono tabular-nums ${
                          v > 0 ? 'text-zinc-100' : 'text-zinc-700'
                        }`}
                      >
                        {v > 0 ? v : '·'}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 4. Rhythm & Binge Sessions */}
      <section id="section-rhythm" className="space-y-5 scroll-mt-32">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">4. Ритм 7×24 и Биндж-марафоны</h2>
            <p className="text-xs text-zinc-400">
              Всего сессий (порог {Math.round(sessionGapSec / 60)} мин): <strong className="text-white">{formatInt(timing.sessions.length)}</strong> · Прайм-час: <strong className="text-cyan-300">{timing.primeHour}:00</strong> · Скипов &lt;10с: <strong className="text-[#FF2E4C]">{formatInt(volume.quickSkipsCount)}</strong> ({formatPct(volume.quickSkipPct)}).
            </p>
          </div>
          <div className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-[#121217] p-1 text-xs">
            <span className="px-2 text-zinc-500">Порог сессии:</span>
            {[1800, 2700].map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => onSessionGapChange(sec)}
                className={`rounded-lg px-2.5 py-1 font-mono ${sessionGapSec === sec ? 'bg-[#FF2E4C] text-white' : 'text-zinc-400 hover:text-white'}`}
              >
                {sec / 60} мин
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 rounded-3xl border border-zinc-800 bg-[#121217] p-5 space-y-4">
            <WeeklyHourHeatmap heatmap={timing.heatmap} />
            <div className="border-t border-zinc-800 pt-3">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Распределение глубины сессий (кол-во видео подряд)
              </div>
              <div className="grid grid-cols-4 gap-2 text-xs">
                {[
                  { label: '1 видео', count: timing.sessions.filter((s) => s.count === 1).length },
                  { label: '2–3 видео', count: timing.sessions.filter((s) => s.count >= 2 && s.count <= 3).length },
                  { label: '4–9 видео', count: timing.sessions.filter((s) => s.count >= 4 && s.count <= 9).length },
                  { label: '10+ биндж', count: timing.sessions.filter((s) => s.count >= 10).length },
                ].map((b) => (
                  <div key={b.label} className="rounded-xl bg-[#0D0D11] p-2.5 text-center">
                    <div className="text-[11px] text-zinc-500">{b.label}</div>
                    <div className="mt-0.5 font-mono font-bold text-white tabular-nums">{formatInt(b.count)}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="rounded-3xl border border-zinc-800 bg-[#121217] p-5 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Топ-10 марафонов (биндж-сессий)
            </div>
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {timing.topMarathons.slice(0, 10).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectDay(m.dayStr)}
                  className="w-full rounded-xl border border-zinc-800/80 bg-[#0D0D11] p-2.5 text-left text-xs hover:border-amber-400/40"
                >
                  <div className="flex justify-between font-mono">
                    <span className="text-zinc-300">{formatDateRu(m.dayStr)}</span>
                    <span className="text-amber-400">{formatDuration(m.smartSec)}</span>
                  </div>
                  <div className="mt-1 text-zinc-400 truncate">
                    {m.count} видео · лидер: {m.topChannel ?? 'разные'}
                  </div>
                </button>
              ))}
            </div>
            {timing.maxSameChannelStreak && (
              <div className="rounded-xl bg-zinc-900/80 p-3 text-xs text-zinc-300">
                Макс. подряд одного канала: <strong>{timing.maxSameChannelStreak.count}×</strong> ({timing.maxSameChannelStreak.channelTitle})
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 5. Timezone Geography */}
      <section id="section-geography" className="space-y-4 scroll-mt-32">
        <div className="flex items-center gap-2">
          <Globe className="h-5 w-5 text-cyan-400" />
          <h2 className="font-display text-2xl font-bold text-white">5. География часовых поясов</h2>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {timing.geography.byOffset.map((o) => (
            <div key={o.offsetMin} className="rounded-2xl border border-zinc-800 bg-[#121217] p-4">
              <div className="font-mono text-xs text-cyan-400">{o.label}</div>
              <div className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
                {formatInt(o.views)} просм.
              </div>
              <div className="mt-1 text-xs text-zinc-400">
                {formatHours(o.smartHours)} Smart · ночная доля {formatPct(o.nightShare)}
              </div>
            </div>
          ))}
        </div>
        <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-4">
          <div className="mb-2 text-xs font-semibold text-zinc-400">
            Отрезки таймлайна ({timing.geography.trips.length} интервалов, {timing.geography.tzSwitches} смен пояса в событиях)
          </div>
          <div className="flex flex-wrap gap-1.5">
            {timing.geography.trips.map((t, i) => (
              <span
                key={i}
                className={`rounded-lg px-2.5 py-1 font-mono text-[11px] ${
                  t.status === 'measured'
                    ? 'border border-cyan-500/30 bg-cyan-500/10 text-cyan-200'
                    : 'border border-dashed border-zinc-700 bg-zinc-900 text-zinc-400'
                }`}
              >
                {t.fromDay} → {t.toDay}: {t.label}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* 6. Content, Topics, Duration, Archaeology & Languages */}
      <section id="section-content" className="space-y-5 scroll-mt-32">
        <h2 className="font-display text-2xl font-bold text-white">6. Жанры, Длительность, Свежесть и Языки</h2>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-5 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Семантические кластеры (Wikipedia + теги)
            </div>
            <div className="space-y-2.5">
              {content.topics.slice(0, 10).map((t) => (
                <div key={t.id} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-zinc-200">{t.labelRu}</span>
                    <span className="font-mono text-zinc-400 tabular-nums">
                      {formatHours(t.smartHours)} · {formatInt(t.views)} ({formatPct(t.sharePct)})
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-zinc-900 overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${Math.max(2, t.sharePct * 100)}%`, backgroundColor: t.color }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-5">
              <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-3">
                Длительность видео
              </div>
              {!manifest.hasApiEnrichment ? (
                <div className="text-xs text-amber-300">Нужен ключ YOUTUBE_DATA_API_V3 для расчёта длительности.</div>
              ) : (
                <div className="space-y-2">
                  {content.durationBuckets.map((b) => (
                    <div key={b.label} className="flex items-center justify-between text-xs">
                      <span className="text-zinc-300 w-24">{b.label}</span>
                      <div className="flex-1 mx-3 h-2 rounded-full bg-zinc-900 overflow-hidden">
                        <div className="h-full bg-amber-400" style={{ width: `${b.sharePct * 100}%` }} />
                      </div>
                      <span className="font-mono text-zinc-400 tabular-nums w-24 text-right">
                        {formatInt(b.views)} ({formatPct(b.sharePct)})
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-4">
                <div className="text-xs text-zinc-400">Индекс археологии</div>
                {!manifest.hasApiEnrichment ? (
                  <div className="mt-2 text-xs text-amber-300">Нужен API-ключ</div>
                ) : (
                  <>
                    <div className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
                      {content.archaeology.medianLagDays !== null ? `${formatInt(content.archaeology.medianLagDays)} дн.` : '—'}
                    </div>
                    <div className="mt-1 text-[11px] text-zinc-400">
                      Старше года: {formatPct(content.archaeology.olderThan1YearPct)} · Свежие ≤30д: {formatPct(content.archaeology.fresh30DaysPct)}
                    </div>
                  </>
                )}
              </div>
              <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-4">
                <div className="text-xs text-zinc-400">Размер каналов и Ниша</div>
                <div className="mt-2 space-y-1 text-xs">
                  {content.channelSizeBuckets.map((b) => (
                    <div key={b.label} className="flex justify-between">
                      <span className="text-zinc-300">{b.label}</span>
                      <span className="font-mono text-cyan-300">{formatPct(b.sharePct)}</span>
                    </div>
                  ))}
                  {content.mainstream.medianVideoViews !== null && (
                    <div className="pt-1 text-[10px] text-zinc-500 font-mono">
                      Медиана просмотров видео: {formatInt(content.mainstream.medianVideoViews)}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 7. Subscriptions: Discoveries & Betrayals */}
      <section id="section-subscriptions" className="space-y-5 scroll-mt-32">
        <h2 className="font-display text-2xl font-bold text-white">7. Подписки: Призраки, Тайная любовь и Гемы</h2>
        <div className="grid gap-4 sm:grid-cols-4">
          <MetricCard
            label="Всего подписок"
            value={formatInt(channels.subscriptionsAudit.totalSubscriptions)}
            sublabel={`Живых в периоде: ${formatInt(channels.subscriptionsAudit.activeSubsCount)}`}
            formula="count(distinct channelId) из подписки.csv"
          />
          <MetricCard
            label="Призраки с мая 2020"
            value={formatInt(totals.subs_ghosts_all_time ?? channels.subscriptionsAudit.ghostsCount)}
            sublabel="0 видеопросмотров в доступном окне"
            formula="subscriptions - watched_video_channels"
          />
          <MetricCard
            label="Однодневки (1–2 видео)"
            value={formatInt(channels.oneHitWondersCount)}
            sublabel="Каналы на 1–2 клика"
            formula="count(channels WHERE views <= 2)"
          />
          <MetricCard
            label="Тайная любовь (без подписки)"
            value={formatInt(channels.subscriptionsAudit.unsubscribedChannelsCount)}
            sublabel={formatPct(channels.subscriptionsAudit.unsubscribedChannelPct)}
            formula="просмотренные каналы без записи в подписки.csv"
          />
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-4 space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Тайная любовь (Топ без подписки)
            </div>
            {channels.secretCrushes.slice(0, 8).map((c) => (
              <button
                key={c.channelId}
                type="button"
                onClick={() => onSelectChannel(c.channelId)}
                className="flex w-full justify-between text-xs py-1 hover:text-white text-zinc-300"
              >
                <span className="truncate">{c.title}</span>
                <span className="font-mono text-[#FF2E4C]">{formatInt(c.views)} просм.</span>
              </button>
            ))}
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-4 space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Андеграунд-гемы (1k–100k подп.)
            </div>
            {channels.undergroundGems.slice(0, 8).map((c) => (
              <button
                key={c.channelId}
                type="button"
                onClick={() => onSelectChannel(c.channelId)}
                className="flex w-full justify-between text-xs py-1 hover:text-white text-zinc-300"
              >
                <span className="truncate">{c.title}</span>
                <span className="font-mono text-emerald-400">{formatHours(c.smartHours)}</span>
              </button>
            ))}
            {channels.undergroundGems.length === 0 && (
              <div className="text-xs text-zinc-500">Требует данных `channels.list`.</div>
            )}
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-4 space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Разбитые сердца и Застенчивый фанат
            </div>
            {channels.brokenHearts.slice(0, 5).map((b) => (
              <div key={b.channelId} className="flex justify-between text-xs text-zinc-300">
                <span className="truncate">💔 {b.title}</span>
                <span className="font-mono text-zinc-500">{b.prevViews} в {b.prevYear} → 0</span>
              </div>
            ))}
            {channels.shyFans.slice(0, 4).map((sf) => (
              <div key={sf.channelId} className="flex justify-between text-xs text-amber-200">
                <span className="truncate">🔎 {sf.title}</span>
                <span className="font-mono text-amber-400">{sf.searchHits} поисков</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 8. Search & Rabbit Holes */}
      <section id="section-search" className="space-y-5 scroll-mt-32">
        <h2 className="font-display text-2xl font-bold text-white">8. Поиск и Кроличьи норы</h2>
        <SearchExplorerSection searches={report.view.searches} stats={search} onSelectDay={onSelectDay} />
      </section>

      {/* 9. Ads & Community Posts */}
      <section id="section-ads" className="space-y-5 scroll-mt-32">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">9. Реклама и Посты сообщества</h2>
          <p className="text-xs text-zinc-400">
            Динамика рекламных импрессий и кликов по годам. Посты сообщества логируются в Takeout только с 2024 года.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 rounded-2xl border border-zinc-800 bg-[#121217] p-5">
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-3">
              Рекламные импрессии по годам ({formatInt(ads.totalAds)} в срезе · {formatInt(ads.totalClicks)} кликов · CTR {formatPct(ads.ctr, 2)})
            </div>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={ads.adsByYear}>
                  <XAxis dataKey="year" stroke="#71717A" fontSize={12} />
                  <YAxis stroke="#71717A" fontSize={11} />
                  <Tooltip contentStyle={{ backgroundColor: '#18181F', borderColor: '#27272A', borderRadius: 12 }} />
                  <Bar dataKey="ads" name="Импрессии рекламы" fill="#F59E0B" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="space-y-4">
            <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-4 space-y-1.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Топ доменов кликов ({ads.totalClicks})
              </div>
              {ads.topDomains.slice(0, 6).map((d) => (
                <div key={d.domain} className="flex justify-between text-xs text-zinc-300">
                  <span className="truncate">{d.domain}</span>
                  <span className="font-mono text-amber-400">{d.clicks}</span>
                </div>
              ))}
              {ads.marketPackages.slice(0, 4).map((m) => (
                <div key={m.packageName} className="flex justify-between text-[11px] text-cyan-300">
                  <span className="truncate">📦 {m.packageName}</span>
                  <span className="font-mono">{m.clicks}</span>
                </div>
              ))}
            </div>

            <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-4 space-y-1.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Топ постов сообщества ({formatInt(ads.totalPosts)}, с 2024 г.)
              </div>
              {ads.topPostChannels.slice(0, 6).map((p, i) => (
                <div key={i} className="flex justify-between text-xs text-zinc-300">
                  <span className="truncate">{p.channelTitle}</span>
                  <span className="font-mono text-violet-400">{p.posts}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 10. Deleted Videos */}
      <section id="section-deleted" className="space-y-4 scroll-mt-32">
        <div className="flex items-center gap-2">
          <Trash2 className="h-5 w-5 text-zinc-400" />
          <h2 className="font-display text-2xl font-bold text-white">10. То, чего больше нет</h2>
        </div>
        <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-5">
          <div className="text-xs text-zinc-400 mb-4">
            В срезе найдено <strong className="text-white">{formatInt(content.deletedTotal)}</strong> удалённых, приватных или заблокированных видео ({formatPct(volume.unavailablePct)}).
          </div>
          <div className="grid gap-2 sm:grid-cols-7">
            {content.deletedByYear.map((d) => (
              <div key={d.year} className="rounded-xl border border-zinc-800 bg-[#0D0D11] p-3 text-center">
                <div className="font-mono text-xs text-zinc-400">{d.year}</div>
                <div className="mt-1 font-display text-lg font-bold text-white tabular-nums">{formatInt(d.deleted)}</div>
                <div className="font-mono text-[11px] text-[#FF2E4C]">{formatPct(d.pct)}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 11. 7 Years Evolution */}
      <section id="section-evolution" className="space-y-4 scroll-mt-32">
        <h2 className="font-display text-2xl font-bold text-white">11. Семь лет эволюции (2020–2026)</h2>
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-5">
            <div className="text-xs text-zinc-400 mb-3">Просмотры и Smart Watch Hours по годам</div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={evolutionByYear.map((e) => ({ ...e, hoursRound: Math.round(e.smartHours) }))}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272A" />
                  <XAxis dataKey="year" stroke="#71717A" fontSize={12} />
                  <YAxis yAxisId="left" stroke="#71717A" fontSize={11} />
                  <YAxis yAxisId="right" orientation="right" stroke="#F59E0B" fontSize={11} />
                  <Tooltip contentStyle={{ backgroundColor: '#18181F', borderColor: '#27272A', borderRadius: 12 }} />
                  <Bar yAxisId="left" dataKey="views" name="Просмотры" fill="#FF2E4C" radius={[6, 6, 0, 0]} />
                  <Bar yAxisId="right" dataKey="hoursRound" name="Smart ч" fill="#F59E0B" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-5">
            <div className="text-xs text-zinc-400 mb-3">Доля Shorts (%) и средняя длительность видео (мин)</div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={evolutionByYear.map((e) => ({
                    ...e,
                    shortsPct: Math.round(e.shortsShare * 100),
                    avgMin: Number(e.avgDurationMin.toFixed(1)),
                  }))}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272A" />
                  <XAxis dataKey="year" stroke="#71717A" fontSize={12} />
                  <YAxis stroke="#71717A" fontSize={11} />
                  <Tooltip contentStyle={{ backgroundColor: '#18181F', borderColor: '#27272A', borderRadius: 12 }} />
                  <Line type="monotone" dataKey="shortsPct" name="Shorts %" stroke="#FF2E4C" strokeWidth={2.5} />
                  <Line type="monotone" dataKey="avgMin" name="Ср. длит. (мин)" stroke="#06B6D4" strokeWidth={2.5} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Topic shifts & Top-20 Channel Retention */}
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-4 space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Топ-3 темы по годам (сдвиги интересов)
            </div>
            {evolutionByYear.map((e) => (
              <div key={e.year} className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-900 pb-1.5 text-xs">
                <span className="font-mono font-semibold text-zinc-300">{e.year}</span>
                <div className="flex flex-wrap gap-1.5">
                  {e.topTopics.map((t) => (
                    <span
                      key={t.labelRu}
                      className="rounded-md px-2 py-0.5 text-[11px]"
                      style={{ backgroundColor: `${t.color}22`, color: t.color }}
                    >
                      {t.labelRu} {formatPct(t.sharePct, 0)}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-4 space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Удержание топ-20 каналов год к году
            </div>
            <div className="space-y-1.5 text-xs">
              {channelRetention.map((r) => (
                <div key={r.year} className="flex items-center justify-between border-b border-zinc-900 pb-1.5">
                  <span className="font-mono text-zinc-300">Топ-20 {r.year} года</span>
                  <span className="font-mono text-zinc-400 tabular-nums">
                    В {r.year + 1}: <strong className="text-cyan-300">{r.keptNextYear}/{r.topCount}</strong> ({formatPct(r.keptNextPct, 0)}) · В 2026: <strong className="text-amber-400">{r.keptIn2026}/{r.topCount}</strong> ({formatPct(r.keptIn2026Pct, 0)})
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 12. Raw Events & Methodology */}
      <section id="section-raw" className="space-y-6 pb-16 scroll-mt-32">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">12. Сырые события и Методика</h2>
            <p className="text-xs text-zinc-400">
              Виртуализованная таблица просмотров с живым поиском и экспортом CSV + формулы расчёта.
            </p>
          </div>
          <button
            type="button"
            onClick={onCopyDossier}
            className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-white"
          >
            <Copy className="h-3.5 w-3.5" /> Скопировать досье для LLM
          </button>
        </div>

        <RawEventsTable events={report.view.events} onSelectChannel={onSelectChannel} onSelectDay={onSelectDay} />

        <div className="grid gap-4 lg:grid-cols-2 rounded-2xl border border-zinc-800 bg-[#121217] p-5 text-xs text-zinc-400">
          <div className="space-y-2">
            <div className="font-semibold text-zinc-200">Модель Smart Watch Time</div>
            <p>
              Takeout не хранит реальное время досмотра. Для каждой пары соседних событий вычисляется разрыв <code>gap</code> внутри 45-минутных сессий: 0с превью и быстрые скипы (&lt;10с на длинных видео) обнуляются, Shorts ограничиваются <code>min(1.15 × D, gap)</code>, а концы сессий капятся <code>0.85 × D</code> (до 30м) и <code>min(0.65 × D, 3600с)</code> для стримов.
            </p>
          </div>
          <div className="space-y-2">
            <div className="font-semibold text-zinc-200">Таксономия, Часовые пояса и Приватность</div>
            <p>
              Классы событий взаимоисключающие: <code>page_click → ad → post → video → survey → unknown</code>. Вся аналитика работает локально в браузере; API-ключ изолирован в Python ETL и никогда не попадает в клиентскую сборку.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
