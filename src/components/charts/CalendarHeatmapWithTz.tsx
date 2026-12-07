import { useMemo, useState } from 'react';
import { DailyBucket } from '../../analytics/timing';
import { TzInterval } from '../../data/types';
import { formatDateRu, formatHours, formatInt } from '../../lib/format';

interface CalendarHeatmapWithTzProps {
  year: number;
  dailyMap: Record<string, DailyBucket>;
  tzTimeline: TzInterval[];
  onSelectDay: (day: string) => void;
}

const TZ_KNOWN_COLORS: Record<number, string> = {
  300: '#F59E0B',
  180: '#06B6D4',
  120: '#8B5CF6',
  0: '#71717A',
};

const TZ_FALLBACK_PALETTE = ['#10B981', '#EC4899', '#F97316', '#3B82F6', '#EAB308'];

function getTzColor(offsetMin: number): string {
  if (offsetMin in TZ_KNOWN_COLORS) return TZ_KNOWN_COLORS[offsetMin];
  const idx = Math.abs(Math.round(offsetMin / 60)) % TZ_FALLBACK_PALETTE.length;
  return TZ_FALLBACK_PALETTE[idx];
}

function formatFallbackTzName(offsetMin: number): string {
  const h = offsetMin / 60;
  return h >= 0 ? `UTC+${h}` : `UTC${h}`;
}

function findTzDay(day: string, intervals: TzInterval[]): TzInterval | null {
  for (const iv of intervals) {
    if (day >= iv.fromDay && day <= iv.toDay) return iv;
  }
  return null;
}

