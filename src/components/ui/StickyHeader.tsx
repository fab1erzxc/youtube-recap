import { BarChart3, Check, Clock, Copy, Film, Globe, Music, Sparkles } from 'lucide-react';
import { useState } from 'react';
import {
  FilterState,
  Manifest,
  PlatformMode,
  ScopeMode,
  ShortsMode,
  TzMode,
  WatchMetricMode,
} from '../../data/types';

interface StickyHeaderProps {
  manifest: Manifest;
  filters: FilterState;
  mode: 'stories' | 'explorer';
  loadingScope: boolean;
  onFiltersChange: (next: FilterState) => void;
  onModeChange: (mode: 'stories' | 'explorer') => void;
  onCopyDossier: () => void;
}

export function StickyHeader({
  manifest,
  filters,
  mode,
  loadingScope,
  onFiltersChange,
  onModeChange,
  onCopyDossier,
}: StickyHeaderProps) {
  const [copied, setCopied] = useState(false);
  const yearsDesc = [...manifest.years].sort((a, b) => b.year - a.year);

  const setScope = (scope: ScopeMode) => onFiltersChange({ ...filters, scope });
  const setTzMode = (tzMode: TzMode) => onFiltersChange({ ...filters, tzMode });
  const setShortsMode = (shortsMode: ShortsMode) => onFiltersChange({ ...filters, shortsMode });
  const setPlatformMode = (platformMode: PlatformMode) => onFiltersChange({ ...filters, platformMode });
  const setWatchMetricMode = (watchMetricMode: WatchMetricMode) =>
    onFiltersChange({ ...filters, watchMetricMode });

  const handleCopy = () => {
    onCopyDossier();
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-[#09090B]/90 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl flex-col gap-2.5 px-4 py-3 sm:px-6">
        {/* Top row: Brand + Year Switcher + Mode Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FF2E4C] text-white shadow-lg shadow-[#FF2E4C]/25">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <div className="font-display text-sm font-bold tracking-tight text-white sm:text-base">
                YouTube Recap <span className="text-zinc-500">2020–2026</span>
              </div>
              <div className="text-[11px] text-zinc-400">
                Obsidian Studio · {manifest.hasApiEnrichment ? 'API v3 + TZ Timeline' : 'Takeout-режим'}
              </div>
            </div>
          </div>

          {/* Year pills */}
          <nav aria-label="Выбор года" className="flex flex-wrap items-center gap-1 rounded-xl bg-[#121217] p-1 border border-zinc-800/80">
            {yearsDesc.map((ym) => {
              const active = filters.scope === ym.year;
              return (
                <button
                  key={ym.year}
                  type="button"
                  onClick={() => setScope(ym.year)}
                  className={`relative rounded-lg px-2.5 py-1 font-mono text-xs font-medium transition ${
                    active
                      ? 'bg-[#FF2E4C] text-white shadow-sm'
                      : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100'
                  }`}
                >
                  {ym.year}
                  {ym.partial && (
                    <span
                      title="Неполный год"
                      className={`ml-1 text-[9px] ${active ? 'text-white/80' : 'text-amber-400'}`}
                    >
                      *
                    </span>
                  )}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                filters.scope === 'all'
                  ? 'bg-[#FF2E4C] text-white shadow-sm'
                  : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100'
              }`}
            >
              За всё время
            </button>
          </nav>

          {/* Mode switch + LLM Copy */}
          <div className="flex items-center gap-2">
            <div className="flex rounded-xl border border-zinc-800/80 bg-[#121217] p-1">
              <button
                type="button"
                onClick={() => onModeChange('stories')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition ${
                  mode === 'stories'
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <Film className="h-3.5 w-3.5" />
                Wrapped Stories
              </button>
              <button
                type="button"
                onClick={() => onModeChange('explorer')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition ${
                  mode === 'explorer'
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5" />
                Deep Explorer
              </button>
            </div>

            <button
              type="button"
              onClick={handleCopy}
              title="Скопировать компактное досье для ChatGPT / Claude / DeepSeek"
              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-[#121217] px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-white"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Скопировано!' : 'Досье для LLM'}
            </button>
          </div>
        </div>

        {/* Second row: Cross-cutting filters */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Shorts filter */}
          <div className="inline-flex items-center gap-1 rounded-lg border border-zinc-800/80 bg-[#121217] px-2 py-1">
            <span className="text-zinc-500">Shorts:</span>
            {([
              ['all', 'Все'],
              ['exclude', 'Без'],
              ['only', 'Только'],
            ] as const).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setShortsMode(val)}
                className={`rounded px-1.5 py-0.5 transition ${
                  filters.shortsMode === val ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Timezone filter */}
          <div className="inline-flex items-center gap-1 rounded-lg border border-zinc-800/80 bg-[#121217] px-2 py-1">
            <Globe className="h-3.5 w-3.5 text-cyan-400" />
            <select
              aria-label="Режим часового пояса"
              value={filters.tzMode}
              onChange={(e) => setTzMode(e.target.value as TzMode)}
              className="bg-transparent text-xs text-zinc-200 focus:outline-none"
            >
              <option value="measured" className="bg-[#121217]">Динамический таймлайн TZ</option>
              <option value="fixed:+5" className="bg-[#121217]">Фикс: UTC+5</option>
              <option value="fixed:+3" className="bg-[#121217]">Фикс: UTC+3</option>
              <option value="fixed:+2" className="bg-[#121217]">Фикс: UTC+2</option>
              <option value="fixed:UTC" className="bg-[#121217]">Фикс: UTC (+0)</option>
            </select>
          </div>

          {/* Watch hours mode */}
          <div className="inline-flex items-center gap-1 rounded-lg border border-zinc-800/80 bg-[#121217] px-2 py-1">
            <Clock className="h-3.5 w-3.5 text-amber-400" />
            {([
              ['smart', 'Smart ч'],
              ['raw', 'Raw ч'],
            ] as const).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setWatchMetricMode(val)}
                className={`rounded px-1.5 py-0.5 transition ${
                  filters.watchMetricMode === val ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Platform filter */}
          <div className="inline-flex items-center gap-1 rounded-lg border border-zinc-800/80 bg-[#121217] px-2 py-1">
            <Music className="h-3.5 w-3.5 text-pink-400" />
            {([
              ['all', 'Все'],
              ['youtube', 'YouTube'],
              ['music', 'Music'],
            ] as const).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setPlatformMode(val)}
                className={`rounded px-1.5 py-0.5 transition ${
                  filters.platformMode === val ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {loadingScope && (
            <span className="ml-auto font-mono text-[11px] text-amber-400 animate-pulse">
              Загрузка чанков…
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
