import { FilterState, FLAG_IS_LIVE_OR_VOD, FLAG_IS_SHORT, Manifest, YearChunk } from '../data/types';
import { AdsAndPostsStats, computeAdsAndPosts } from './ads';
import { ChannelStats, computeChannelStats } from './channels';
import { ContentStats, computeContentStats } from './content';
import { buildNormalizedView, matchesEventFilters, NormalizedView } from './normalize';
import { ArchetypeDef, computePersonaAndInsights, InsightItem, PersonaAxis } from './persona';
import { computeSearchAndRabbitHoles, SearchStats } from './search';
import { computeTimingAndGeography, TimingAndGeographyStats } from './timing';
import { computeVolumeStats, VolumeStats } from './volume';

export interface EvolutionYearRow {
  year: number;
  views: number;
  smartHours: number;
  rawHours: number;
  shortsShare: number;
  avgDurationMin: number;
  adsCount: number;
  searchesCount: number;
  partial: boolean;
  topTopics: Array<{ labelRu: string; sharePct: number; color: string }>;
}

export interface ChannelRetentionRow {
  year: number;
  topCount: number;
  keptNextYear: number;
  keptNextPct: number;
  keptIn2026: number;
  keptIn2026Pct: number;
}

export interface RecapReport {
  view: NormalizedView;
  volume: VolumeStats;
  timing: TimingAndGeographyStats;
  channels: ChannelStats;
  content: ContentStats;
  search: SearchStats;
  ads: AdsAndPostsStats;
  persona: { axes: PersonaAxis[]; archetype: ArchetypeDef };
  insights: InsightItem[];
  evolutionByYear: EvolutionYearRow[];
  channelRetention: ChannelRetentionRow[];
}

export function computeRecapReport(
  manifest: Manifest,
  chunks: Map<number, YearChunk>,
  filters: FilterState,
  sessionGapSec = manifest.watchModelConfig.sessionGapSec,
): RecapReport {
  const view = buildNormalizedView(manifest, chunks, filters);
  const volume = computeVolumeStats(view, manifest);
  const timing = computeTimingAndGeography(view, manifest, sessionGapSec);
  const channels = computeChannelStats(view, manifest);
  const content = computeContentStats(view, manifest);
  const search = computeSearchAndRabbitHoles(view, timing.sessions);
  const ads = computeAdsAndPosts(view, manifest);
  const { persona, insights } = computePersonaAndInsights({
    view,
    manifest,
    volume,
    timing,
    channels,
    content,
    search,
    ads,
  });

  const sortedYears = [...manifest.years].sort((a, b) => a.year - b.year);
  const top20ByYear = new Map<number, Set<string>>();

  const evolutionByYear: EvolutionYearRow[] = sortedYears.map((ym) => {
    const ch = chunks.get(ym.year);
    if (!ch) {
      return {
        year: ym.year,
        views: ym.eventCount,
        smartHours: 0,
        rawHours: 0,
        shortsShare: 0,
        avgDurationMin: 0,
        adsCount: ym.adCount,
        searchesCount: ym.searchCount,
        partial: ym.partial,
        topTopics: [],
      };
    }

    let views = 0;
    let smartSec = 0;
    let rawSec = 0;
    let knownDur = 0;
    let shorts = 0;
    const topicCounts = new Map<number, number>();
    const chCounts = new Map<string, number>();

    for (const e of ch.events) {
      const v = ch.videos[e[1]];
      const isShort = (v[10] & FLAG_IS_SHORT) !== 0;
      const isMusic = e[2] === 1;
      if (!matchesEventFilters(isShort, isMusic, filters)) continue;
      views += 1;
      smartSec += e[4];
      const isLiveOrVod = (v[10] & FLAG_IS_LIVE_OR_VOD) !== 0;
      if (v[3] != null && !isLiveOrVod) {
        rawSec += v[3];
        knownDur += 1;
      }
      if (isShort) shorts += 1;
      topicCounts.set(v[6], (topicCounts.get(v[6]) ?? 0) + 1);
      if (v[2] !== null) {
        const cid = ch.channels[v[2]][0];
        chCounts.set(cid, (chCounts.get(cid) ?? 0) + 1);
      }
    }

    const top20 = new Set(
      Array.from(chCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 20)
        .map(([cid]) => cid),
    );
    top20ByYear.set(ym.year, top20);

    const topTopics = Array.from(topicCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([idx, cnt]) => ({
        labelRu: manifest.topicClusters[idx]?.labelRu ?? 'Другое',
        color: manifest.topicClusters[idx]?.color ?? '#52525B',
        sharePct: views > 0 ? cnt / views : 0,
      }));

    return {
      year: ym.year,
      views,
      smartHours: smartSec / 3600,
      rawHours: rawSec / 3600,
      shortsShare: views > 0 ? shorts / views : 0,
      avgDurationMin: knownDur > 0 ? rawSec / knownDur / 60 : 0,
      adsCount: ch.ads.length,
      searchesCount: ch.searches.length,
      partial: ym.partial,
      topTopics,
    };
  });

  // Top-20 channel year-over-year retention matrix
  const latestYear = sortedYears[sortedYears.length - 1]?.year ?? 2026;
  const allChannelsByYear = new Map<number, Set<string>>();
  for (const ym of sortedYears) {
    const ch = chunks.get(ym.year);
    if (!ch) continue;
    allChannelsByYear.set(ym.year, new Set(ch.channels.map((c) => c[0])));
  }

  const channelRetention: ChannelRetentionRow[] = [];
  for (let i = 0; i < sortedYears.length - 1; i++) {
    const yr = sortedYears[i].year;
    const nextYr = sortedYears[i + 1].year;
    const topSet = top20ByYear.get(yr);
    const nextAll = allChannelsByYear.get(nextYr);
    const latestAll = allChannelsByYear.get(latestYear);
    if (!topSet || topSet.size === 0 || !nextAll) continue;

    let keptNextYear = 0;
    let keptIn2026 = 0;
    for (const cid of topSet) {
      if (nextAll.has(cid)) keptNextYear += 1;
      if (latestAll?.has(cid)) keptIn2026 += 1;
    }
    channelRetention.push({
      year: yr,
      topCount: topSet.size,
      keptNextYear,
      keptNextPct: keptNextYear / topSet.size,
      keptIn2026,
      keptIn2026Pct: keptIn2026 / topSet.size,
    });
  }

  return {
    view,
    volume,
    timing,
    channels,
    content,
    search,
    ads,
    persona,
    insights,
    evolutionByYear,
    channelRetention,
  };
}

