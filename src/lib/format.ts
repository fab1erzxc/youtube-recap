const intFmt = new Intl.NumberFormat('ru-RU');
const decFmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });

export function formatInt(n: number): string {
  return intFmt.format(Math.round(n));
}

export function formatDecimal(n: number, digits = 1): string {
  return new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);
}

export function formatHours(hours: number): string {
  if (hours >= 100) return `${formatInt(hours)} ч`;
  return `${decFmt.format(hours)} ч`;
}

export function formatDuration(totalSec: number | null | undefined): string {
  if (totalSec == null || totalSec < 0) return '—';
  const s = Math.floor(totalSec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

export function formatPct(ratio: number, digits = 1): string {
  return `${formatDecimal(ratio * 100, digits)}%`;
}

const MONTHS_RU = [
  'янв', 'фев', 'мар', 'апр', 'май', 'июн',
  'июл', 'авг', 'сен', 'окт', 'ноя', 'дек',
];

export function formatDateRu(dayStr: string): string {
  const [y, m, d] = dayStr.split('-').map(Number);
  if (!y || !m || !d) return dayStr;
  return `${d} ${MONTHS_RU[m - 1]} ${y}`;
}
