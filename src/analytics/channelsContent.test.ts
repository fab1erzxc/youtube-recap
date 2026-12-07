import { describe, expect, it } from 'vitest';
import { FLAG_API_OK, FLAG_UNAVAILABLE, Manifest, YearChunk } from '../data/types';
import { buildNormalizedView } from './normalize';
import { computeChannelStats } from './channels';
import { computeContentStats } from './content';

const manifest: Manifest = {
  schemaVersion: 1,
  generatedAt: '2026-12-01T00:00:00Z',
  hasApiEnrichment: true,
  totals: { subscriptions_total: 5 },
  coverageByYear: {
    '2025': { resolved: 2, unavailable: 0, apiOk: 2, total: 2 },
    '2026': { resolved: 3, unavailable: 1, apiOk: 3, total: 4 },
  },
  tzTimeline: [
    { fromDay: '2020-01-01', toDay: '2026-12-31', offsetMin: 120, status: 'measured', label: '+2' },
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
      year: 2025,
      partial: false,
      firstDay: '2025-01-01',
      lastDay: '2025-12-31',
      activeDays: 1,
      daysInPeriod: 365,
      eventCount: 5,
      musicEventCount: 0,
      postCount: 0,
      adCount: 0,
      pageClickCount: 0,
      searchCount: 0,
    },
    {
      year: 2026,
      partial: true,
      firstDay: '2026-01-01',
      lastDay: '2026-12-01',
      activeDays: 2,
      daysInPeriod: 339,
      eventCount: 4,
      musicEventCount: 0,
      postCount: 0,
      adCount: 0,
      pageClickCount: 0,
      searchCount: 3,
    },
  ],
};

const t2025 = Math.floor(Date.parse('2025-06-01T12:00:00Z') / 1000);
const t2026 = Math.floor(Date.parse('2026-06-01T12:00:00Z') / 1000);

const chunk2025: YearChunk = {
  year: 2025,
  channels: [['UCold', 'Old Favorite', 50000, 'RU', null, 80, 1]],
  videos: [['vo1', 'Old Ep', 0, 900, 765, '28', 0, 'ru', 20200, 10000, FLAG_API_OK]],
  events: [
    [t2025, 0, 0, 100, 100, 1],
    [t2025 + 100, 0, 0, 100, 100, 1],
    [t2025 + 200, 0, 0, 100, 100, 1],
    [t2025 + 300, 0, 0, 100, 100, 1],
    [t2025 + 400, 0, 0, 0, 765, 2],
  ],
  posts: [],
  ads: [],
  pageClicks: [],
  searches: [],
};

const chunk2026: YearChunk = {
  year: 2026,
  channels: [
    ['UCgem', 'Indie Dev', 25000, 'DE', null, 40, 0], // unsubscribed underground gem!
    ['UCbig', 'Mega Star', 5000000, 'US', null, 900, 1],
  ],
  videos: [
    ['vg1', 'Deep Rust', 0, 1200, 1020, '28', 0, 'ru', Math.floor(t2026 / 86400) - 400, 30000, FLAG_API_OK],
    ['vb1', 'Game Stream', 1, 4000, 2600, '20', 1, 'en', Math.floor(t2026 / 86400) - 10, 800000, FLAG_API_OK],
    ['vdel', null, null, null, 0, null, 0, 'unknown', null, null, FLAG_UNAVAILABLE],
  ],
  events: [
    [t2026, 0, 0, 1000, 1000, 1],
    [t2026 + 1000, 0, 0, 2000, 1200, 1], // rewatch vg1
    [t2026 + 3000, 1, 0, 500, 500, 1],
    [t2026 + 3500, 2, 0, 0, 0, 4], // deleted
  ],
  posts: [],
  ads: [],
  pageClicks: [],
  searches: [
    [t2026 - 100, 'indie dev rust', 0],
    [t2026 - 50, 'Indie Dev tutorial', 0],
    [t2026 - 20, 'indie dev', 0],
  ],
};

describe('channels and content analytics', () => {
  it('computes HHI, novelty, broken hearts, shy fans, underground gems, and comfort videos', () => {
    const chunks = new Map([
      [2025, chunk2025],
      [2026, chunk2026],
    ]);
    const view = buildNormalizedView(manifest, chunks, {
      scope: 2026,
      tzMode: 'measured',
      shortsMode: 'all',
      platformMode: 'all',
      watchMetricMode: 'smart',
    });
    const stats = computeChannelStats(view, manifest);

    expect(stats.channels[0].channelId).toBe('UCgem');
    expect(stats.channels[0].views).toBe(2);
    // HHI on known channels (2/3 and 1/3 -> 66.67^2 + 33.33^2 = 5555.56)
    expect(stats.hhi).toBeCloseTo(5555.56, 0);
    // All 2026 channels are brand new vs 2025 -> novelty 100%
    expect(stats.noveltyRate).toBeCloseTo(1.0, 4);
    // Old Favorite had 5 views in 2025 and 0 in 2026 -> broken heart
    expect(stats.brokenHearts.map((b) => b.channelId)).toEqual(['UCold']);
    // Indie Dev has 25k subs -> underground gem & unsubscribed secret crush & shy fan (searched 3 times)
    expect(stats.undergroundGems.map((g) => g.channelId)).toEqual(['UCgem']);
    expect(stats.secretCrushes.map((s) => s.channelId)).toEqual(['UCgem']);
    expect(stats.shyFans.map((s) => s.channelId)).toEqual(['UCgem']);
    // Comfort video vg1 watched twice
    expect(stats.comfortVideos[0].videoId).toBe('vg1');
    expect(stats.comfortVideos[0].views).toBe(2);
  });

  it('computes topic clusters, duration buckets, language, archaeology lag, and deleted videos', () => {
    const chunks = new Map([
      [2025, chunk2025],
      [2026, chunk2026],
    ]);
    const view = buildNormalizedView(manifest, chunks, {
      scope: 2026,
      tzMode: 'measured',
      shortsMode: 'all',
      platformMode: 'all',
      watchMetricMode: 'smart',
    });
    const content = computeContentStats(view, manifest);

    expect(content.topics.find((t) => t.id === 'ai_tech')?.views).toBe(3); // 2 + 1 unavailable mapped to 0
    expect(content.topics.find((t) => t.id === 'gaming')?.views).toBe(1);
    expect(content.languages.find((l) => l.lang === 'ru')?.views).toBe(2);
    expect(content.languages.find((l) => l.lang === 'en')?.views).toBe(1);
    expect(content.archaeology.medianLagDays).toBe(400);
    expect(content.archaeology.olderThan1YearPct).toBeCloseTo(2 / 3, 2);
    expect(content.deletedTotal).toBe(1);
  });
});
