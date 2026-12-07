import { ReactNode } from 'react';
import { InfoTooltip } from './InfoTooltip';

interface MetricCardProps {
  label: string;
  value: string;
  sublabel?: string;
  delta?: number | null;
  accent?: 'default' | 'ruby' | 'amber' | 'violet' | 'cyan' | 'emerald';
  formula: string;
  note?: string;
  coveragePct?: number;
  icon?: ReactNode;
}

const ACCENT_RING: Record<NonNullable<MetricCardProps['accent']>, string> = {
  default: 'border-zinc-800/80',
  ruby: 'border-[#FF2E4C]/30 bg-gradient-to-br from-[#FF2E4C]/10 via-[#121217] to-[#121217]',
  amber: 'border-amber-500/30 bg-gradient-to-br from-amber-500/10 via-[#121217] to-[#121217]',
  violet: 'border-violet-500/30 bg-gradient-to-br from-violet-500/10 via-[#121217] to-[#121217]',
  cyan: 'border-cyan-500/30 bg-gradient-to-br from-cyan-500/10 via-[#121217] to-[#121217]',
  emerald: 'border-emerald-500/30 bg-gradient-to-br from-emerald-500/10 via-[#121217] to-[#121217]',
};

export function MetricCard({
  label,
  value,
  sublabel,
  delta,
  accent = 'default',
  formula,
  note,
  coveragePct,
  icon,
}: MetricCardProps) {
  return (
    <div
      className={`rounded-2xl border bg-[#121217] p-4 transition hover:border-zinc-700 ${ACCENT_RING[accent]}`}
    >
      <div className="flex items-center justify-between text-xs font-medium text-zinc-400">
        <span className="inline-flex items-center">
          {label}
          <InfoTooltip title={label} formula={formula} note={note} coveragePct={coveragePct} />
        </span>
        {icon && <span className="text-zinc-500">{icon}</span>}
      </div>
      <div className="mt-2 flex items-baseline gap-2.5">
        <span className="font-display text-2xl font-bold tracking-tight text-white tabular-nums sm:text-3xl">
          {value}
        </span>
        {delta !== undefined && delta !== null && (
          <span
            className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums ${
              delta >= 0 ? 'bg-emerald-500/15 text-emerald-400' : 'bg-[#FF2E4C]/15 text-[#FF2E4C]'
            }`}
          >
            {delta >= 0 ? '+' : ''}
            {(delta * 100).toFixed(0)}% / дн
          </span>
        )}
      </div>
      {sublabel && <div className="mt-1.5 text-xs text-zinc-400">{sublabel}</div>}
    </div>
  );
}
