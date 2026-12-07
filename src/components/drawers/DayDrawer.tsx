import { Clock, ExternalLink, Search, X } from 'lucide-react';
import { useEscapeKey } from '../../lib/useEscapeKey';
import { NormalizedEvent, NormalizedPost, NormalizedSearch } from '../../analytics/normalize';
import { formatDateRu, formatDuration, formatHours } from '../../lib/format';
import { formatOffset } from '../../lib/tz';

interface DayDrawerProps {
  day: string | null;
  events: NormalizedEvent[];
  searches: NormalizedSearch[];
  posts: NormalizedPost[];
  onClose: () => void;
  onSelectChannel: (channelId: string) => void;
}

const CONF_LABEL: Record<number, string> = {
  0: 'Превью / 0с',
  1: 'В сессии',
  2: 'Модель конца сессии',
  3: 'Скип <10с',
  4: 'Удалено / нет длит.',
};

export function DayDrawer({
  day,
  events,
  searches,
  posts,
  onClose,
  onSelectChannel,
}: DayDrawerProps) {
  useEscapeKey(Boolean(day), onClose);

  if (!day) return null;

  const dayEvents = events.filter((e) => e.local.dayStr === day);
  const daySearches = searches.filter((s) => s.local.dayStr === day);
  const dayPosts = posts.filter((p) => p.local.dayStr === day);

  type TimelineItem =
    | { kind: 'video'; ts: number; ev: NormalizedEvent }
    | { kind: 'search'; ts: number; s: NormalizedSearch }
    | { kind: 'post'; ts: number; p: NormalizedPost };

  const merged: TimelineItem[] = [
    ...dayEvents.map((ev) => ({ kind: 'video' as const, ts: ev.tsUtcSec, ev })),
    ...daySearches.map((s) => ({ kind: 'search' as const, ts: s.tsUtcSec, s })),
    ...dayPosts.map((p) => ({ kind: 'post' as const, ts: p.tsUtcSec, p })),
  ].sort((a, b) => a.ts - b.ts);

  const totalSmartSec = dayEvents.reduce((acc, e) => acc + e.estWatchSec, 0);
  const tzInfo = dayEvents[0]?.local;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`Таймлайн дня ${day}`}
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-2xl flex-col border-l border-zinc-800 bg-[#0D0D11] shadow-2xl"
      >
        <div className="flex items-start justify-between border-b border-zinc-800 p-5">
          <div>
            <div className="font-mono text-xs uppercase tracking-wider text-[#FF2E4C]">
              Таймлайн дня
            </div>
            <h2 className="mt-1 font-display text-2xl font-bold text-white">{formatDateRu(day)}</h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-zinc-400">
              <span>{dayEvents.length} видео</span>
              <span>·</span>
              <span>{formatHours(totalSmartSec / 3600)} Smart</span>
              <span>·</span>
              <span>{daySearches.length} поисков</span>
              {tzInfo && (
                <>
                  <span>·</span>
                  <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-cyan-300">
                    UTC{formatOffset(tzInfo.offsetMin)} ({tzInfo.label})
                  </span>
                </>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть панель дня"
            className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
          {merged.length === 0 && (
            <div className="py-12 text-center text-sm text-zinc-500">
              Нет событий за выбранный день при текущих фильтрах.
            </div>
          )}
          {merged.map((item, idx) => {
            if (item.kind === 'search') {
              const hh = String(item.s.local.hour).padStart(2, '0');
              const mm = String(item.s.local.minute).padStart(2, '0');
              return (
                <div
                  key={`s-${idx}`}
                  className="flex items-center gap-3 rounded-xl border border-amber-500/20 bg-amber-500/5 px-3.5 py-2.5 text-xs"
                >
                  <span className="font-mono text-amber-400 tabular-nums">{hh}:{mm}</span>
                  <Search className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span className="text-amber-100">
                    Поиск: <strong className="font-semibold">«{item.s.queryRaw}»</strong>
                  </span>
                </div>
              );
            }

            if (item.kind === 'post') {
              const hh = String(item.p.local.hour).padStart(2, '0');
              const mm = String(item.p.local.minute).padStart(2, '0');
              return (
                <div
                  key={`p-${idx}`}
                  className="flex items-start gap-3 rounded-xl border border-violet-500/20 bg-violet-500/5 px-3.5 py-2.5 text-xs"
                >
                  <span className="font-mono text-violet-400 tabular-nums">{hh}:{mm}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-violet-300">Пост сообщества · {item.p.channelTitle ?? 'Канал'}</div>
                    <div className="truncate text-zinc-400">{item.p.snippet}</div>
                  </div>
                </div>
              );
            }

            const ev = item.ev;
            const hh = String(ev.local.hour).padStart(2, '0');
            const mm = String(ev.local.minute).padStart(2, '0');
            return (
              <div
                key={`v-${ev.id}-${idx}`}
                className="flex items-start justify-between gap-3 rounded-xl border border-zinc-800/90 bg-[#14141A] px-3.5 py-2.5"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span className="mt-0.5 font-mono text-xs text-zinc-400 tabular-nums">
                    {hh}:{mm}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {ev.unavailable ? (
                        <span className="text-sm italic text-zinc-500">Удалённое / скрытое видео ({ev.videoId})</span>
                      ) : (
                        <a
                          href={`https://www.youtube.com/watch?v=${ev.videoId}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-sm font-medium text-zinc-100 hover:text-[#FF2E4C]"
                        >
                          <span className="truncate max-w-[360px]">{ev.title ?? ev.videoId}</span>
                          <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                        </a>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                      {ev.channelId && ev.channelTitle ? (
                        <button
                          type="button"
                          onClick={() => onSelectChannel(ev.channelId!)}
                          className="text-zinc-300 hover:text-white hover:underline"
                        >
                          {ev.channelTitle}
                        </button>
                      ) : (
                        <span>Без канала</span>
                      )}
                      {ev.isShort && (
                        <span className="rounded bg-[#FF2E4C]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#FF2E4C]">
                          Short
                        </span>
                      )}
                      {ev.isMusic && (
                        <span className="rounded bg-pink-500/15 px-1.5 py-0.5 text-[10px] font-medium text-pink-300">
                          Music
                        </span>
                      )}
                      <span className="text-zinc-500">· {CONF_LABEL[ev.confidence] ?? '—'}</span>
                    </div>
                  </div>
                </div>
                <div className="shrink-0 text-right font-mono text-xs tabular-nums">
                  <div className="inline-flex items-center gap-1 text-emerald-400">
                    <Clock className="h-3 w-3" />
                    {formatDuration(ev.estWatchSec)}
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    из {formatDuration(ev.durationSec)}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </aside>
    </div>
  );
}