export function buildLlmDossierMarkdown(report: RecapReport): string {
  const scopeLabel = report.view.filters.scope === 'all' ? '2020–2026 (всё время)' : String(report.view.filters.scope);
  const topCh = report.channels.channels
    .slice(0, 20)
    .map((c, idx) => `${idx + 1}. ${c.title} — ${c.views} просм., ${c.smartHours.toFixed(1)} ч (${c.isSubscribed ? 'подписка' : 'без подписки'})`)
    .join('\n');
  const topQ = report.search.topQueries
    .slice(0, 20)
    .map((q) => `- "${q.displayQuery}" (${q.count}x)`)
    .join('\n');
  const topTopics = report.content.topics
    .slice(0, 8)
    .map((t) => `- ${t.labelRu}: ${t.smartHours.toFixed(1)} ч (${(t.sharePct * 100).toFixed(1)}%)`)
    .join('\n');

  return [
    `# Персональное досье YouTube Recap (${scopeLabel})`,
    '',
    `## Сводка`,
    `- Просмотры: ${report.volume.views} (уник. видео: ${report.volume.uniqueVideos}, уник. каналов: ${report.volume.uniqueChannels})`,
    `- Smart Watch Hours: ${report.volume.smartHours.toFixed(1)} ч (Raw Duration: ${report.volume.rawHours.toFixed(1)} ч)`,
    `- Самая длинная серия: ${report.volume.longestStreakDays} дней; ночная доля (00–05): ${(report.timing.nightShare * 100).toFixed(1)}%`,
    `- Архетип: ${report.persona.archetype.title} — ${report.persona.archetype.tagline}`,
    '',
    `## Оси персоны (0–100)`,
    ...report.persona.axes.map((a) => `- ${a.label}: ${a.score}/100 (${a.evidence})`),
    '',
    `## Топ-20 каналов`,
    topCh,
    '',
    `## Главные темы`,
    topTopics,
    '',
    `## Топ поисковых запросов`,
    topQ,
    '',
    `Проанализируй этот профиль зрителя: выдели психологические паттерны, скрытые противоречия и дай 3 точных прогноза/рекомендации.`,
  ].join('\n');
}
