import { useEffect, useMemo, useState } from 'react';
import { buildLlmDossierMarkdown, computeRecapReport } from './analytics';
import { ChannelSummary } from './analytics/channels';
import { ChannelDrawer } from './components/drawers/ChannelDrawer';
import { DayDrawer } from './components/drawers/DayDrawer';
import { DeepExplorer } from './components/explorer/DeepExplorer';
import { WrappedStories } from './components/stories/WrappedStories';
import { StickyHeader } from './components/ui/StickyHeader';
import { fetchAiInsights, fetchManifest, fetchYears } from './data/load';
import { AiInsightsPayload, FilterState, Manifest, YearChunk } from './data/types';

export default function App() {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [chunks, setChunks] = useState<Map<number, YearChunk>>(new Map());
  const [aiInsights, setAiInsights] = useState<AiInsightsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingScope, setLoadingScope] = useState(true);

  const [mode, setMode] = useState<'stories' | 'explorer'>('stories');
  const [sessionGapSec, setSessionGapSec] = useState<number>(2700);
  const [filters, setFilters] = useState<FilterState>({
    scope: 2026,
    tzMode: 'measured',
    shortsMode: 'all',
    platformMode: 'all',
    watchMetricMode: 'smart',
  });

  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [m, ai] = await Promise.all([fetchManifest(), fetchAiInsights()]);
        if (!active) return;
        setManifest(m);
        setAiInsights(ai);
        const defaultYear = m.years.some((y) => y.year === 2026)
          ? 2026
          : m.years[m.years.length - 1]?.year ?? 'all';
        setFilters((prev) => ({ ...prev, scope: defaultYear }));
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Ошибка загрузки данных');
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Load selected year chunk first for fast first paint, then prefetch sibling years for multi-year comparisons
  useEffect(() => {
    if (!manifest) return;
    let active = true;
    const allYears = manifest.years.map((y) => y.year);
    const missing = allYears.filter((y) => !chunks.has(y));
    if (missing.length === 0) {
      setLoadingScope(false);
      return;
    }

    setLoadingScope(true);
    const primaryYears =
      typeof filters.scope === 'number' && !chunks.has(filters.scope)
        ? [filters.scope]
        : missing;

    (async () => {
      try {
        const primaryMap = await fetchYears(primaryYears);
        if (!active) return;
        setChunks((prev) => {
          const next = new Map(prev);
          for (const [y, c] of primaryMap.entries()) next.set(y, c);
          return next;
        });
        setLoadingScope(false);

        const remaining = missing.filter((y) => !primaryMap.has(y));
        if (remaining.length > 0) {
          const restMap = await fetchYears(remaining);
          if (!active) return;
          setChunks((prev) => {
            const next = new Map(prev);
            for (const [y, c] of restMap.entries()) next.set(y, c);
            return next;
          });
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Ошибка загрузки годовых чанков');
          setLoadingScope(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [manifest, filters.scope, chunks]);

  const report = useMemo(() => {
    if (!manifest) return null;
    if (typeof filters.scope === 'number' && !chunks.has(filters.scope)) return null;
    return computeRecapReport(manifest, chunks, filters, sessionGapSec);
  }, [manifest, chunks, filters, sessionGapSec]);

  const selectedChannel: ChannelSummary | null = useMemo(() => {
    if (!report || !selectedChannelId) return null;
    return report.channels.channels.find((c) => c.channelId === selectedChannelId) ?? null;
  }, [report, selectedChannelId]);

  const handleCopyDossier = () => {
    if (!report) return;
    const md = buildLlmDossierMarkdown(report);
    void navigator.clipboard?.writeText(md);
  };

  if (error) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#09090B] p-6 text-center text-zinc-200">
        <div className="max-w-md rounded-2xl border border-[#FF2E4C]/40 bg-[#121217] p-6 space-y-3">
          <h1 className="font-display text-xl font-bold text-white">Данные ещё не собраны</h1>
          <p className="text-xs text-zinc-400">{error}</p>
          <p className="font-mono text-xs text-amber-400">Запустите `pnpm recap` в терминале.</p>
        </div>
      </main>
    );
  }

  if (!manifest || !report) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#09090B] text-zinc-400">
        <div className="font-mono text-sm animate-pulse">Загрузка YouTube Recap…</div>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100">
      <StickyHeader
        manifest={manifest}
        filters={filters}
        mode={mode}
        loadingScope={loadingScope}
        onFiltersChange={setFilters}
        onModeChange={setMode}
        onCopyDossier={handleCopyDossier}
      />

      <main>
        {mode === 'stories' ? (
          <WrappedStories
            report={report}
            manifest={manifest}
            aiInsights={aiInsights}
            onSelectChannel={(cid) => setSelectedChannelId(cid)}
            onSelectDay={(d) => setSelectedDay(d)}
            onSwitchToExplorer={() => setMode('explorer')}
          />
        ) : (
          <DeepExplorer
            report={report}
            manifest={manifest}
            aiInsights={aiInsights}
            sessionGapSec={sessionGapSec}
            onSessionGapChange={setSessionGapSec}
            onSelectChannel={(cid) => setSelectedChannelId(cid)}
            onSelectDay={(d) => setSelectedDay(d)}
            onCopyDossier={handleCopyDossier}
          />
        )}
      </main>

      <DayDrawer
        day={selectedDay}
        events={report.view.events}
        searches={report.view.searches}
        posts={report.view.posts}
        onClose={() => setSelectedDay(null)}
        onSelectChannel={(cid) => {
          setSelectedDay(null);
          setSelectedChannelId(cid);
        }}
      />

      <ChannelDrawer
        channel={selectedChannel}
        events={report.view.events}
        searches={report.view.searches}
        onClose={() => setSelectedChannelId(null)}
      />
    </div>
  );
}
