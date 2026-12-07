import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { clearDataCache } from './data/load';
import { FLAG_API_OK, Manifest, YearChunk } from './data/types';

const mockManifest: Manifest = {
  schemaVersion: 1,
  generatedAt: '2026-12-01T00:00:00Z',
  hasApiEnrichment: true,
  totals: {
    subscriptions_total: 100,
    subs_2026_vp: 12,
    unsub_2026_vp: 40,
    channels_2026_vp: 52,
    subs_ghosts_all_time: 60,
  },
  coverageByYear: { '2026': { resolved: 2, unavailable: 0, apiOk: 2, total: 2 } },
  tzTimeline: [
    { fromDay: '2020-01-01', toDay: '2026-12-31', offsetMin: 120, status: 'user_reported', label: 'UTC+2' },
  ],
  categories: { '28': { ru: 'Наука и техника', en: 'Science & Technology' } },
  topicClusters: [{ id: 'ai_tech', labelRu: 'AI, Код & Гаджеты', color: '#06B6D4' }],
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
      firstDay: '2026-01-01',
      lastDay: '2026-12-01',
      activeDays: 1,
      daysInPeriod: 339,
      eventCount: 2,
      musicEventCount: 0,
      postCount: 0,
      adCount: 0,
      pageClickCount: 0,
      searchCount: 1,
    },
  ],
};

const t = Math.floor(Date.parse('2026-11-10T18:00:00Z') / 1000);
const mockChunk2026: YearChunk = {
  year: 2026,
  channels: [['UC1', 'Test Channel', 25000, 'US', null, 50, 1]],
  videos: [['vid1', 'Test Deep Dive', 0, 900, 765, '28', 0, 'ru', 20700, 10000, FLAG_API_OK]],
  events: [
    [t, 0, 0, 600, 600, 1],
    [t + 600, 0, 0, 0, 765, 2],
  ],
  posts: [],
  ads: [],
  pageClicks: [],
  searches: [[t - 60, 'test deep dive', 0]],
};

describe('App UI smoke', () => {
  beforeEach(() => {
    clearDataCache();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/manifest.json')) {
          return new Response(JSON.stringify(mockManifest), { status: 200 });
        }
        if (url.endsWith('/years/2026.json')) {
          return new Response(JSON.stringify(mockChunk2026), { status: 200 });
        }
        return new Response('Not found', { status: 404 });
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders Wrapped Stories, switches to Deep Explorer, and opens Channel Drawer', async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText(/просмотров/i)).toBeInTheDocument();
    });

    // Switch to Deep Explorer
    fireEvent.click(screen.getByRole('button', { name: /^Deep Explorer$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Твоя анатомия YouTube/i)).toBeInTheDocument();
    });

    // Click channel to open Channel Drawer
    fireEvent.click(screen.getAllByText('Test Channel')[0]);
    await waitFor(() => {
      expect(screen.getByLabelText(/Карточка канала Test Channel/i)).toBeInTheDocument();
    });
  });
});
