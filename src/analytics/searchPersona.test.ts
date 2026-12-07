import { describe, expect, it } from 'vitest';
import { FLAG_API_OK, FLAG_IS_SHORT, Manifest, YearChunk } from '../data/types';
import { buildNormalizedView } from './normalize';
import { computeVolumeStats } from './volume';
import { computeTimingAndGeography } from './timing';
import { computeChannelStats } from './channels';
import { computeContentStats } from './content';
import { computeSearchAndRabbitHoles } from './search';
import { computeAdsAndPosts } from './ads';
import { computePersonaAndInsights } from './persona';

const manifest: Manifest = {
  schemaVersion: 1,
  generatedAt: '2026-12-01T00:00:00Z',
  hasApiEnrichment: true,
  totals: { subscriptions_total: 100 },
  coverageByYear: { '2022': { resolved: 6, unavailable: 0, apiOk: 6, total: 6 } },
  tzTimeline: [
    { fromDay: '2020-01-01', toDay: '2026-12-31', offsetMin: 300, status: 'assumed', label: 'UTC+5' },
  ],
  categories: { '28': { ru: 'Наука и техника', en: 'Science & Technology' } },
  topicClusters: [
    { id: 'ai_tech', labelRu: 'AI, Код & Гаджеты', color: '#06B6D4' },
    { id: 'gaming', labelRu: 'Гейминг & Киберспорт', color: '#8B5CF6' },
  ],
  watchModelConfig: {
    sessionGapSec: 2700,
    quickSkipMaxSec: 10,
    shortLoopMultiplier: 1.15,
    unknownDurationCapSec: 600,
    sessionEndShortThresholdSec: 1800,
    sessionEndNormalFactor: 0.85,
    sessionEndLongFactor: 0.65,
    sessionEndLongCapSec: 3600,
  },
  years: [
    {
      year: 2022,
      partial: false,
      firstDay: '2022-01-01',
      lastDay: '2022-12-31',
      activeDays: 2,
      daysInPeriod: 365,
      eventCount: 6,
      musicEventCount: 0,
      postCount: 2,
      adCount: 3,
      pageClickCount: 2,
      searchCount: 5,
    },
  ],
};

const baseTs = Math.floor(Date.parse('2022-05-10T20:00:00Z') / 1000); // 01:00 local (+5) -> night!

const chunk2022: YearChunk = {
  year: 2022,
  channels: [
    ['UC1', 'Tech Lab', 40000, 'DE', null, 50, 1],
    ['UC2', 'Game Hub', 500000, 'US', null, 200, 0],
  ],
  videos: [
    ['v1', 'Python Agents Tutorial', 0, 900, 765, '28', 0, 'en', 19000, 20000, FLAG_API_OK],
    ['v2', 'Python Agents Part 2', 0, 1200, 1020, '28', 0, 'en', 19001, 15000, FLAG_API_OK],
    ['v3', 'Agents Deep Dive', 0, 1500, 1275, '28', 0, 'en', 19002, 18000, FLAG_API_OK],
    ['v4', 'Quick Short Clip', 1, 30, 26, '20', 1, 'ru', 19100, 90000, FLAG_API_OK | FLAG_IS_SHORT],
  ],
  events: [
    // Chain of 3 videos within 45-min session triggered by "python agents" search
    [baseTs, 0, 0, 600, 600, 1],
    [baseTs + 600, 1, 0, 900, 900, 1],
    [baseTs + 1500, 2, 0, 10000, 1275, 2],
    // Separate session later
    [baseTs + 20000, 3, 0, 60, 26, 1],
    [baseTs + 20060, 3, 0, 60, 26, 1],
    [baseTs + 20120, 0, 0, 0, 765, 2],
  ],
  posts: [
    [baseTs + 300, 0, 'New release post'],
    [baseTs + 400, 0, 'Second post'],
  ],
  ads: [baseTs + 100, baseTs + 200, baseTs + 500],
  pageClicks: [
    [baseTs + 120, 'play.google.com', 'com.test.game'],
    [baseTs + 220, 'example.com', null],
  ],
  searches: [
    [baseTs - 120, 'python agents', 0], // converts into 3-video rabbit hole!
    // Dead-end search repeated 3 times with no video within 15m
    [baseTs + 80000, 'obscure missing video', 0],
    [baseTs + 80100, 'obscure missing video', 0],
    [baseTs + 80200, 'obscure missing video', 0],
    [baseTs + 90000, 'python agents', 0],
  ],
};

