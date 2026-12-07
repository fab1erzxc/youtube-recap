import { Manifest } from '../data/types';
import { NormalizedView } from './normalize';

export interface AdsAndPostsStats {
  totalAds: number;
  totalClicks: number;
  ctr: number;
  adsPer100Views: number;
  adsByYear: Array<{ year: number; ads: number; clicks: number; ctr: number; pctOfViews: number }>;
  topDomains: Array<{ domain: string; clicks: number }>;
  marketPackages: Array<{ packageName: string; clicks: number }>;
  totalPosts: number;
  topPostChannels: Array<{ channelId: string | null; channelTitle: string; posts: number }>;
}

export function computeAdsAndPosts(view: NormalizedView, manifest: Manifest): AdsAndPostsStats {
  const { ads, pageClicks, posts, events, allLoadedChunks } = view;

  const domainCounts = new Map<string, number>();
  const pkgCounts = new Map<string, number>();
  for (const c of pageClicks) {
    if (c.domain) domainCounts.set(c.domain, (domainCounts.get(c.domain) ?? 0) + 1);
    if (c.packageName) pkgCounts.set(c.packageName, (pkgCounts.get(c.packageName) ?? 0) + 1);
  }

  const postChanMap = new Map<string, { channelId: string | null; channelTitle: string; posts: number }>();
  for (const p of posts) {
    const key = p.channelId ?? (p.channelTitle || 'Неизвестный канал');
    const title = p.channelTitle ?? 'Неизвестный канал';
    const existing = postChanMap.get(key);
    if (existing) existing.posts += 1;
    else postChanMap.set(key, { channelId: p.channelId, channelTitle: title, posts: 1 });
  }

  const adsByYear = manifest.years
    .map((ym) => {
      const chunk = allLoadedChunks.get(ym.year);
      const yrAds = chunk ? chunk.ads.length : ym.adCount;
      const yrClicks = chunk ? chunk.pageClicks.length : ym.pageClickCount;
      const yrViews = chunk ? chunk.events.length : ym.eventCount;
      return {
        year: ym.year,
        ads: yrAds,
        clicks: yrClicks,
        ctr: yrAds > 0 ? yrClicks / yrAds : 0,
        pctOfViews: yrViews > 0 ? yrAds / yrViews : 0,
      };
    })
    .sort((a, b) => a.year - b.year);

  return {
    totalAds: ads.length,
    totalClicks: pageClicks.length,
    ctr: ads.length > 0 ? pageClicks.length / ads.length : 0,
    adsPer100Views: events.length > 0 ? (ads.length / events.length) * 100 : 0,
    adsByYear,
    topDomains: Array.from(domainCounts.entries())
      .map(([domain, clicks]) => ({ domain, clicks }))
      .sort((a, b) => b.clicks - a.clicks)
      .slice(0, 20),
    marketPackages: Array.from(pkgCounts.entries())
      .map(([packageName, clicks]) => ({ packageName, clicks }))
      .sort((a, b) => b.clicks - a.clicks)
      .slice(0, 20),
    totalPosts: posts.length,
    topPostChannels: Array.from(postChanMap.values())
      .sort((a, b) => b.posts - a.posts)
      .slice(0, 20),
  };
}
