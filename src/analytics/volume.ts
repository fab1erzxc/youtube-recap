import { FLAG_IS_SHORT, Manifest } from '../data/types';
import { NormalizedView, matchesEventFilters } from './normalize';

export interface VolumeStats {
  views: number;
  uniqueVideos: number;
  uniqueChannels: number;
  smartHours: number;
  rawHours: number;
  effectiveHours: number;
  avgCompletionRatio: number;
  quickSkipsCount: number;
  quickSkipPct: number;
  unavailableCount: number;
  unavailablePct: number;
  apiCoveragePct: number;
  activeDays: number;
  daysInPeriod: number;
  isPartialScope: boolean;
  viewsPerPeriodDay: number;
  smartHoursPerActiveDay: number;
  longestStreakDays: number;
  longestStreakStartDay: string | null;
  longestStreakEndDay: string | null;
  maxPauseDays: number;
  deltaVsPrevDailyPct: number | null;
  musicViews: number;
  youtubeViews: number;
  shortsViews: number;
  shortsSmartHours: number;
  longViews: number;
  longSmartHours: number;
}

function computeStreaks(sortedEpochDays: number[], dayStringsByEpoch: Map<number, string>): {
  longestStreakDays: number;
  longestStreakStartDay: string | null;
  longestStreakEndDay: string | null;
  maxPauseDays: number;
} {
  if (sortedEpochDays.length === 0) {
    return { longestStreakDays: 0, longestStreakStartDay: null, longestStreakEndDay: null, maxPauseDays: 0 };
  }
  let bestLen = 1;
  let bestStart = sortedEpochDays[0];
  let bestEnd = sortedEpochDays[0];
  let curLen = 1;
  let curStart = sortedEpochDays[0];
  let maxPauseDays = 0;

  for (let i = 1; i < sortedEpochDays.length; i++) {
    const diff = sortedEpochDays[i] - sortedEpochDays[i - 1];
    if (diff === 1) {
      curLen += 1;
      if (curLen > bestLen) {
        bestLen = curLen;
        bestStart = curStart;
        bestEnd = sortedEpochDays[i];
      }
    } else {
      if (diff - 1 > maxPauseDays) {
        maxPauseDays = diff - 1;
      }
      curLen = 1;
      curStart = sortedEpochDays[i];
    }
  }

  return {
    longestStreakDays: bestLen,
    longestStreakStartDay: dayStringsByEpoch.get(bestStart) ?? null,
    longestStreakEndDay: dayStringsByEpoch.get(bestEnd) ?? null,
    maxPauseDays,
  };
}

export function computeVolumeStats(view: NormalizedView, manifest: Manifest): VolumeStats {
  const { events, selectedYears, filters } = view;
  const uniqueVideoIds = new Set<string>();
  const uniqueChannelIds = new Set<string>();
  const dayStringsByEpoch = new Map<number, string>();

  let smartSec = 0;
  let rawSec = 0;
  let knownSmartSec = 0;
  let knownRawSec = 0;
  let quickSkipsCount = 0;
  let unavailableCount = 0;
  let apiOkCount = 0;
  let musicViews = 0;
  let youtubeViews = 0;
  let shortsViews = 0;
  let shortsSmartSec = 0;
  let longViews = 0;
  let longSmartSec = 0;

  for (const ev of events) {
    uniqueVideoIds.add(ev.videoId);
    if (ev.channelId) uniqueChannelIds.add(ev.channelId);
    dayStringsByEpoch.set(ev.local.epochDay, ev.local.dayStr);

    smartSec += ev.estWatchSec;
    // 24/7 live streams and long-running radios report elapsed time since the stream started
    // (e.g. lofi radio: 121 601 512 s ≈ 3.9 years), so their duration must never be summed into
    // raw duration or into the completion-ratio denominator. Their capped watch time still counts
    // towards smart hours above.
    if (ev.durationSec != null && !ev.isLiveOrVod) {
      rawSec += ev.durationSec;
      knownSmartSec += ev.estWatchSec;
      knownRawSec += ev.durationSec;
    }
    if (ev.confidence === 3) quickSkipsCount += 1;
    if (ev.unavailable) unavailableCount += 1;
    if (ev.apiOk) apiOkCount += 1;
    if (ev.isMusic) musicViews += 1;
    else youtubeViews += 1;

    if (ev.isShort) {
      shortsViews += 1;
      shortsSmartSec += ev.estWatchSec;
    } else {
      longViews += 1;
      longSmartSec += ev.estWatchSec;
    }
  }

  const sortedEpochDays = Array.from(dayStringsByEpoch.keys()).sort((a, b) => a - b);
  const { longestStreakDays, longestStreakStartDay, longestStreakEndDay, maxPauseDays } = computeStreaks(
    sortedEpochDays,
    dayStringsByEpoch,
  );

  const selectedMeta = manifest.years.filter((m) => selectedYears.includes(m.year));
  const daysInPeriod = selectedMeta.reduce((acc, m) => acc + m.daysInPeriod, 0) || Math.max(1, sortedEpochDays.length);
  const isPartialScope = selectedMeta.some((m) => m.partial);

  const views = events.length;
  const smartHours = smartSec / 3600;
  const rawHours = rawSec / 3600;
  const effectiveHours = filters.watchMetricMode === 'raw' ? rawHours : smartHours;
  const activeDays = sortedEpochDays.length;
  const viewsPerPeriodDay = daysInPeriod > 0 ? views / daysInPeriod : 0;

  // Previous-year daily rate comparison when viewing a single year
  let deltaVsPrevDailyPct: number | null = null;
  if (typeof filters.scope === 'number') {
    const prevYear = filters.scope - 1;
    const prevChunk = view.allLoadedChunks.get(prevYear);
    const prevMeta = manifest.years.find((m) => m.year === prevYear);
    if (prevChunk && prevMeta && prevMeta.daysInPeriod > 0) {
      let prevCount = 0;
      for (const e of prevChunk.events) {
        const v = prevChunk.videos[e[1]];
        const isShort = (v[10] & FLAG_IS_SHORT) !== 0;
        const isMusic = e[2] === 1;
        if (!matchesEventFilters(isShort, isMusic, filters)) continue;
        prevCount += 1;
      }
      const prevRate = prevCount / prevMeta.daysInPeriod;
      if (prevRate > 0) {
        deltaVsPrevDailyPct = (viewsPerPeriodDay - prevRate) / prevRate;
      }
    }
  }

  return {
    views,
    uniqueVideos: uniqueVideoIds.size,
    uniqueChannels: uniqueChannelIds.size,
    smartHours,
    rawHours,
    effectiveHours,
    avgCompletionRatio: knownRawSec > 0 ? Math.min(1, knownSmartSec / knownRawSec) : 0,
    quickSkipsCount,
    quickSkipPct: views > 0 ? quickSkipsCount / views : 0,
    unavailableCount,
    unavailablePct: views > 0 ? unavailableCount / views : 0,
    apiCoveragePct: views > 0 ? apiOkCount / views : 0,
    activeDays,
    daysInPeriod,
    isPartialScope,
    viewsPerPeriodDay,
    smartHoursPerActiveDay: activeDays > 0 ? smartHours / activeDays : 0,
    longestStreakDays,
    longestStreakStartDay,
    longestStreakEndDay,
    maxPauseDays,
    deltaVsPrevDailyPct,
    musicViews,
    youtubeViews,
    shortsViews,
    shortsSmartHours: shortsSmartSec / 3600,
    longViews,
    longSmartHours: longSmartSec / 3600,
  };
}
