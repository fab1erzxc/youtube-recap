import { Manifest } from '../data/types';
import { NormalizedView } from './normalize';

export interface ChannelSummary {
  channelId: string;
  title: string;
  views: number;
  smartHours: number;
  rawHours: number;
  uniqueVideos: number;
  isSubscribed: boolean;
  subscriberCount: number | null;
  country: string | null;
  avatarUrl: string | null;
  firstWatchSec: number;
  lastWatchSec: number;
  sharePct: number;
  yearlyViews: Record<number, number>;
}

export interface ComfortVideo {
  videoId: string;
  title: string;
  channelId: string | null;
  channelTitle: string | null;
  views: number;
  smartHours: number;
  durationSec: number | null;
}

export interface BrokenHeart {
  channelId: string;
  title: string;
  prevYear: number;
  prevViews: number;
  avatarUrl: string | null;
}

export interface ShyFanEntry {
  channelId: string;
  title: string;
  searchHits: number;
  views: number;
  avatarUrl: string | null;
}

export interface ChannelStats {
  channels: ChannelSummary[];
  hhi: number;
  noveltyRate: number;
  brokenHearts: BrokenHeart[];
  oneHitWondersCount: number;
  secretCrushes: ChannelSummary[];
  undergroundGems: ChannelSummary[];
  shyFans: ShyFanEntry[];
  comfortVideos: ComfortVideo[];
  subscriptionsAudit: {
    totalSubscriptions: number;
    activeSubsCount: number;
    ghostsCount: number;
    unsubscribedChannelsCount: number;
    activeSubsShareOfViews: number;
    activeSubsChannelPct: number;
    unsubscribedChannelPct: number;
  };
  careerMatrix: ChannelSummary[];
}

