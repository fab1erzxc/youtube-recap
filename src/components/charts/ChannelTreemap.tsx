import { ResponsiveContainer, Tooltip, Treemap } from 'recharts';
import { ChannelSummary } from '../../analytics/channels';
import { formatHours, formatInt } from '../../lib/format';

interface ChannelTreemapProps {
  channels: ChannelSummary[];
  useRawHours: boolean;
  sortBy: 'views' | 'smartHours';
  onSelectChannel: (channelId: string) => void;
}

const PALETTE = ['#FF2E4C', '#F59E0B', '#06B6D4', '#8B5CF6', '#10B981', '#EC4899', '#F97316', '#6366F1'];

interface TreemapCellProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  index?: number;
  name?: string;
  channelId?: string;
  onPick: (id: string) => void;
}

function CustomCell({ x = 0, y = 0, width = 0, height = 0, index = 0, name = '', channelId = '', onPick }: TreemapCellProps) {
  if (width < 4 || height < 4) return null;
  const fill = PALETTE[index % PALETTE.length];
  return (
    <g onClick={() => channelId && onPick(channelId)} className="cursor-pointer">
      <rect
        x={x + 1}
        y={y + 1}
        width={Math.max(0, width - 2)}
        height={Math.max(0, height - 2)}
        rx={6}
        fill={fill}
        fillOpacity={0.22}
        stroke={fill}
        strokeOpacity={0.65}
        strokeWidth={1.2}
      />
      {width > 64 && height > 28 && (
        <text
          x={x + 8}
          y={y + 20}
          fill="#F4F4F5"
          fontSize={width > 120 ? 11 : 10}
          fontFamily="Inter, sans-serif"
        >
          {name.length > Math.floor(width / 7) ? `${name.slice(0, Math.floor(width / 7))}…` : name}
        </text>
      )}
    </g>
  );
}

export function ChannelTreemap({
  channels,
  useRawHours,
  sortBy,
  onSelectChannel,
}: ChannelTreemapProps) {
  const data = channels.slice(0, 15).map((ch) => ({
    name: ch.title,
    channelId: ch.channelId,
    size: Math.max(1, sortBy === 'smartHours' ? Math.round((useRawHours ? ch.rawHours : ch.smartHours) * 10) : ch.views),
    views: ch.views,
    hours: useRawHours ? ch.rawHours : ch.smartHours,
  }));

  if (data.length === 0) return null;

  return (
    <div className="h-56 w-full rounded-2xl border border-zinc-800 bg-[#121217] p-3">
      <ResponsiveContainer width="100%" height="100%">
        <Treemap
          data={data}
          dataKey="size"
          stroke="#09090B"
          content={<CustomCell onPick={onSelectChannel} />}
        >
          <Tooltip
            content={({ payload }) => {
              const p = payload?.[0]?.payload as (typeof data)[number] | undefined;
              if (!p) return null;
              return (
                <div className="rounded-xl border border-zinc-700 bg-[#18181F] px-3 py-2 text-xs text-zinc-100 shadow-xl">
                  <div className="font-semibold">{p.name}</div>
                  <div className="font-mono text-amber-400">
                    {formatHours(p.hours)} · {formatInt(p.views)} просм.
                  </div>
                </div>
              );
            }}
          />
        </Treemap>
      </ResponsiveContainer>
    </div>
  );
}
