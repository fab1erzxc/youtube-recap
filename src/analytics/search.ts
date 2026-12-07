import { NormalizedEvent, NormalizedView } from './normalize';
import { SessionRecord } from './timing';

export interface QueryStat {
  queryNorm: string;
  displayQuery: string;
  count: number;
  lastTsSec: number;
  relevantHits: number;
}

export interface RabbitHole {
  queryRaw: string;
  queryNorm: string;
  startSec: number;
  dayStr: string;
  chainLength: number;
  totalSmartSec: number;
  firstVideoTitle: string;
  topChannel: string | null;
  titles: string[];
}

export interface SearchStats {
  totalSearches: number;
  uniqueNormQueries: number;
  musicSearches: number;
  conversionRate15m: number;
  relevantConversionRate: number;
  topQueries: QueryStat[];
  deadEnds: QueryStat[];
  rabbitHoles: RabbitHole[];
  intentShareOfSessions: number;
  topTokens: Array<{ token: string; count: number }>;
}

const STOP_WORDS = new Set([
  'и', 'в', 'на', 'с', 'по', 'к', 'не', 'как', 'что', 'это', 'для', 'от', 'из', 'за',
  'the', 'a', 'an', 'of', 'in', 'to', 'on', 'for', 'with', 'how', 'is', 'vs', 'and',
  'you', 'youtube', 'video', 'видео', 'смотреть', 'онлайн', 'бесплатно',
]);

function tokenize(str: string): string[] {
  return str
    .toLowerCase()
    .split(/[^a-z0-9\u0400-\u04ff]+/i)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

function hasTokenOverlap(queryTokens: string[], ev: NormalizedEvent): boolean {
  if (queryTokens.length === 0) return false;
  const target = `${ev.title ?? ''} ${ev.channelTitle ?? ''}`.toLowerCase();
  for (const tok of queryTokens) {
    if (target.includes(tok)) return true;
  }
  return false;
}

function lowerBoundEvents(events: NormalizedEvent[], targetTs: number): number {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid].tsUtcSec < targetTs) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function computeSearchAndRabbitHoles(
  view: NormalizedView,
  sessions: SessionRecord[],
): SearchStats {
  const { searches, events } = view;
  const WINDOW_SEC = 15 * 60;

  const queryMap = new Map<string, QueryStat>();
  const tokenCounts = new Map<string, number>();

  let converted15m = 0;
  let relevant15m = 0;
  let musicSearches = 0;
  const rabbitHoles: RabbitHole[] = [];

  // Map event tsUtcSec -> session for O(1) rabbit-hole lookup
  const eventToSession = new Map<number, SessionRecord>();
  for (const s of sessions) {
    for (const ev of s.events) {
      eventToSession.set(ev.id, s);
    }
  }

  for (const s of searches) {
    if (s.isMusic) musicSearches += 1;
    const tokens = tokenize(s.queryNorm);
    for (const tok of tokens) {
      tokenCounts.set(tok, (tokenCounts.get(tok) ?? 0) + 1);
    }

    let qEntry = queryMap.get(s.queryNorm);
    if (!qEntry) {
      qEntry = {
        queryNorm: s.queryNorm,
        displayQuery: s.queryRaw,
        count: 0,
        lastTsSec: s.tsUtcSec,
        relevantHits: 0,
      };
      queryMap.set(s.queryNorm, qEntry);
    }
    qEntry.count += 1;
    if (s.tsUtcSec >= qEntry.lastTsSec) {
      qEntry.lastTsSec = s.tsUtcSec;
      qEntry.displayQuery = s.queryRaw;
    }

    const startIdx = lowerBoundEvents(events, s.tsUtcSec);
    let anyWatch = false;
    let relevantEvent: NormalizedEvent | null = null;
    for (let i = startIdx; i < events.length; i++) {
      const ev = events[i];
      if (ev.tsUtcSec - s.tsUtcSec > WINDOW_SEC) break;
      anyWatch = true;
      if (hasTokenOverlap(tokens, ev)) {
        relevantEvent = ev;
        break;
      }
    }
    if (anyWatch) converted15m += 1;
    if (relevantEvent) {
      relevant15m += 1;
      qEntry.relevantHits += 1;

      const sess = eventToSession.get(relevantEvent.id);
      if (sess) {
        const idxInSess = sess.events.findIndex((e) => e.id === relevantEvent!.id);
        const tail = idxInSess >= 0 ? sess.events.slice(idxInSess) : [];
        // Follow chain until either next search cuts it or topic/channel continuity breaks after >=2 videos
        const chain: NormalizedEvent[] = [];
        const anchorTopic = relevantEvent.topicClusterIdx;
        const anchorChannel = relevantEvent.channelId;
        for (const e of tail) {
          if (chain.length === 0) {
            chain.push(e);
            continue;
          }
          if (
            e.channelId === anchorChannel ||
            e.topicClusterIdx === anchorTopic ||
            hasTokenOverlap(tokens, e)
          ) {
            chain.push(e);
          } else {
            break;
          }
        }
        if (chain.length >= 3) {
          const totalSmartSec = chain.reduce((acc, e) => acc + e.estWatchSec, 0);
          rabbitHoles.push({
            queryRaw: s.queryRaw,
            queryNorm: s.queryNorm,
            startSec: s.tsUtcSec,
            dayStr: s.local.dayStr,
            chainLength: chain.length,
            totalSmartSec,
            firstVideoTitle: chain[0].title ?? chain[0].videoId,
            topChannel: chain[0].channelTitle,
            titles: chain.slice(0, 8).map((c) => c.title ?? c.videoId),
          });
        }
      }
    }
  }

  // Session intent: sessions preceded within 15m by a search
  let searchDrivenSessions = 0;
  if (searches.length > 0 && sessions.length > 0) {
    let sIdx = 0;
    for (const sess of sessions) {
      while (sIdx < searches.length && searches[sIdx].tsUtcSec < sess.startSec - WINDOW_SEC) {
        sIdx += 1;
      }
      if (sIdx < searches.length && searches[sIdx].tsUtcSec <= sess.startSec + 120) {
        searchDrivenSessions += 1;
      }
    }
  }

  const queries = Array.from(queryMap.values());
  const topQueries = [...queries].sort((a, b) => b.count - a.count || b.lastTsSec - a.lastTsSec).slice(0, 40);
  const deadEnds = queries
    .filter((q) => q.count >= 3 && q.relevantHits === 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 25);

  // Deduplicate overlapping rabbit holes on same session start
  const uniqueHoles: RabbitHole[] = [];
  const seenAnchor = new Set<string>();
  for (const rh of rabbitHoles.sort((a, b) => b.chainLength - a.chainLength || b.totalSmartSec - a.totalSmartSec)) {
    const key = `${rh.dayStr}:${rh.firstVideoTitle}`;
    if (!seenAnchor.has(key)) {
      seenAnchor.add(key);
      uniqueHoles.push(rh);
    }
  }

  const topTokens = Array.from(tokenCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 40)
    .map(([token, count]) => ({ token, count }));

  return {
    totalSearches: searches.length,
    uniqueNormQueries: queries.length,
    musicSearches,
    conversionRate15m: searches.length > 0 ? converted15m / searches.length : 0,
    relevantConversionRate: searches.length > 0 ? relevant15m / searches.length : 0,
    topQueries,
    deadEnds,
    rabbitHoles: uniqueHoles.slice(0, 25),
    intentShareOfSessions: sessions.length > 0 ? searchDrivenSessions / sessions.length : 0,
    topTokens,
  };
}
