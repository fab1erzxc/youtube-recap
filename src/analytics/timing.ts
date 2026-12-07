import { Manifest, TzInterval } from '../data/types';
import { median } from '../lib/math';
import { formatOffset } from '../lib/tz';
import { NormalizedEvent, NormalizedView } from './normalize';

export interface DailyBucket {
  day: string;
  views: number;
  smartSec: number;
  rawSec: number;
  offsetMin: number;
  status: 'measured' | 'user_reported' | 'assumed';
  label: string;
}

export interface SessionRecord {
  id: number;
  startSec: number;
  endSec: number;
  dayStr: string;
  count: number;
  smartSec: number;
  topChannel: string | null;
  maxSameChannelStreak: number;
  events: NormalizedEvent[];
}

export interface OffsetGeoStats {
  offsetMin: number;
  label: string;
  views: number;
  smartHours: number;
  nightShare: number;
  measuredViews: number;
}

export interface TimingAndGeographyStats {
  heatmap: number[][]; // 7 x 24
  hourly: Array<{ hour: number; views: number; smartHours: number }>;
  dailyMap: Record<string, DailyBucket>;
  dailyList: DailyBucket[];
  nightShare: number;
  primeHour: number;
  medianFirstHour: number | null;
  medianLastHour: number | null;
  peakDay: { day: string; views: number; smartHours: number } | null;
  sessions: SessionRecord[];
  topMarathons: SessionRecord[];
  maxSameChannelStreak: { count: number; channelTitle: string; day: string } | null;
  geography: {
    tzSwitches: number;
    byOffset: OffsetGeoStats[];
    trips: TzInterval[];
  };
}

