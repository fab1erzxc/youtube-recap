import { FLAG_UNAVAILABLE, Manifest } from '../data/types';
import { median } from '../lib/math';
import { NormalizedView } from './normalize';

export interface TopicStat {
  idx: number;
  id: string;
  labelRu: string;
  color: string;
  views: number;
  smartHours: number;
  sharePct: number;
}

export interface BucketStat {
  label: string;
  views: number;
  smartHours: number;
  sharePct: number;
}

export interface LanguageStat {
  lang: string;
  labelRu: string;
  views: number;
  sharePct: number;
}

export interface ContentStats {
  topics: TopicStat[];
  durationBuckets: BucketStat[];
  languages: LanguageStat[];
  archaeology: {
    medianLagDays: number | null;
    olderThan1YearPct: number;
    olderThan5YearsPct: number;
    fresh30DaysPct: number;
    knownCount: number;
  };
  channelSizeBuckets: BucketStat[];
  mainstream: {
    medianVideoViews: number | null;
    nicheUnder100kPct: number;
  };
  deletedByYear: Array<{ year: number; deleted: number; total: number; pct: number }>;
  deletedTotal: number;
}

const LANG_LABELS: Record<string, string> = {
  ru: 'Русский',
  en: 'Английский',
  other: 'Другие',
  unknown: 'Не определено',
};

export function computeContentStats(view: NormalizedView, manifest: Manifest): ContentStats {
  const { events, allLoadedChunks } = view;
  const totalViews = events.length;

  const topicViews = Array<number>(manifest.topicClusters.length).fill(0);
  const topicSmartSec = Array<number>(manifest.topicClusters.length).fill(0);

  const durDefs = [
    { label: '≤ 1 мин', min: 0, max: 60 },
    { label: '1–5 мин', min: 61, max: 300 },
    { label: '5–20 мин', min: 301, max: 1200 },
    { label: '20–60 мин', min: 1201, max: 3600 },
    { label: '> 1 часа', min: 3601, max: Infinity },
  ];
  const durViews = Array<number>(durDefs.length).fill(0);
  const durSmartSec = Array<number>(durDefs.length).fill(0);
  let knownDurCount = 0;

  const langCounts = new Map<string, number>();
  const lagDaysList: number[] = [];
  let older1y = 0;
  let older5y = 0;
  let fresh30d = 0;

  const sizeDefs = [
    { label: '< 10k', min: 0, max: 9999 },
    { label: '10k–100k', min: 10000, max: 99999 },
    { label: '100k–1M', min: 100000, max: 999999 },
    { label: '≥ 1M', min: 1000000, max: Infinity },
  ];
  const sizeViews = Array<number>(sizeDefs.length).fill(0);
  const sizeSmartSec = Array<number>(sizeDefs.length).fill(0);
  let knownSubCount = 0;

  const videoViewsList: number[] = [];
  let nicheUnder100k = 0;
  let deletedTotal = 0;

  for (const ev of events) {
    if (ev.topicClusterIdx >= 0 && ev.topicClusterIdx < topicViews.length) {
      topicViews[ev.topicClusterIdx] += 1;
      topicSmartSec[ev.topicClusterIdx] += ev.estWatchSec;
    }

    if (ev.durationSec != null) {
      knownDurCount += 1;
      for (let i = 0; i < durDefs.length; i++) {
        if (ev.durationSec >= durDefs[i].min && ev.durationSec <= durDefs[i].max) {
          durViews[i] += 1;
          durSmartSec[i] += ev.estWatchSec;
          break;
        }
      }
    }

    langCounts.set(ev.lang, (langCounts.get(ev.lang) ?? 0) + 1);

    if (ev.publishedEpochDay != null) {
      const lag = Math.max(0, ev.local.epochDay - ev.publishedEpochDay);
      lagDaysList.push(lag);
      if (lag > 365) older1y += 1;
      if (lag > 365 * 5) older5y += 1;
      if (lag <= 30) fresh30d += 1;
    }

    if (ev.channelSubs != null) {
      knownSubCount += 1;
      for (let i = 0; i < sizeDefs.length; i++) {
        if (ev.channelSubs >= sizeDefs[i].min && ev.channelSubs <= sizeDefs[i].max) {
          sizeViews[i] += 1;
          sizeSmartSec[i] += ev.estWatchSec;
          break;
        }
      }
    }

    if (ev.videoViews != null) {
      videoViewsList.push(ev.videoViews);
      if (ev.videoViews < 100000) nicheUnder100k += 1;
    }

    if (ev.unavailable) deletedTotal += 1;
  }

  const topics: TopicStat[] = manifest.topicClusters
    .map((c, idx) => ({
      idx,
      id: c.id,
      labelRu: c.labelRu,
      color: c.color,
      views: topicViews[idx],
      smartHours: topicSmartSec[idx] / 3600,
      sharePct: totalViews > 0 ? topicViews[idx] / totalViews : 0,
    }))
    .filter((t) => t.views > 0)
    .sort((a, b) => b.smartHours - a.smartHours || b.views - a.views);

  const durationBuckets: BucketStat[] = durDefs.map((d, i) => ({
    label: d.label,
    views: durViews[i],
    smartHours: durSmartSec[i] / 3600,
    sharePct: knownDurCount > 0 ? durViews[i] / knownDurCount : 0,
  }));

  const languages: LanguageStat[] = Array.from(langCounts.entries())
    .map(([lang, views]) => ({
      lang,
      labelRu: LANG_LABELS[lang] ?? lang,
      views,
      sharePct: totalViews > 0 ? views / totalViews : 0,
    }))
    .sort((a, b) => b.views - a.views);

  const channelSizeBuckets: BucketStat[] = sizeDefs.map((s, i) => ({
    label: s.label,
    views: sizeViews[i],
    smartHours: sizeSmartSec[i] / 3600,
    sharePct: knownSubCount > 0 ? sizeViews[i] / knownSubCount : 0,
  }));

  const deletedByYear = Array.from(allLoadedChunks.values())
    .sort((a, b) => a.year - b.year)
    .map((chunk) => {
      let deleted = 0;
      for (const e of chunk.events) {
        if ((chunk.videos[e[1]][10] & FLAG_UNAVAILABLE) !== 0) deleted += 1;
      }
      return {
        year: chunk.year,
        deleted,
        total: chunk.events.length,
        pct: chunk.events.length > 0 ? deleted / chunk.events.length : 0,
      };
    });

  return {
    topics,
    durationBuckets,
    languages,
    archaeology: {
      medianLagDays: median(lagDaysList),
      olderThan1YearPct: lagDaysList.length > 0 ? older1y / lagDaysList.length : 0,
      olderThan5YearsPct: lagDaysList.length > 0 ? older5y / lagDaysList.length : 0,
      fresh30DaysPct: lagDaysList.length > 0 ? fresh30d / lagDaysList.length : 0,
      knownCount: lagDaysList.length,
    },
    channelSizeBuckets,
    mainstream: {
      medianVideoViews: median(videoViewsList),
      nicheUnder100kPct: videoViewsList.length > 0 ? nicheUnder100k / videoViewsList.length : 0,
    },
    deletedByYear,
    deletedTotal,
  };
}
