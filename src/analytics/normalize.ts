import {
  ChannelTuple,
  FilterState,
  FLAG_API_OK,
  FLAG_IS_LIVE_OR_VOD,
  FLAG_IS_SHORT,
  FLAG_IS_VERIFIED_SHORT,
  FLAG_UNAVAILABLE,
  Manifest,
  YearChunk,
} from '../data/types';
import { LocalDateParts, toLocalParts } from '../lib/tz';

export interface NormalizedEvent {
  id: number;
  tsUtcSec: number;
  yearChunk: number;
  videoId: string;
  title: string | null;
  channelId: string | null;
  channelTitle: string | null;
  channelSubs: number | null;
  channelCountry: string | null;
  channelAvatar: string | null;
  isSubscribed: boolean;
  durationSec: number | null;
  estWatchDefaultCap: number;
  estWatchSec: number;
  gapNextSec: number;
  confidence: number;
  isShort: boolean;
  isVerifiedShort: boolean;
  isLiveOrVod: boolean;
  unavailable: boolean;
  apiOk: boolean;
  isMusic: boolean;
  categoryId: string | null;
  topicClusterIdx: number;
  lang: string;
  publishedEpochDay: number | null;
  videoViews: number | null;
  local: LocalDateParts;
}

export interface NormalizedPost {
  tsUtcSec: number;
  yearChunk: number;
  channelId: string | null;
  channelTitle: string | null;
  isSubscribed: boolean;
  snippet: string;
  local: LocalDateParts;
}

export interface NormalizedPageClick {
  tsUtcSec: number;
  yearChunk: number;
  domain: string | null;
  packageName: string | null;
  local: LocalDateParts;
}

export interface NormalizedSearch {
  tsUtcSec: number;
  yearChunk: number;
  queryRaw: string;
  queryNorm: string;
  isMusic: boolean;
  local: LocalDateParts;
}

export interface NormalizedView {
  filters: FilterState;
  selectedYears: number[];
  events: NormalizedEvent[];
  allScopeEventsUnfilteredByShortsPlatform: NormalizedEvent[];
  posts: NormalizedPost[];
  ads: Array<{ tsUtcSec: number; yearChunk: number; local: LocalDateParts }>;
  pageClicks: NormalizedPageClick[];
  searches: NormalizedSearch[];
  channelsInScope: Map<string, ChannelTuple>;
  allLoadedChunks: Map<number, YearChunk>;
}

function resolveChannel(chunk: YearChunk, chIdx: number | null): ChannelTuple | null {
  if (chIdx === null || chIdx < 0 || chIdx >= chunk.channels.length) return null;
  return chunk.channels[chIdx];
}

export function decodeChunkEvents(
  manifest: Manifest,
  chunk: YearChunk,
  tzMode: FilterState['tzMode'],
  startId = 0,
): NormalizedEvent[] {
  const out: NormalizedEvent[] = new Array(chunk.events.length);
  for (let i = 0; i < chunk.events.length; i++) {
    const [tsUtcSec, videoIdx, platformFlag, gapNextSec, estWatchSec, confidence] = chunk.events[i];
    const v = chunk.videos[videoIdx];
    const ch = resolveChannel(chunk, v[2]);
    const flags = v[10];
    out[i] = {
      id: startId + i,
      tsUtcSec,
      yearChunk: chunk.year,
      videoId: v[0],
      title: v[1],
      channelId: ch ? ch[0] : null,
      channelTitle: ch ? ch[1] : null,
      channelSubs: ch ? ch[2] : null,
      channelCountry: ch ? ch[3] : null,
      channelAvatar: ch ? ch[4] : null,
      isSubscribed: ch ? ch[6] === 1 : false,
      durationSec: v[3],
      estWatchDefaultCap: v[4],
      estWatchSec,
      gapNextSec,
      confidence,
      isShort: (flags & FLAG_IS_SHORT) !== 0,
      isVerifiedShort: (flags & FLAG_IS_VERIFIED_SHORT) !== 0,
      isLiveOrVod: (flags & FLAG_IS_LIVE_OR_VOD) !== 0,
      unavailable: (flags & FLAG_UNAVAILABLE) !== 0,
      apiOk: (flags & FLAG_API_OK) !== 0,
      isMusic: platformFlag === 1,
      categoryId: v[5],
      topicClusterIdx: v[6],
      lang: v[7],
      publishedEpochDay: v[8],
      videoViews: v[9],
      local: toLocalParts(tsUtcSec, manifest.tzTimeline, tzMode),
    };
  }
  return out;
}