export function computeTimingAndGeography(
  view: NormalizedView,
  manifest: Manifest,
  sessionGapSec = manifest.watchModelConfig.sessionGapSec,
): TimingAndGeographyStats {
  const events = view.events;
  const heatmap: number[][] = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  const hourlyViews = Array<number>(24).fill(0);
  const hourlySmartSec = Array<number>(24).fill(0);
  const dailyMap: Record<string, DailyBucket> = {};
  const dayFirstLast = new Map<string, { firstHour: number; lastHour: number }>();

  let nightViews = 0;

  // Geography tracking
  const offsetBuckets = new Map<
    number,
    { offsetMin: number; label: string; views: number; smartSec: number; nightViews: number; measuredViews: number }
  >();
  let tzSwitches = 0;
  let prevOffset: number | null = null;

  for (const ev of events) {
    const { weekday, hour, minute, dayStr, offsetMin, status, label } = ev.local;
    heatmap[weekday][hour] += 1;
    hourlyViews[hour] += 1;
    hourlySmartSec[hour] += ev.estWatchSec;
    if (hour < 5) nightViews += 1;

    const existing = dailyMap[dayStr];
    if (existing) {
      existing.views += 1;
      existing.smartSec += ev.estWatchSec;
      existing.rawSec += ev.isLiveOrVod ? 0 : (ev.durationSec ?? 0);
    } else {
      dailyMap[dayStr] = {
        day: dayStr,
        views: 1,
        smartSec: ev.estWatchSec,
        rawSec: ev.isLiveOrVod ? 0 : (ev.durationSec ?? 0),
        offsetMin,
        status,
        label,
      };
    }

    const hourFrac = hour + minute / 60;
    const fl = dayFirstLast.get(dayStr);
    if (!fl) {
      dayFirstLast.set(dayStr, { firstHour: hourFrac, lastHour: hourFrac });
    } else {
      if (hourFrac < fl.firstHour) fl.firstHour = hourFrac;
      if (hourFrac > fl.lastHour) fl.lastHour = hourFrac;
    }

    if (prevOffset !== null && prevOffset !== offsetMin) {
      tzSwitches += 1;
    }
    prevOffset = offsetMin;

    let ob = offsetBuckets.get(offsetMin);
    if (!ob) {
      ob = {
        offsetMin,
        label: `UTC${formatOffset(offsetMin)}`,
        views: 0,
        smartSec: 0,
        nightViews: 0,
        measuredViews: 0,
      };
      offsetBuckets.set(offsetMin, ob);
    }
    ob.views += 1;
    ob.smartSec += ev.estWatchSec;
    if (hour < 5) ob.nightViews += 1;
    if (status === 'measured') ob.measuredViews += 1;
  }

  let primeHour = 0;
  for (let h = 1; h < 24; h++) {
    if (hourlyViews[h] > hourlyViews[primeHour]) primeHour = h;
  }

  const dailyList = Object.values(dailyMap).sort((a, b) => a.day.localeCompare(b.day));
  let peakDay: { day: string; views: number; smartHours: number } | null = null;
  for (const d of dailyList) {
    if (!peakDay || d.views > peakDay.views) {
      peakDay = { day: d.day, views: d.views, smartHours: d.smartSec / 3600 };
    }
  }

  // Sessionization across sorted events
  const sessions: SessionRecord[] = [];
  let maxSameChannelStreak: { count: number; channelTitle: string; day: string } | null = null;

  if (events.length > 0) {
    let curGroup: NormalizedEvent[] = [events[0]];
    const flushSession = (group: NormalizedEvent[], id: number) => {
      const chCounts = new Map<string, number>();
      let smartSec = 0;
      let bestStreak = 0;
      let runChannel: string | null = null;
      let runLen = 0;
      let bestStreakTitle = '';

      for (const e of group) {
        smartSec += e.estWatchSec;
        const chName = e.channelTitle;
        if (chName) {
          chCounts.set(chName, (chCounts.get(chName) ?? 0) + 1);
          if (e.channelId && e.channelId === runChannel) {
            runLen += 1;
          } else {
            runChannel = e.channelId;
            runLen = e.channelId ? 1 : 0;
          }
          if (runLen > bestStreak) {
            bestStreak = runLen;
            bestStreakTitle = chName;
          }
        } else {
          runChannel = null;
          runLen = 0;
        }
      }

      if (bestStreak > 0 && (!maxSameChannelStreak || bestStreak > maxSameChannelStreak.count)) {
        maxSameChannelStreak = {
          count: bestStreak,
          channelTitle: bestStreakTitle,
          day: group[0].local.dayStr,
        };
      }

      let topChannel: string | null = null;
      let topCnt = 0;
      for (const [name, cnt] of chCounts.entries()) {
        if (cnt > topCnt) {
          topCnt = cnt;
          topChannel = name;
        }
      }

      const last = group[group.length - 1];
      sessions.push({
        id,
        startSec: group[0].tsUtcSec,
        endSec: last.tsUtcSec + last.estWatchSec,
        dayStr: group[0].local.dayStr,
        count: group.length,
        smartSec,
        topChannel,
        maxSameChannelStreak: bestStreak,
        events: group,
      });
    };

    for (let i = 1; i < events.length; i++) {
      if (events[i].tsUtcSec - events[i - 1].tsUtcSec > sessionGapSec) {
        flushSession(curGroup, sessions.length + 1);
        curGroup = [events[i]];
      } else {
        curGroup.push(events[i]);
      }
    }
    flushSession(curGroup, sessions.length + 1);
  }

  const topMarathons = [...sessions]
    .sort((a, b) => b.smartSec - a.smartSec || b.count - a.count)
    .slice(0, 10);

  const firstHours = Array.from(dayFirstLast.values()).map((v) => v.firstHour);
  const lastHours = Array.from(dayFirstLast.values()).map((v) => v.lastHour);

  const minDay = dailyList.length > 0 ? dailyList[0].day : '2020-01-01';
  const maxDay = dailyList.length > 0 ? dailyList[dailyList.length - 1].day : '2026-12-31';
  const trips = manifest.tzTimeline.filter((iv) => iv.toDay >= minDay && iv.fromDay <= maxDay);

  return {
    heatmap,
    hourly: hourlyViews.map((views, hour) => ({ hour, views, smartHours: hourlySmartSec[hour] / 3600 })),
    dailyMap,
    dailyList,
    nightShare: events.length > 0 ? nightViews / events.length : 0,
    primeHour,
    medianFirstHour: median(firstHours),
    medianLastHour: median(lastHours),
    peakDay,
    sessions,
    topMarathons,
    maxSameChannelStreak,
    geography: {
      tzSwitches,
      byOffset: Array.from(offsetBuckets.values())
        .sort((a, b) => b.views - a.views)
        .map((o) => ({
          offsetMin: o.offsetMin,
          label: o.label,
          views: o.views,
          smartHours: o.smartSec / 3600,
          nightShare: o.views > 0 ? o.nightViews / o.views : 0,
          measuredViews: o.measuredViews,
        })),
      trips,
    },
  };
}
