import { useState } from 'react';
import { formatInt } from '../../lib/format';

interface WeeklyHourHeatmapProps {
  heatmap: number[][]; // 7 x 24
}

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

export function WeeklyHourHeatmap({ heatmap }: WeeklyHourHeatmapProps) {
  const [hover, setHover] = useState<{ w: number; h: number; count: number } | null>(null);

  let maxVal = 1;
  for (let w = 0; w < 7; w++) {
    for (let h = 0; h < 24; h++) {
      if (heatmap[w][h] > maxVal) maxVal = heatmap[w][h];
    }
  }

  const cellW = 24;
  const cellH = 22;
  const gap = 3;
  const leftPad = 28;
  const topPad = 20;
  const width = leftPad + 24 * (cellW + gap);
  const height = topPad + 7 * (cellH + gap) + 12;

  const cellColor = (v: number): string => {
    if (v === 0) return '#15151B';
    const t = v / maxVal;
    if (t < 0.25) return '#3B1D36';
    if (t < 0.5) return '#7E1D44';
    if (t < 0.75) return '#D9264E';
    return '#FF2E4C';
  };

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="min-w-[600px] w-full select-none">
          {/* Night zone marker 00:00 - 05:00 */}
          <rect
            x={leftPad - 2}
            y={topPad - 2}
            width={5 * (cellW + gap) + 1}
            height={7 * (cellH + gap) + 1}
            rx={6}
            fill="none"
            stroke="#8B5CF6"
            strokeDasharray="3 3"
            strokeOpacity={0.5}
          />
          {Array.from({ length: 24 }, (_, h) => (
            <text
              key={h}
              x={leftPad + h * (cellW + gap) + cellW / 2}
              y={12}
              textAnchor="middle"
              fill={h < 5 ? '#A78BFA' : '#71717A'}
              fontSize="9"
              fontFamily="JetBrains Mono, monospace"
            >
              {String(h).padStart(2, '0')}
            </text>
          ))}

          {WEEKDAYS.map((dayLbl, w) => (
            <g key={dayLbl}>
              <text
                x={0}
                y={topPad + w * (cellH + gap) + 14}
                fill="#A1A1AA"
                fontSize="10"
                fontFamily="JetBrains Mono, monospace"
              >
                {dayLbl}
              </text>
              {Array.from({ length: 24 }, (_, h) => {
                const count = heatmap[w][h];
                const isHover = hover?.w === w && hover?.h === h;
                return (
                  <rect
                    key={h}
                    x={leftPad + h * (cellW + gap)}
                    y={topPad + w * (cellH + gap)}
                    width={cellW}
                    height={cellH}
                    rx={4}
                    fill={cellColor(count)}
                    stroke={isHover ? '#FFFFFF' : 'transparent'}
                    strokeWidth={1.5}
                    onMouseEnter={() => setHover({ w, h, count })}
                    onMouseLeave={() => setHover(null)}
                  />
                );
              })}
            </g>
          ))}
        </svg>
      </div>
      <div className="flex items-center justify-between text-xs text-zinc-400">
        <span className="text-violet-400">Пунктиром выделена ночная зона 00:00–05:00</span>
        <span className="font-mono">
          {hover
            ? `${WEEKDAYS[hover.w]}, ${String(hover.h).padStart(2, '0')}:00 — ${formatInt(hover.count)} просм.`
            : 'Наведите на клетку'}
        </span>
      </div>
    </div>
  );
}