export function matchesEventFilters(isShort: boolean, isMusic: boolean, filters: FilterState): boolean {
  if (filters.shortsMode === 'exclude' && isShort) return false;
  if (filters.shortsMode === 'only' && !isShort) return false;
  if (filters.platformMode === 'youtube' && isMusic) return false;
  if (filters.platformMode === 'music' && !isMusic) return false;
  return true;
}

export function filterEvent(ev: NormalizedEvent, filters: FilterState): boolean {
  return matchesEventFilters(ev.isShort, ev.isMusic, filters);
}

export function buildNormalizedView(
  manifest: Manifest,
  chunks: Map<number, YearChunk>,
  filters: FilterState,
): NormalizedView {
  const selectedYears =
    filters.scope === 'all'
      ? manifest.years.map((y) => y.year).filter((y) => chunks.has(y))
      : chunks.has(filters.scope)
        ? [filters.scope]
        : [];

  const allScopeEvents: NormalizedEvent[] = [];
  const events: NormalizedEvent[] = [];
  const posts: NormalizedPost[] = [];
  const ads: Array<{ tsUtcSec: number; yearChunk: number; local: LocalDateParts }> = [];
  const pageClicks: NormalizedPageClick[] = [];
  const searches: NormalizedSearch[] = [];
  const channelsInScope = new Map<string, ChannelTuple>();

  let nextEventId = 0;
  for (const yr of selectedYears) {
    const chunk = chunks.get(yr);
    if (!chunk) continue;

    for (const ch of chunk.channels) {
      if (!channelsInScope.has(ch[0])) channelsInScope.set(ch[0], ch);
    }

    const decoded = decodeChunkEvents(manifest, chunk, filters.tzMode, nextEventId);
    nextEventId += decoded.length;
    for (const ev of decoded) {
      allScopeEvents.push(ev);
      if (filterEvent(ev, filters)) {
        events.push(ev);
      }
    }

    if (filters.platformMode !== 'music') {
      for (const [tsUtcSec, chIdx, snippet] of chunk.posts) {
        const ch = resolveChannel(chunk, chIdx);
        posts.push({
          tsUtcSec,
          yearChunk: yr,
          channelId: ch ? ch[0] : null,
          channelTitle: ch ? ch[1] : null,
          isSubscribed: ch ? ch[6] === 1 : false,
          snippet,
          local: toLocalParts(tsUtcSec, manifest.tzTimeline, filters.tzMode),
        });
      }
      for (const tsUtcSec of chunk.ads) {
        ads.push({ tsUtcSec, yearChunk: yr, local: toLocalParts(tsUtcSec, manifest.tzTimeline, filters.tzMode) });
      }
      for (const [tsUtcSec, domain, packageName] of chunk.pageClicks) {
        pageClicks.push({
          tsUtcSec,
          yearChunk: yr,
          domain,
          packageName,
          local: toLocalParts(tsUtcSec, manifest.tzTimeline, filters.tzMode),
        });
      }
    }

    for (const [tsUtcSec, queryRaw, platformFlag] of chunk.searches) {
      const isMusic = platformFlag === 1;
      if (filters.platformMode === 'music' && !isMusic) continue;
      if (filters.platformMode === 'youtube' && isMusic) continue;
      searches.push({
        tsUtcSec,
        yearChunk: yr,
        queryRaw,
        queryNorm: queryRaw.trim().toLowerCase(),
        isMusic,
        local: toLocalParts(tsUtcSec, manifest.tzTimeline, filters.tzMode),
      });
    }
  }

  return {
    filters,
    selectedYears,
    events,
    allScopeEventsUnfilteredByShortsPlatform: allScopeEvents,
    posts,
    ads,
    pageClicks,
    searches,
    channelsInScope,
    allLoadedChunks: chunks,
  };
}
