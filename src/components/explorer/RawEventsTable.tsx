import { Download, Search } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { NormalizedEvent } from '../../analytics/normalize';
import { formatDuration, formatInt } from '../../lib/format';
import { formatOffset } from '../../lib/tz';

interface RawEventsTableProps {
  events: NormalizedEvent[];
  onSelectChannel: (channelId: string) => void;
  onSelectDay: (day: string) => void;
}

const ROW_HEIGHT = 44;
const VIEWPORT_ROWS = 14;

export function RawEventsTable({
  events,
  onSelectChannel,
  onSelectDay,
}: RawEventsTableProps) {
  const [query, setQuery] = useState('');
  const [confFilter, setConfFilter] = useState<string>('all');
  const [scrollTop, setScrollTop] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out: NormalizedEvent[] = [];
    // Show newest first
    for (let i = events.length - 1; i >= 0; i--) {
      const ev = events[i];
      if (confFilter !== 'all' && String(ev.confidence) !== confFilter) continue;
      if (q) {
        const hay = `${ev.title ?? ''} ${ev.channelTitle ?? ''} ${ev.videoId} ${ev.local.dayStr}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      out.push(ev);
    }
    return out;
  }, [events, query, confFilter]);

  const totalHeight = filtered.length * ROW_HEIGHT;
  const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 3);
  const endIdx = Math.min(filtered.length, startIdx + VIEWPORT_ROWS + 8);
  const visibleSlice = filtered.slice(startIdx, endIdx);

  const exportCsv = () => {
    const header = ['ts_utc', 'local_day', 'tz_offset', 'video_id', 'title', 'channel_id', 'channel', 'duration_sec', 'est_watch_sec', 'platform', 'is_short', 'unavailable'];
    const lines = [header.join(',')];
    const esc = (v: string | number | null | undefined) => {
      if (v === null || v === undefined) return '';
      const s = String(v).replace(/"/g, '""');
      return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s}"` : s;
    };
    for (const ev of filtered.slice(0, 50000)) {
      lines.push(
        [
          new Date(ev.tsUtcSec * 1000).toISOString(),
          ev.local.dayStr,
          formatOffset(ev.local.offsetMin),
          ev.videoId,
          ev.title ?? '',
          ev.channelId ?? '',
          ev.channelTitle ?? '',
          ev.durationSec ?? '',
          ev.estWatchSec,
          ev.isMusic ? 'music' : 'youtube',
          ev.isShort ? 1 : 0,
          ev.unavailable ? 1 : 0,
        ]
          .map(esc)
          .join(','),
      );
    }
    const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `youtube-recap-events-${filtered.length}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setScrollTop(0);
                if (scrollRef.current) scrollRef.current.scrollTop = 0;
              }}
              placeholder="Поиск по названию видео, каналу, ID или дате (YYYY-MM-DD)..."
              className="w-full rounded-xl border border-zinc-800 bg-[#0D0D11] py-2 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-[#FF2E4C] focus:outline-none"
            />
          </div>
          <select
            aria-label="Фильтр уверенности просмотра"
            value={confFilter}
            onChange={(e) => {
              setConfFilter(e.target.value);
              setScrollTop(0);
              if (scrollRef.current) scrollRef.current.scrollTop = 0;
            }}
            className="rounded-xl border border-zinc-800 bg-[#0D0D11] px-3 py-2 text-xs text-zinc-300 focus:outline-none"
          >
            <option value="all">Все типы оценки</option>
            <option value="1">В сессии (точные)</option>
            <option value="2">Конец сессии (модель)</option>
            <option value="3">Скип &lt;10с (обнулено)</option>
            <option value="4">Удалённые / нет длит.</option>
          </select>
        </div>

        <div className="flex items-center gap-3">
          <span className="font-mono text-xs text-zinc-400 tabular-nums">
            Найдено: {formatInt(filtered.length)}
          </span>
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-[#0D0D11]">
        <div className="grid grid-cols-12 gap-2 border-b border-zinc-800 bg-[#14141B] px-4 py-2.5 font-mono text-[11px] uppercase tracking-wider text-zinc-400">
          <div className="col-span-2">Лок. время</div>
          <div className="col-span-5">Видео</div>
          <div className="col-span-3">Канал</div>
          <div className="col-span-2 text-right">Smart / Длит.</div>
        </div>
        <div
          ref={scrollRef}
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
          style={{ height: `${VIEWPORT_ROWS * ROW_HEIGHT}px` }}
          className="overflow-y-auto"
        >
          <div style={{ height: `${totalHeight}px`, position: 'relative' }}>
            {visibleSlice.map((ev, offset) => {
              const rowIdx = startIdx + offset;
              const hh = String(ev.local.hour).padStart(2, '0');
              const mm = String(ev.local.minute).padStart(2, '0');
              return (
                <div
                  key={`${ev.id}-${rowIdx}`}
                  style={{
                    position: 'absolute',
                    top: `${rowIdx * ROW_HEIGHT}px`,
                    left: 0,
                    right: 0,
                    height: `${ROW_HEIGHT}px`,
                  }}
                  className="grid grid-cols-12 items-center gap-2 border-b border-zinc-900 px-4 text-xs hover:bg-zinc-900/50"
                >
                  <button
                    type="button"
                    onClick={() => onSelectDay(ev.local.dayStr)}
                    className="col-span-2 text-left font-mono text-[11px] text-zinc-400 hover:text-cyan-300 tabular-nums"
                  >
                    {ev.local.dayStr} {hh}:{mm}
                  </button>
                  <div className="col-span-5 truncate text-zinc-200">
                    {ev.unavailable ? (
                      <span className="italic text-zinc-500">Удалено ({ev.videoId})</span>
                    ) : (
                      ev.title ?? ev.videoId
                    )}
                  </div>
                  <div className="col-span-3 truncate">
                    {ev.channelId && ev.channelTitle ? (
                      <button
                        type="button"
                        onClick={() => onSelectChannel(ev.channelId!)}
                        className="truncate text-zinc-400 hover:text-white hover:underline"
                      >
                        {ev.channelTitle}
                      </button>
                    ) : (
                      <span className="text-zinc-600">—</span>
                    )}
                  </div>
                  <div className="col-span-2 text-right font-mono text-[11px] tabular-nums">
                    <span className="text-emerald-400">{formatDuration(ev.estWatchSec)}</span>
                    <span className="text-zinc-600"> / {formatDuration(ev.durationSec)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