export function computeChannelStats(view: NormalizedView, manifest: Manifest): ChannelStats {
  const { events, searches, filters, allLoadedChunks } = view;

  // Build cross-year first-seen year + yearly views map across all loaded chunks
  const firstYearByChannel = new Map<string, number>();
  const yearlyViewsByChannel = new Map<string, Record<number, number>>();
  const prevYearChannelInfo = new Map<string, { title: string; views: number; avatarUrl: string | null }>();
  const prevYear = typeof filters.scope === 'number' ? filters.scope - 1 : null;

  for (const [yr, chunk] of allLoadedChunks.entries()) {
    for (const e of chunk.events) {
      const v = chunk.videos[e[1]];
      if (v[2] === null) continue;
      const ch = chunk.channels[v[2]];
      const cid = ch[0];

      const prevFirst = firstYearByChannel.get(cid);
      if (prevFirst === undefined || yr < prevFirst) {
        firstYearByChannel.set(cid, yr);
      }

      let yrMap = yearlyViewsByChannel.get(cid);
      if (!yrMap) {
        yrMap = {};
        yearlyViewsByChannel.set(cid, yrMap);
      }
      yrMap[yr] = (yrMap[yr] ?? 0) + 1;

      if (prevYear !== null && yr === prevYear) {
        const entry = prevYearChannelInfo.get(cid);
        if (entry) entry.views += 1;
        else prevYearChannelInfo.set(cid, { title: ch[1], views: 1, avatarUrl: ch[4] });
      }
    }
  }

  interface Acc {
    channelId: string;
    title: string;
    views: number;
    smartSec: number;
    rawSec: number;
    videoIds: Set<string>;
    isSubscribed: boolean;
    subscriberCount: number | null;
    country: string | null;
    avatarUrl: string | null;
    firstWatchSec: number;
    lastWatchSec: number;
  }

  const accMap = new Map<string, Acc>();
  const videoAcc = new Map<
    string,
    {
      videoId: string;
      title: string;
      channelId: string | null;
      channelTitle: string | null;
      views: number;
      smartSec: number;
      durationSec: number | null;
    }
  >();

  let totalKnownChannelViews = 0;
  let noveltyViews = 0;
  let subscribedViews = 0;

  for (const ev of events) {
    if (!ev.unavailable) {
      const existingVid = videoAcc.get(ev.videoId);
      if (existingVid) {
        existingVid.views += 1;
        existingVid.smartSec += ev.estWatchSec;
      } else {
        videoAcc.set(ev.videoId, {
          videoId: ev.videoId,
          title: ev.title ?? ev.videoId,
          channelId: ev.channelId,
          channelTitle: ev.channelTitle,
          views: 1,
          smartSec: ev.estWatchSec,
          durationSec: ev.durationSec,
        });
      }
    }

    if (!ev.channelId) continue;
    totalKnownChannelViews += 1;
    if (ev.isSubscribed) subscribedViews += 1;

    if (typeof filters.scope === 'number' && firstYearByChannel.get(ev.channelId) === filters.scope) {
      noveltyViews += 1;
    }

    const existing = accMap.get(ev.channelId);
    if (existing) {
      existing.views += 1;
      existing.smartSec += ev.estWatchSec;
      existing.rawSec += ev.isLiveOrVod ? 0 : (ev.durationSec ?? 0);
      existing.videoIds.add(ev.videoId);
      if (ev.tsUtcSec < existing.firstWatchSec) existing.firstWatchSec = ev.tsUtcSec;
      if (ev.tsUtcSec > existing.lastWatchSec) existing.lastWatchSec = ev.tsUtcSec;
    } else {
      accMap.set(ev.channelId, {
        channelId: ev.channelId,
        title: ev.channelTitle ?? ev.channelId,
        views: 1,
        smartSec: ev.estWatchSec,
        rawSec: ev.isLiveOrVod ? 0 : (ev.durationSec ?? 0),
        videoIds: new Set([ev.videoId]),
        isSubscribed: ev.isSubscribed,
        subscriberCount: ev.channelSubs,
        country: ev.channelCountry,
        avatarUrl: ev.channelAvatar,
        firstWatchSec: ev.tsUtcSec,
        lastWatchSec: ev.tsUtcSec,
      });
    }
  }

  let hhi = 0;
  const channels: ChannelSummary[] = [];
  for (const a of accMap.values()) {
    const share = totalKnownChannelViews > 0 ? a.views / totalKnownChannelViews : 0;
    hhi += Math.pow(share * 100, 2);
    channels.push({
      channelId: a.channelId,
      title: a.title,
      views: a.views,
      smartHours: a.smartSec / 3600,
      rawHours: a.rawSec / 3600,
      uniqueVideos: a.videoIds.size,
      isSubscribed: a.isSubscribed,
      subscriberCount: a.subscriberCount,
      country: a.country,
      avatarUrl: a.avatarUrl,
      firstWatchSec: a.firstWatchSec,
      lastWatchSec: a.lastWatchSec,
      sharePct: share,
      yearlyViews: yearlyViewsByChannel.get(a.channelId) ?? {},
    });
  }

  channels.sort((a, b) => b.views - a.views || b.smartHours - a.smartHours);

  const brokenHearts: BrokenHeart[] = [];
  if (prevYear !== null) {
    for (const [cid, info] of prevYearChannelInfo.entries()) {
      if (info.views >= 5 && !accMap.has(cid)) {
        brokenHearts.push({
          channelId: cid,
          title: info.title,
          prevYear,
          prevViews: info.views,
          avatarUrl: info.avatarUrl,
        });
      }
    }
    brokenHearts.sort((a, b) => b.prevViews - a.prevViews);
  }

  const oneHitWondersCount = channels.filter((c) => c.views <= 2).length;
  const secretCrushes = channels.filter((c) => !c.isSubscribed).slice(0, 30);
  const undergroundGems = channels
    .filter((c) => c.subscriberCount !== null && c.subscriberCount >= 1000 && c.subscriberCount <= 100000)
    .sort((a, b) => b.smartHours - a.smartHours || b.views - a.views)
    .slice(0, 30);

  // Shy Fan: searched channel title >= 3 times while not subscribed
  const searchStrings = searches.map((s) => s.queryNorm);
  const shyFans: ShyFanEntry[] = [];
  if (searchStrings.length > 0) {
    for (const ch of channels) {
      if (ch.isSubscribed) continue;
      const needle = ch.title.trim().toLowerCase();
      if (needle.length < 3) continue;
      let hits = 0;
      for (const q of searchStrings) {
        if (q.includes(needle)) hits += 1;
      }
      if (hits >= 3) {
        shyFans.push({
          channelId: ch.channelId,
          title: ch.title,
          searchHits: hits,
          views: ch.views,
          avatarUrl: ch.avatarUrl,
        });
      }
    }
    shyFans.sort((a, b) => b.searchHits - a.searchHits || b.views - a.views);
  }

  const comfortVideos: ComfortVideo[] = Array.from(videoAcc.values())
    .filter((v) => v.views >= 2)
    .sort((a, b) => b.views - a.views || b.smartSec - a.smartSec)
    .slice(0, 40)
    .map((v) => ({
      videoId: v.videoId,
      title: v.title,
      channelId: v.channelId,
      channelTitle: v.channelTitle,
      views: v.views,
      smartHours: v.smartSec / 3600,
      durationSec: v.durationSec,
    }));

  const rawSubsTotal = Number((manifest.totals as Record<string, unknown>).subscriptions_total ?? 0);
  const activeSubsCount = channels.filter((c) => c.isSubscribed).length;
  const unsubscribedChannelsCount = channels.filter((c) => !c.isSubscribed).length;
  const totalSubscriptions = rawSubsTotal > 0 ? rawSubsTotal : activeSubsCount;
  const ghostsCount = Math.max(0, totalSubscriptions - activeSubsCount);

  const careerMatrix = [...channels]
    .sort((a, b) => {
      const sumA = Object.values(a.yearlyViews).reduce((s, n) => s + n, 0);
      const sumB = Object.values(b.yearlyViews).reduce((s, n) => s + n, 0);
      return sumB - sumA;
    })
    .slice(0, 15);

  return {
    channels,
    hhi,
    noveltyRate: totalKnownChannelViews > 0 ? noveltyViews / totalKnownChannelViews : 0,
    brokenHearts: brokenHearts.slice(0, 20),
    oneHitWondersCount,
    secretCrushes,
    undergroundGems,
    shyFans: shyFans.slice(0, 20),
    comfortVideos,
    subscriptionsAudit: {
      totalSubscriptions,
      activeSubsCount,
      ghostsCount,
      unsubscribedChannelsCount,
      activeSubsShareOfViews: totalKnownChannelViews > 0 ? subscribedViews / totalKnownChannelViews : 0,
      activeSubsChannelPct: totalSubscriptions > 0 ? activeSubsCount / totalSubscriptions : 0,
      unsubscribedChannelPct: channels.length > 0 ? unsubscribedChannelsCount / channels.length : 0,
    },
    careerMatrix,
  };
}
