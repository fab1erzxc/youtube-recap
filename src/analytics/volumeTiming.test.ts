import { describe, expect, it } from 'vitest';
import {
  FLAG_API_OK,
  FLAG_IS_LIVE_OR_VOD,
  FLAG_IS_SHORT,
  FLAG_UNAVAILABLE,
  Manifest,
  YearChunk,
} from '../data/types';
import { buildNormalizedView } from './normalize';
import { computeVolumeStats } from './volume';
import { computeChannelStats } from './channels';
import { computeTimingAndGeography } from './timing';

const makeManifest = (): Manifest => ({
  schemaVersion: 1,
  generatedAt: '2026-12-01T00:00:00Z',
  hasApiEnrichment: true,
  totals: { subscriptions_total: 10 },
  coverageByYear: { '2026': { resolved: 3, unavailable: 1, apiOk: 3, total: 4 } },
  tzTimeline: [
    { fromDay: '2020-01-01', toDay: '2026-09-20', offsetMin: 300, status: 'measured', label: 'UTC+5' },
    { fromDay: '2026-09-21', toDay: '2026-12-31', offsetMin: 180, status: 'user_reported', label: 'UTC+3' },
  ],
  categories: { '28': { ru: 'Наука и техника', en: 'Science & Technology' } },
  topicClusters: [
    { id: 'ai_tech', labelRu: 'AI, Код & Гаджеты', color: '#06B6D4' },
    { id: 'other', labelRu: 'Другое', color: '#52525B' },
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
      year: 2026,
      partial: true,
      firstDay: '2026-09-19',
      lastDay: '2026-09-22',
      activeDays: 3,
      daysInPeriod: 4,
      eventCount: 4,
      musicEventCount: 1,
      postCount: 0,
      adCount: 0,
      pageClickCount: 0,
      searchCount: 0,
    },
  ],
});

const makeChunk = (): YearChunk => {
  // Day 1: 2026-09-19T20:00:00Z -> +5 = 2026-09-20 01:00 local (night!)
  const t1 = Math.floor(Date.parse('2026-09-19T20:00:00Z') / 1000);
  // 500s later -> same session (2026-09-20 01:08:20 local)
  const t2 = t1 + 500;
  // Day 3: 2026-09-21T20:00:00Z -> +3 = 2026-09-21 23:00 local (NOT night, tz changed!)
  const t3 = Math.floor(Date.parse('2026-09-21T20:00:00Z') / 1000);
  // 5s later -> quick skip
  const t4 = t3 + 5;

  return {
    year: 2026,
    channels: [
      ['UC1', 'Alpha', 50000, 'GB', null, 100, 1],
      ['UC2', 'Beta', 2000000, 'US', null, 500, 0],
    ],
    videos: [
      ['v1', 'Long Video', 0, 1000, 850, '28', 0, 'ru', 20600, 5000, FLAG_API_OK],
      ['v2', 'Quick Short', 1, 30, 26, '28', 0, 'en', 20700, 500000, FLAG_API_OK | FLAG_IS_SHORT],
      ['v3', null, null, null, 0, null, 1, 'unknown', null, null, FLAG_UNAVAILABLE],
    ],
    events: [
      [t1, 0, 0, 500, 500, 1],
      [t2, 1, 1, 172300, 26, 1], // music + short
      [t3, 0, 0, 5, 0, 3], // quick skip (confidence=3)
      [t4, 2, 0, 0, 0, 4], // unavailable
    ],
    posts: [],
    ads: [],
    pageClicks: [],
    searches: [],
  };
};

