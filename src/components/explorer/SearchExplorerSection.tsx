import MiniSearch from 'minisearch';
import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { NormalizedSearch } from '../../analytics/normalize';
import { SearchStats } from '../../analytics/search';
import { formatDateRu, formatDuration, formatInt, formatPct } from '../../lib/format';

interface SearchExplorerSectionProps {
  searches: NormalizedSearch[];
  stats: SearchStats;
  onSelectDay: (day: string) => void;
}

export function SearchExplorerSection({
  searches,
  stats,
  onSelectDay,
}: SearchExplorerSectionProps) {
  const [query, setQuery] = useState('');

  const miniIndex = useMemo(() => {
    const ms = new MiniSearch<{ id: number; query: string; day: string }>({
      fields: ['query'],
      storeFields: ['query', 'day'],
      searchOptions: { prefix: true, fuzzy: 0.2 },
    });
    const docs = searches.map((s, idx) => ({
      id: idx,
      query: s.queryRaw,
      day: s.local.dayStr,
    }));
    ms.addAll(docs);
    return ms;
  }, [searches]);

  const searchHits = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return [];
    return miniIndex.search(trimmed).slice(0, 30);
  }, [miniIndex, query]);

  return (
    <div className="space-y-6">
      {/* KPI row */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-zinc-800 bg-[#121217] p-4">
          <div className="text-xs text-zinc-400">Очищенных поисков</div>
          <div className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
            {formatInt(stats.totalSearches)}
          </div>
          <div className="text-[11px] text-zinc-500">Уник.: {formatInt(stats.uniqueNormQueries)}</div>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-[#121217] p-4">
          <div className="text-xs text-zinc-400">Конверсия за ≤15 мин</div>
          <div className="mt-1 font-display text-2xl font-bold text-cyan-400 tabular-nums">
            {formatPct(stats.conversionRate15m)}
          </div>
          <div className="text-[11px] text-zinc-500">Релевантная: {formatPct(stats.relevantConversionRate)}</div>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-[#121217] p-4">
          <div className="text-xs text-zinc-400">Сессии с поиска</div>
          <div className="mt-1 font-display text-2xl font-bold text-amber-400 tabular-nums">
            {formatPct(stats.intentShareOfSessions)}
          </div>
          <div className="text-[11px] text-zinc-500">Против ленты рекомендаций</div>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-[#121217] p-4">
          <div className="text-xs text-zinc-400">YouTube Music поиски</div>
          <div className="mt-1 font-display text-2xl font-bold text-pink-400 tabular-nums">
            {formatInt(stats.musicSearches)}
          </div>
          <div className="text-[11px] text-zinc-500">Тупиков (3+ без клика): {stats.deadEnds.length}</div>
        </div>
      </div>

      {/* Live MiniSearch across user queries */}
      <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-4 space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Живой поиск по своим ${formatInt(stats.totalSearches)} запросам...`}
            className="w-full rounded-xl border border-zinc-800 bg-[#0D0D11] py-2 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
          />
        </div>
        {query.trim() && (
          <div className="max-h-52 overflow-y-auto space-y-1.5">
            {searchHits.map((hit) => (
              <button
                key={hit.id}
                type="button"
                onClick={() => onSelectDay(String(hit.day))}
                className="flex w-full items-center justify-between rounded-lg bg-[#0D0D11] px-3 py-1.5 text-xs hover:bg-zinc-900"
              >
                <span className="text-zinc-200">{String(hit.query)}</span>
                <span className="font-mono text-zinc-500">{formatDateRu(String(hit.day))}</span>
              </button>
            ))}
            {searchHits.length === 0 && (
              <div className="text-xs text-zinc-500">Совпадений не найдено.</div>
            )}
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Top repeated queries */}
        <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-4 space-y-2.5">
          <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Одержимости поиска (Топ повторов)
          </div>
          <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
            {stats.topQueries.slice(0, 20).map((q) => (
              <div key={q.queryNorm} className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-zinc-200">{q.displayQuery}</span>
                <span className="font-mono text-amber-400 shrink-0">{q.count}×</span>
              </div>
            ))}
          </div>
        </div>

        {/* Dead ends */}
        <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-4 space-y-2.5">
          <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Поисковые тупики (≥3 без клика)
          </div>
          <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
            {stats.deadEnds.map((q) => (
              <div key={q.queryNorm} className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-zinc-300">{q.displayQuery}</span>
                <span className="font-mono text-[#FF2E4C] shrink-0">{q.count}×</span>
              </div>
            ))}
            {stats.deadEnds.length === 0 && (
              <div className="text-xs text-zinc-500">В этом срезе тупиковых запросов нет.</div>
            )}
          </div>
        </div>

        {/* Rabbit Holes */}
        <div className="rounded-2xl border border-zinc-800 bg-[#121217] p-4 space-y-2.5">
          <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Кроличьи норы (цепочки 3+ видео)
          </div>
          <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
            {stats.rabbitHoles.slice(0, 12).map((rh, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onSelectDay(rh.dayStr)}
                className="w-full rounded-xl border border-zinc-800/80 bg-[#0D0D11] p-2.5 text-left text-xs transition hover:border-cyan-500/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-cyan-300 truncate">«{rh.queryRaw}»</span>
                  <span className="font-mono text-amber-400 shrink-0">
                    {rh.chainLength} видео · {formatDuration(rh.totalSmartSec)}
                  </span>
                </div>
                <div className="mt-1 truncate text-zinc-400">{rh.firstVideoTitle}</div>
              </button>
            ))}
            {stats.rabbitHoles.length === 0 && (
              <div className="text-xs text-zinc-500">Нет цепочек длиной 3+ видео в выбранном фильтре.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
