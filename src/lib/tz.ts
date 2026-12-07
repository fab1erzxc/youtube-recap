import { TzInterval, TzMode } from '../data/types';

export interface LocalDateParts {
  dayStr: string;
  year: number;
  month: number; // 1..12
  weekday: number; // 0=Mon..6=Sun
  hour: number; // 0..23
  minute: number; // 0..59
  epochDay: number;
  offsetMin: number;
  status: 'measured' | 'user_reported' | 'assumed';
  label: string;
}

function findInterval(dayStr: string, intervals: TzInterval[]): TzInterval {
  let lo = 0;
  let hi = intervals.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const iv = intervals[mid];
    if (dayStr < iv.fromDay) {
      hi = mid - 1;
    } else if (dayStr > iv.toDay) {
      lo = mid + 1;
    } else {
      return iv;
    }
  }
  if (intervals.length === 0) {
    return { fromDay: '2020-01-01', toDay: '2030-12-31', offsetMin: 120, status: 'assumed', label: 'UTC+2' };
  }
  return dayStr < intervals[0].fromDay ? intervals[0] : intervals[intervals.length - 1];
}

export function resolveTzForEpoch(
  tsUtcSec: number,
  intervals: TzInterval[],
  tzMode: TzMode,
): { offsetMin: number; status: 'measured' | 'user_reported' | 'assumed'; label: string } {
  if (tzMode === 'fixed:+2') return { offsetMin: 120, status: 'user_reported', label: 'Фикс +2' };
  if (tzMode === 'fixed:+3') return { offsetMin: 180, status: 'user_reported', label: 'Фикс +3' };
  if (tzMode === 'fixed:+5') return { offsetMin: 300, status: 'user_reported', label: 'Фикс +5' };
  if (tzMode === 'fixed:UTC') return { offsetMin: 0, status: 'user_reported', label: 'UTC' };

  const utcDay = new Date(tsUtcSec * 1000).toISOString().slice(0, 10);
  const base = findInterval(utcDay, intervals);
  const localDay = new Date((tsUtcSec + base.offsetMin * 60) * 1000).toISOString().slice(0, 10);
  const eff = findInterval(localDay, intervals);
  return { offsetMin: eff.offsetMin, status: eff.status, label: eff.label };
}

export function toLocalParts(tsUtcSec: number, intervals: TzInterval[], tzMode: TzMode): LocalDateParts {
  const tz = resolveTzForEpoch(tsUtcSec, intervals, tzMode);
  const shiftedMs = (tsUtcSec + tz.offsetMin * 60) * 1000;
  const d = new Date(shiftedMs);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const dayStr = d.toISOString().slice(0, 10);
  const jsDay = d.getUTCDay(); // 0=Sun..6=Sat
  const weekday = (jsDay + 6) % 7; // 0=Mon..6=Sun
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const epochDay = Math.floor((tsUtcSec + tz.offsetMin * 60) / 86400);
  return {
    dayStr,
    year,
    month,
    weekday,
    hour,
    minute,
    epochDay,
    offsetMin: tz.offsetMin,
    status: tz.status,
    label: tz.label,
  };
}

export function formatOffset(offsetMin: number): string {
  const h = offsetMin / 60;
  return h >= 0 ? `+${h}` : `${h}`;
}
