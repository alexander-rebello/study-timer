import type { Granularity } from '../shared/api.ts';

export function formatTime(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number): string => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** Human-readable studied time such as "2h 05m" or "45m". */
export function formatDuration(ms: number): string {
  const totalMin = Math.round(ms / 60_000);
  if (totalMin === 0) return ms > 0 ? '<1m' : '0m';
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${String(h)}h ${String(m).padStart(2, '0')}m` : `${String(m)}m`;
}

/**
 * Every how many columns the chart names one, so labels never collide. The chart anchors the
 * count on the newest column, so "today" is always labelled.
 */
export function labelStride(granularity: Granularity, count: number): number {
  switch (granularity) {
    case 'day':
      return count <= 7 ? 2 : 6;
    case 'week':
      return 5;
    case 'month':
      return count <= 12 ? 1 : 3;
    case 'year':
      return 1;
  }
}

/** Axis label for a history bucket key (see HistoryBucket.key). */
export function bucketLabel(key: string, granularity: Granularity, locale?: string): string {
  const [y = 1970, m = 1, d = 1] = key.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const options: Record<Granularity, Intl.DateTimeFormatOptions> = {
    day: { weekday: 'short', day: 'numeric' },
    week: { day: 'numeric', month: 'short' },
    month: { month: 'short' },
    year: { year: 'numeric' },
  };
  return new Intl.DateTimeFormat(locale, { ...options[granularity], timeZone: 'UTC' }).format(date);
}

/** Full label used in tooltips and the table view. */
export function bucketTitle(key: string, granularity: Granularity, locale?: string): string {
  const [y = 1970, m = 1, d = 1] = key.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const options: Record<Granularity, Intl.DateTimeFormatOptions> = {
    day: { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
    week: { day: 'numeric', month: 'long', year: 'numeric' },
    month: { month: 'long', year: 'numeric' },
    year: { year: 'numeric' },
  };
  const text = new Intl.DateTimeFormat(locale, { ...options[granularity], timeZone: 'UTC' }).format(
    date,
  );
  return granularity === 'week' ? `Week of ${text}` : text;
}

/** Compact label for table rows, where a full weekday and year would not fit a phone. */
export function bucketRowLabel(key: string, granularity: Granularity, locale?: string): string {
  const [y = 1970, m = 1, d = 1] = key.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const options: Record<Granularity, Intl.DateTimeFormatOptions> = {
    day: { weekday: 'short', day: 'numeric', month: 'short' },
    week: { day: 'numeric', month: 'short', year: 'numeric' },
    month: { month: 'long', year: 'numeric' },
    year: { year: 'numeric' },
  };
  const text = new Intl.DateTimeFormat(locale, { ...options[granularity], timeZone: 'UTC' }).format(
    date,
  );
  return granularity === 'week' ? `Week of ${text}` : text;
}

/** Rounds a maximum up to a tidy axis ceiling in minutes (15m, 30m, 1h, 2h, ...). */
export function niceCeilingMs(maxMs: number): number {
  const steps = [
    15, 30, 60, 120, 180, 240, 360, 480, 720, 1440, 2880, 5760, 10080, 20160, 43200, 86400, 175200,
  ];
  const minutes = maxMs / 60_000;
  const step = steps.find((s) => s >= minutes);
  return (step ?? Math.ceil(minutes / 60) * 60) * 60_000;
}
