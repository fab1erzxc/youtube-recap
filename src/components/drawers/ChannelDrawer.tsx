import { ExternalLink, Search, X } from 'lucide-react';
import { useEscapeKey } from '../../lib/useEscapeKey';
import { ChannelSummary } from '../../analytics/channels';
import { NormalizedEvent, NormalizedSearch } from '../../analytics/normalize';
import { formatDateRu, formatDuration, formatHours, formatInt, formatPct } from '../../lib/format';

interface ChannelDrawerProps {
  channel: ChannelSummary | null;
  events: NormalizedEvent[];
  searches: NormalizedSearch[];
  onClose: () => void;
}

export function ChannelDrawer({ channel, events, searches, onClose }: ChannelDrawerProps) {
  useEscapeKey(Boolean(channel), onClose);

  if (!channel) return null;

  const chEvents = events.filter((e) => e.channelId === channel.channelId);
  const videoStats = new Map<
    string,
    { videoId: string; title: string; views: number; smartSec: number; durationSec: number | null }
  >();
  for (const e of chEvents) {
    const cur = videoStats.get(e.videoId);
    if (cur) {
      cur.views += 1;
      cur.smartSec += e.estWatchSec;
    } else {
      videoStats.set(e.videoId, {
        videoId: e.videoId,
        title: e.title ?? e.videoId,
        views: 1,
        smartSec: e.estWatchSec,
        durationSec: e.durationSec,
      });
    }
  }
  const topVideos = Array.from(videoStats.values())
    .sort((a, b) => b.views - a.views || b.smartSec - a.smartSec)
    .slice(0, 20);

  const needle = channel.title.toLowerCase();
  const matchingSearches = needle.length >= 3
    ? searches.filter((s) => s.queryNorm.includes(needle))
    : [];

  const allYears = [2020, 2021, 2022, 2023, 2024, 2025, 2026];
  const maxYearViews = Math.max(1, ...allYears.map((y) => channel.yearlyViews[y] ?? 0));

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`Карточка канала ${channel.title}`}
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-2xl flex-col border-l border-zinc-800 bg-[#0D0D11] shadow-2xl"
      >
        <div className="flex items-start justify-between border-b border-zinc-800 p-5">
          <div className="flex items-center gap-4">
            {channel.avatarUrl ? (
              <img
                src={channel.avatarUrl}
                alt={channel.title}
                referrerPolicy="no-referrer"
                className="h-14 w-14 rounded-full border border-zinc-700 object-cover"
              />
            ) : (
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-zinc-800 font-display text-xl font-bold text-zinc-300">
                {channel.title.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-xl font-bold text-white">{channel.title}</h2>
                <a
                  href={`https://www.youtube.com/channel/${channel.channelId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-zinc-400 hover:text-[#FF2E4C]"
                >
                  <ExternalLink className="h-4 w-4" />
                </a>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                <span
                  className={`rounded-full px-2 py-0.5 font-medium ${
                    channel.isSubscribed
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-zinc-800 text-zinc-300'
                  }`}
                >
                  {channel.isSubscribed ? 'В подписках' : 'Без подписки'}
                </span>
                {channel.subscriberCount !== null && (
                  <span>{formatInt(channel.subscriberCount)} подп.</span>
                )}
                {channel.country && <span>· {channel.country}</span>}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть карточку канала"
            className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* Summary pills */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-zinc-800 bg-[#14141A] p-3">
              <div className="text-[11px] text-zinc-400">Просмотры</div>
              <div className="mt-1 font-display text-xl font-bold text-white tabular-nums">
                {formatInt(channel.views)}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-[#14141A] p-3">
              <div className="text-[11px] text-zinc-400">Smart Hours</div>
              <div className="mt-1 font-display text-xl font-bold text-amber-400 tabular-nums">
                {formatHours(channel.smartHours)}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-[#14141A] p-3">
              <div className="text-[11px] text-zinc-400">Уник. видео</div>
              <div className="mt-1 font-display text-xl font-bold text-white tabular-nums">
                {formatInt(channel.uniqueVideos)}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-[#14141A] p-3">
              <div className="text-[11px] text-zinc-400">Доля</div>
              <div className="mt-1 font-display text-xl font-bold text-cyan-400 tabular-nums">
                {formatPct(channel.sharePct)}
              </div>
            </div>
          </div>

          {/* 2020-2026 career */}
          <div className="rounded-2xl border border-zinc-800 bg-[#14141A] p-4">
            <div className="text-xs font-medium text-zinc-300">Карьера канала (2020–2026)</div>
            <div className="mt-4 grid grid-cols-7 gap-2 items-end h-28">
              {allYears.map((yr) => {
                const cnt = channel.yearlyViews[yr] ?? 0;
                const hPct = Math.round((cnt / maxYearViews) * 100);
                return (
                  <div key={yr} className="flex flex-col items-center gap-1 h-full justify-end">
                    <span className="font-mono text-[10px] text-zinc-400 tabular-nums">
                      {cnt > 0 ? cnt : ''}
                    </span>
                    <div
                      className={`w-full rounded-t-md transition-all ${
                        cnt > 0 ? 'bg-[#FF2E4C]' : 'bg-zinc-800/50'
                      }`}
                      style={{ height: `${Math.max(4, hPct)}%` }}
                    />
                    <span className="font-mono text-[10px] text-zinc-500">{yr}</span>
                  </div>
                );
              })}
            </div>
            <div className="mt-3 flex justify-between text-[11px] text-zinc-500">
              <span>Первый просмотр: {formatDateRu(new Date(channel.firstWatchSec * 1000).toISOString().slice(0, 10))}</span>
              <span>Последний: {formatDateRu(new Date(channel.lastWatchSec * 1000).toISOString().slice(0, 10))}</span>
            </div>
          </div>

          {matchingSearches.length > 0 && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-3 text-xs text-amber-200">
              <Search className="h-4 w-4 shrink-0 text-amber-400" />
              <span>
                Канал упоминался в твоих поисках <strong>{matchingSearches.length}</strong> раз(а) —{' '}
                доля от всех поисков периода:{' '}
                <strong>{searches.length > 0 ? formatPct(matchingSearches.length / searches.length, 2) : '0%'}</strong>.
              </span>
            </div>
          )}

          {/* Top watched videos on channel */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Топ видео канала в этом периоде ({topVideos.length})
            </h3>
            <div className="mt-2.5 space-y-2">
              {topVideos.map((v) => (
                <div
                  key={v.videoId}
                  className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-[#14141A] px-3.5 py-2.5 text-xs"
                >
                  <a
                    href={`https://www.youtube.com/watch?v=${v.videoId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="truncate font-medium text-zinc-200 hover:text-[#FF2E4C]"
                  >
                    {v.title}
                  </a>
                  <div className="shrink-0 font-mono text-zinc-400 tabular-nums">
                    {v.views}× · {formatDuration(v.smartSec)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