describe('normalize, volume, timing & geography analytics', () => {
  it('filters Shorts and Music cleanly and computes Smart vs Raw hours', () => {
    const manifest = makeManifest();
    const chunks = new Map([[2026, makeChunk()]]);

    const viewAll = buildNormalizedView(manifest, chunks, {
      scope: 2026,
      tzMode: 'measured',
      shortsMode: 'all',
      platformMode: 'all',
      watchMetricMode: 'smart',
    });
    const vol = computeVolumeStats(viewAll, manifest);
    expect(vol.views).toBe(4);
    expect(vol.uniqueVideos).toBe(3);
    expect(vol.uniqueChannels).toBe(2);
    expect(vol.smartHours).toBeCloseTo(526 / 3600, 4);
    expect(vol.rawHours).toBeCloseTo(2030 / 3600, 4);
    expect(vol.quickSkipsCount).toBe(1);
    expect(vol.unavailableCount).toBe(1);
    expect(vol.musicViews).toBe(1);

    // Exclude Shorts -> drops v2
    const viewNoShorts = buildNormalizedView(manifest, chunks, {
      scope: 2026,
      tzMode: 'measured',
      shortsMode: 'exclude',
      platformMode: 'all',
      watchMetricMode: 'smart',
    });
    expect(computeVolumeStats(viewNoShorts, manifest).views).toBe(3);

    // Music only -> keeps only v2
    const viewMusic = buildNormalizedView(manifest, chunks, {
      scope: 2026,
      tzMode: 'measured',
      shortsMode: 'all',
      platformMode: 'music',
      watchMetricMode: 'smart',
    });
    expect(computeVolumeStats(viewMusic, manifest).views).toBe(1);
  });

  it('shifts local weekday/hour/night share when tzMode switches between measured and fixed:+2', () => {
    const manifest = makeManifest();
    const chunks = new Map([[2026, makeChunk()]]);

    const measured = computeTimingAndGeography(
      buildNormalizedView(manifest, chunks, {
        scope: 2026,
        tzMode: 'measured',
        shortsMode: 'all',
        platformMode: 'all',
        watchMetricMode: 'smart',
      }),
      manifest,
    );
    // t1,t2 at 01:00 local (+5) -> 2 of 4 views in night [0..4], t3,t4 at 23:00 (+3) -> not night
    expect(measured.nightShare).toBeCloseTo(0.5, 4);
    expect(measured.geography.tzSwitches).toBe(1); // +5 -> +3
    expect(measured.geography.byOffset.find((o) => o.offsetMin === 300)?.views).toBe(2);
    expect(measured.geography.byOffset.find((o) => o.offsetMin === 180)?.views).toBe(2);

    const fixedUtc = computeTimingAndGeography(
      buildNormalizedView(manifest, chunks, {
        scope: 2026,
        tzMode: 'fixed:UTC',
        shortsMode: 'all',
        platformMode: 'all',
        watchMetricMode: 'smart',
      }),
      manifest,
    );
    // In UTC all 4 events are at 20:00 -> 0 night views!
    expect(fixedUtc.nightShare).toBe(0);
    expect(measured.sessions.length).toBe(2);
    expect(measured.topMarathons[0].count).toBe(2);
  });

  it('excludes live streams / 24-7 radios from raw duration and completion ratio', () => {
    const manifest = makeManifest();
    // Day 1: 2026-09-19T12:00:00Z -> +5 = 17:00 local, both events in one session.
    const t1 = Math.floor(Date.parse('2026-09-19T12:00:00Z') / 1000);
    const t2 = t1 + 1200;
    // What YouTube actually reports for lofi hip hop radio: elapsed since stream start (~3.86 years).
    const liveDurationSec = 121_601_512;

    const chunk: YearChunk = {
      year: 2026,
      channels: [['UC1', 'Alpha', 50000, 'GB', null, 100, 1]],
      videos: [
        [
          'live1',
          'lofi hip hop radio',
          0,
          liveDurationSec,
          0,
          '10',
          0,
          'en',
          20000,
          900000,
          FLAG_API_OK | FLAG_IS_LIVE_OR_VOD,
        ],
        ['v9', 'Normal VOD', 0, 3600, 0, '28', 0, 'ru', 20600, 5000, FLAG_API_OK],
      ],
      events: [
        [t1, 0, 0, 1200, 1200, 1], // live: model caps it, watch time still counts towards smart
        [t2, 1, 0, 3600, 300, 1], // normal: 5 of 60 minutes watched
      ],
      posts: [],
      ads: [],
      pageClicks: [],
      searches: [],
    };
    const chunks = new Map([[2026, chunk]]);
    const view = buildNormalizedView(manifest, chunks, {
      scope: 2026,
      tzMode: 'measured',
      shortsMode: 'all',
      platformMode: 'all',
      watchMetricMode: 'smart',
    });

    const vol = computeVolumeStats(view, manifest);
    // Live watch time still contributes to smart hours (it was actually watched)...
    expect(vol.smartHours).toBeCloseTo((1200 + 300) / 3600, 6);
    // ...but its absurd reported duration must not inflate raw hours (would be ~33 779 h without fix).
    expect(vol.rawHours).toBeCloseTo(3600 / 3600, 6);
    // Completion ratio compares like with like: only the non-live video is in both sides.
    expect(vol.avgCompletionRatio).toBeCloseTo(300 / 3600, 6);

    // Per-channel raw hours must be clean too.
    const channelStats = computeChannelStats(view, manifest);
    const alpha = channelStats.channels.find((c) => c.title === 'Alpha');
    expect(alpha).toBeDefined();
    expect(alpha!.rawHours).toBeCloseTo(1, 6);
    expect(alpha!.smartHours).toBeCloseTo((1200 + 300) / 3600, 6);

    // Daily buckets must be clean too.
    const timing = computeTimingAndGeography(view, manifest);
    const dailyRawSec = timing.dailyList.reduce((acc, d) => acc + d.rawSec, 0);
    expect(dailyRawSec).toBe(3600);
  });
});