export function CalendarHeatmapWithTz({
  year,
  dailyMap,
  tzTimeline,
  onSelectDay,
}: CalendarHeatmapWithTzProps) {
  const [hovered, setHovered] = useState<{
    day: string;
    views: number;
    smartSec: number;
    tzLabel: string;
    tzStatus: string;
  } | null>(null);

  const memoized = useMemo(() => {
    const start = new Date(Date.UTC(year, 0, 1));
    const end = new Date(Date.UTC(year, 11, 31));
    const startWeekday = (start.getUTCDay() + 6) % 7; // 0=Mon

    const cells: Array<{
      weekIdx: number;
      weekday: number;
      day: string;
      views: number;
      smartSec: number;
      offsetMin: number;
      tzLabel: string;
      tzStatus: string;
    }> = [];

    let maxV = 1;
    const cur = new Date(start);
    let idx = 0;
    while (cur <= end) {
      const dayStr = cur.toISOString().slice(0, 10);
      const bucket = dailyMap[dayStr];
      const iv = findTzDay(dayStr, tzTimeline);
      const views = bucket ? bucket.views : 0;
      if (views > maxV) maxV = views;
      const offsetPos = idx + startWeekday;
      cells.push({
        weekIdx: Math.floor(offsetPos / 7),
        weekday: offsetPos % 7,
        day: dayStr,
        views,
        smartSec: bucket ? bucket.smartSec : 0,
        offsetMin: bucket?.offsetMin ?? iv?.offsetMin ?? 120,
        tzLabel: bucket?.label ?? iv?.label ?? '—',
        tzStatus: bucket?.status ?? iv?.status ?? 'assumed',
      });
      cur.setUTCDate(cur.getUTCDate() + 1);
      idx += 1;
    }

    const weekCount = Math.ceil((idx + startWeekday) / 7);
    const weekBuckets = Array.from({ length: weekCount }, (_, w) =>
      cells.filter((c) => c.weekIdx === w),
    );
    const legendMap = new Map<number, string>();
    for (const c of cells) {
      if (!legendMap.has(c.offsetMin)) {
        legendMap.set(c.offsetMin, c.tzLabel !== '—' ? c.tzLabel : formatFallbackTzName(c.offsetMin));
      }
    }
    const legendItems = Array.from(legendMap.entries()).map(([offsetMin, label]) => ({
      offsetMin,
      label,
      color: getTzColor(offsetMin),
    }));

    return { weeks: weekBuckets, maxViews: maxV, legendItems };
  }, [year, dailyMap, tzTimeline]);

  const { weeks, maxViews, legendItems } = memoized;

  const cellSize = 13;
  const gap = 3;
  const step = cellSize + gap;
  const svgWidth = weeks.length * step + 28;
  const calHeight = 7 * step;
  const stripY = calHeight + 10;
  const svgHeight = stripY + 20;

  const getColor = (views: number): string => {
    if (views === 0) return '#18181F';
    const ratio = views / maxViews;
    if (ratio < 0.2) return '#4C1D2A';
    if (ratio < 0.45) return '#881337';
    if (ratio < 0.7) return '#E11D48';
    return '#FF2E4C';
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-mono font-semibold text-zinc-200">{year}</span>
          <span>Клик в любой день открывает поминутный таймлайн</span>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          {legendItems.map((item) => (
            <span key={item.offsetMin} className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-4 rounded-sm" style={{ backgroundColor: item.color }} /> {item.label}
            </span>
          ))}
          <span className="text-zinc-500">(сплошная = измерено трекером, пунктир = подтверждено/допущение)</span>
        </div>
      </div>

      <div className="overflow-x-auto pb-2">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="min-w-[780px] w-full select-none"
          role="img"
          aria-label={`Календарь активности и лента часовых поясов за ${year} год`}
        >
          {['Пн', '', 'Ср', '', 'Пт', '', 'Вс'].map((lbl, r) =>
            lbl ? (
              <text
                key={r}
                x={0}
                y={r * step + 10}
                fill="#71717A"
                fontSize="9"
                fontFamily="JetBrains Mono, monospace"
              >
                {lbl}
              </text>
            ) : null,
          )}

          {weeks.map((weekCells, wIdx) => {
            const x = 24 + wIdx * step;
            const rep = weekCells[Math.floor(weekCells.length / 2)] ?? weekCells[0];
            const tzColor = getTzColor(rep.offsetMin);
            const isMeasured = rep.tzStatus === 'measured';

            return (
              <g key={wIdx}>
                {weekCells.map((c) => (
                  <rect
                    key={c.day}
                    x={x}
                    y={c.weekday * step}
                    width={cellSize}
                    height={cellSize}
                    rx={2.5}
                    fill={getColor(c.views)}
                    stroke={hovered?.day === c.day ? '#FFFFFF' : 'transparent'}
                    strokeWidth={1.2}
                    className="cursor-pointer transition-opacity hover:opacity-90"
                    onClick={() => onSelectDay(c.day)}
                    onMouseEnter={() =>
                      setHovered({
                        day: c.day,
                        views: c.views,
                        smartSec: c.smartSec,
                        tzLabel: c.tzLabel,
                        tzStatus: c.tzStatus,
                      })
                    }
                    onMouseLeave={() => setHovered(null)}
                  />
                ))}
                {/* Timezone strip beneath week */}
                <rect
                  x={x}
                  y={stripY}
                  width={cellSize}
                  height={8}
                  rx={2}
                  fill={isMeasured ? tzColor : 'transparent'}
                  stroke={tzColor}
                  strokeWidth={isMeasured ? 0 : 1.5}
                  strokeDasharray={isMeasured ? undefined : '2.5 2'}
                  opacity={isMeasured ? 0.9 : 0.75}
                />
              </g>
            );
          })}
        </svg>
      </div>

      <div className="min-h-6 text-xs text-zinc-400">
        {hovered ? (
          <div className="flex flex-wrap items-center gap-3 font-mono">
            <span className="text-white font-semibold">{formatDateRu(hovered.day)}</span>
            <span>{formatInt(hovered.views)} видео</span>
            <span>· {formatHours(hovered.smartSec / 3600)} Smart</span>
            <span className="text-cyan-300">
              · {hovered.tzLabel} ({hovered.tzStatus === 'measured' ? 'измерено трекером' : hovered.tzStatus === 'user_reported' ? 'подтверждено' : 'допущение'})
            </span>
          </div>
        ) : (
          <span className="text-zinc-500">Наведите курсор на ячейку, чтобы увидеть статистику и часовой пояс дня.</span>
        )}
      </div>
    </div>
  );
}
