import { Info } from 'lucide-react';
import { useState } from 'react';

interface InfoTooltipProps {
  title: string;
  formula: string;
  note?: string;
  coveragePct?: number;
}

export function InfoTooltip({ title, formula, note, coveragePct }: InfoTooltipProps) {
  const [open, setOpen] = useState(false);

  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        aria-label={`Формула: ${title}`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        className="ml-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#FF2E4C]"
      >
        <Info className="h-3.5 w-3.5" />
      </button>
      {open && (
        <div
          role="tooltip"
          className="absolute bottom-full left-1/2 z-50 mb-2 w-72 -translate-x-1/2 rounded-xl border border-zinc-700/80 bg-[#18181F] p-3 text-left text-xs shadow-2xl"
        >
          <div className="font-semibold text-zinc-100">{title}</div>
          <div className="mt-1 font-mono text-[11px] leading-relaxed text-cyan-300">{formula}</div>
          {note && <div className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">{note}</div>}
          {coveragePct !== undefined && (
            <div className="mt-1.5 font-mono text-[10px] text-emerald-400">
              Покрытие API: {(coveragePct * 100).toFixed(1)}%
            </div>
          )}
        </div>
      )}
    </span>
  );
}