describe('search, rabbit holes, ads, persona & insights', () => {
  it('links searches to 15-min conversions, detects dead ends and rabbit holes', () => {
    const chunks = new Map([[2022, chunk2022]]);
    const view = buildNormalizedView(manifest, chunks, {
      scope: 2022,
      tzMode: 'measured',
      shortsMode: 'all',
      platformMode: 'all',
      watchMetricMode: 'smart',
    });

    const timing = computeTimingAndGeography(view, manifest);
    const searchStats = computeSearchAndRabbitHoles(view, timing.sessions);

    expect(searchStats.totalSearches).toBe(5);
    expect(searchStats.uniqueNormQueries).toBe(2);
    expect(searchStats.conversionRate15m).toBeCloseTo(0.2, 2); // 1 of 5
    expect(searchStats.relevantConversionRate).toBeCloseTo(0.2, 2);
    expect(searchStats.deadEnds.map((d) => d.queryNorm)).toEqual(['obscure missing video']);
    expect(searchStats.rabbitHoles.length).toBe(1);
    expect(searchStats.rabbitHoles[0].chainLength).toBe(3);
    expect(searchStats.rabbitHoles[0].queryRaw).toBe('python agents');
  });

  it('computes ads CTR, market packages, posts, 6-axis persona and ranked insights', () => {
    const chunks = new Map([[2022, chunk2022]]);
    const view = buildNormalizedView(manifest, chunks, {
      scope: 2022,
      tzMode: 'measured',
      shortsMode: 'all',
      platformMode: 'all',
      watchMetricMode: 'smart',
    });
    const vol = computeVolumeStats(view, manifest);
    const timing = computeTimingAndGeography(view, manifest);
    const chStats = computeChannelStats(view, manifest);
    const content = computeContentStats(view, manifest);
    const searchStats = computeSearchAndRabbitHoles(view, timing.sessions);
    const adsStats = computeAdsAndPosts(view, manifest);

    expect(adsStats.totalAds).toBe(3);
    expect(adsStats.totalClicks).toBe(2);
    expect(adsStats.ctr).toBeCloseTo(2 / 3, 2);
    expect(adsStats.marketPackages[0].packageName).toBe('com.test.game');
    expect(adsStats.topPostChannels[0].posts).toBe(2);

    const { persona, insights } = computePersonaAndInsights({
      view,
      manifest,
      volume: vol,
      timing,
      channels: chStats,
      content,
      search: searchStats,
      ads: adsStats,
    });

    expect(persona.axes).toHaveLength(6);
    expect(persona.archetype.title.length).toBeGreaterThan(3);
    expect(insights.length).toBeGreaterThan(0);
    // Should trigger high-ads and night-owl insights
    expect(insights.some((i) => i.id === 'ads_heavy' || i.id === 'night_owl')).toBe(true);
  });

  it('keeps rabbit hole event IDs collision-free under All-Time multi-year scope', () => {
    const t2023 = Math.floor(Date.parse('2023-02-01T12:00:00Z') / 1000);
    const chunk2023: YearChunk = {
      year: 2023,
      channels: [['UCa', 'Chan A', 10000, 'US', null, 10, 1]],
      videos: [
        ['a1', 'Space Rocket 1', 0, 600, 510, '28', 0, 'en', 19300, 1000, FLAG_API_OK],
        ['a2', 'Space Rocket 2', 0, 600, 510, '28', 0, 'en', 19301, 1000, FLAG_API_OK],
        ['a3', 'Space Rocket 3', 0, 600, 510, '28', 0, 'en', 19302, 1000, FLAG_API_OK],
      ],
      events: [
        [t2023, 0, 0, 400, 400, 1],
        [t2023 + 400, 1, 0, 400, 400, 1],
        [t2023 + 800, 2, 0, 0, 510, 2],
      ],
      posts: [],
      ads: [],
      pageClicks: [],
      searches: [[t2023 - 60, 'space rocket', 0]],
    };
    const multiManifest: Manifest = {
      ...manifest,
      years: [
        ...manifest.years,
        {
          year: 2023,
          partial: false,
          firstDay: '2023-01-01',
          lastDay: '2023-12-31',
          activeDays: 1,
          daysInPeriod: 365,
          eventCount: 3,
          musicEventCount: 0,
          postCount: 0,
          adCount: 0,
          pageClickCount: 0,
          searchCount: 1,
        },
      ],
    };
    const chunks = new Map([
      [2022, chunk2022],
      [2023, chunk2023],
    ]);
    const viewAll = buildNormalizedView(multiManifest, chunks, {
      scope: 'all',
      tzMode: 'measured',
      shortsMode: 'all',
      platformMode: 'all',
      watchMetricMode: 'smart',
    });
    const timing = computeTimingAndGeography(viewAll, multiManifest);
    const searchStats = computeSearchAndRabbitHoles(viewAll, timing.sessions);
    // Both 2022 ("python agents") and 2023 ("space rocket") rabbit holes must be found!
    expect(searchStats.rabbitHoles.map((r) => r.queryNorm).sort()).toEqual([
      'python agents',
      'space rocket',
    ]);
  });
});
