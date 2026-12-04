import {
  FIXED_HISTORY_PLANS,
  type Granularity,
  type HistoryBucket,
  type HistoryPlan,
  type HistoryRange,
  type LeaderboardPeriod,
} from '../shared/api.ts';

export interface Segment {
  startMs: number;
  endMs: number;
}

interface CivilDate {
  y: number;
  m: number;
  d: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    formatterFor(timeZone);
    return true;
  } catch {
    return false;
  }
}

function wallClock(ms: number, timeZone: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const part of formatterFor(timeZone).formatToParts(new Date(ms))) {
    if (part.type !== 'literal') out[part.type] = Number(part.value);
  }
  return out;
}

function civilDate(ms: number, timeZone: string): CivilDate {
  const { year = 1970, month = 1, day = 1 } = wallClock(ms, timeZone);
  return { y: year, m: month, d: day };
}

/** Offset of `timeZone` from UTC at the instant `ms`, in milliseconds. */
function offsetMs(ms: number, timeZone: string): number {
  const {
    year = 1970,
    month = 1,
    day = 1,
    hour = 0,
    minute = 0,
    second = 0,
  } = wallClock(ms, timeZone);
  return Date.UTC(year, month - 1, day, hour, minute, second) - Math.floor(ms / 1000) * 1000;
}

/** The instant at which the given civil date starts in `timeZone`. */
function startOfDay({ y, m, d }: CivilDate, timeZone: string): number {
  const guess = Date.UTC(y, m - 1, d);
  // Two passes handle zones whose offset differs between the guess and the real midnight (DST).
  const first = guess - offsetMs(guess, timeZone);
  return guess - offsetMs(first, timeZone);
}

function addDays({ y, m, d }: CivilDate, days: number): CivilDate {
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() };
}

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');
const dayKey = ({ y, m, d }: CivilDate): string => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;

function parseDayKey(key: string): CivilDate {
  const [y = 1970, m = 1, d = 1] = key.split('-').map(Number);
  return { y, m, d };
}

function mondayOf(date: CivilDate): CivilDate {
  const weekday = (new Date(Date.UTC(date.y, date.m - 1, date.d)).getUTCDay() + 6) % 7;
  return addDays(date, -weekday);
}

function bucketKeyOf(date: CivilDate, granularity: Granularity): string {
  switch (granularity) {
    case 'day':
      return dayKey(date);
    case 'week':
      return dayKey(mondayOf(date));
    case 'month':
      return `${pad(date.y, 4)}-${pad(date.m)}`;
    case 'year':
      return pad(date.y, 4);
  }
}

/** The first civil day of the bucket identified by `key`. */
function bucketStart(key: string, granularity: Granularity): CivilDate {
  switch (granularity) {
    case 'day':
    case 'week':
      return parseDayKey(key);
    case 'month':
      return parseDayKey(`${key}-01`);
    case 'year':
      return parseDayKey(`${key}-01-01`);
  }
}

function previousBucket(key: string, granularity: Granularity): string {
  const start = bucketStart(key, granularity);
  switch (granularity) {
    case 'day':
      return dayKey(addDays(start, -1));
    case 'week':
      return dayKey(addDays(start, -7));
    case 'month':
      return bucketKeyOf(
        { y: start.m === 1 ? start.y - 1 : start.y, m: start.m === 1 ? 12 : start.m - 1, d: 1 },
        'month',
      );
    case 'year':
      return pad(start.y - 1, 4);
  }
}

/** Bucket keys for the last `count` buckets, oldest first, ending with the one containing `now`. */
export function bucketKeys(
  now: number,
  { granularity, count }: HistoryPlan,
  timeZone: string,
): string[] {
  const keys = [bucketKeyOf(civilDate(now, timeZone), granularity)];
  while (keys.length < count) {
    keys.unshift(previousBucket(keys[0] ?? '', granularity));
  }
  return keys;
}

/** All time is monthly while it fits a chart, then yearly. */
const ALL_TIME_MONTHS_MAX = 36;
const ALL_TIME_MONTHS_MIN = 12;

/**
 * Which buckets a range shows. `firstStudyMs` is the person's earliest recorded study time, or
 * null if they have none; only "all" looks at it.
 */
export function historyPlan(
  range: HistoryRange,
  now: number,
  timeZone: string,
  firstStudyMs: number | null,
): HistoryPlan {
  if (range !== 'all') return FIXED_HISTORY_PLANS[range];
  const today = civilDate(now, timeZone);
  const first = firstStudyMs === null ? today : civilDate(firstStudyMs, timeZone);
  const months = (today.y - first.y) * 12 + (today.m - first.m) + 1;
  if (months > ALL_TIME_MONTHS_MAX) return { granularity: 'year', count: today.y - first.y + 1 };
  return { granularity: 'month', count: Math.max(ALL_TIME_MONTHS_MIN, months) };
}

/** Instant at which the oldest history bucket begins; segments ending earlier are irrelevant. */
export function historyRangeStart(now: number, plan: HistoryPlan, timeZone: string): number {
  const oldest = bucketKeys(now, plan, timeZone)[0] ?? '';
  return startOfDay(bucketStart(oldest, plan.granularity), timeZone);
}

/** Start of the leaderboard period containing `now`; 0 for all-time. */
export function periodStart(period: LeaderboardPeriod, now: number, timeZone: string): number {
  const today = civilDate(now, timeZone);
  switch (period) {
    case 'day':
      return startOfDay(today, timeZone);
    case 'week':
      return startOfDay(mondayOf(today), timeZone);
    case 'month':
      return startOfDay({ ...today, d: 1 }, timeZone);
    case 'all':
      return 0;
  }
}

/** Splits a segment at local midnights into per-day durations. */
function* splitByDay(segment: Segment, timeZone: string): Generator<[string, number]> {
  let cursor = segment.startMs;
  while (cursor < segment.endMs) {
    const date = civilDate(cursor, timeZone);
    const next = startOfDay(addDays(date, 1), timeZone);
    const sliceEnd = Math.min(segment.endMs, next > cursor ? next : segment.endMs);
    yield [dayKey(date), sliceEnd - cursor];
    cursor = sliceEnd;
  }
}

export function buildHistory(
  segments: readonly Segment[],
  plan: HistoryPlan,
  timeZone: string,
  now: number,
): HistoryBucket[] {
  const totals = new Map<string, number>(bucketKeys(now, plan, timeZone).map((k) => [k, 0]));
  for (const segment of segments) {
    for (const [day, ms] of splitByDay(segment, timeZone)) {
      const key = bucketKeyOf(parseDayKey(day), plan.granularity);
      const current = totals.get(key);
      if (current !== undefined) totals.set(key, current + ms);
    }
  }
  return [...totals].map(([key, ms]) => ({ key, ms }));
}

export function dayKeyOf(ms: number, timeZone: string): string {
  return dayKey(civilDate(ms, timeZone));
}

export function shiftDayKey(key: string, days: number): string {
  return dayKey(addDays(parseDayKey(key), days));
}

/** Studied milliseconds per local calendar day (YYYY-MM-DD). */
export function dailyTotals(segments: readonly Segment[], timeZone: string): Map<string, number> {
  const totals = new Map<string, number>();
  for (const segment of segments) {
    for (const [day, ms] of splitByDay(segment, timeZone)) {
      totals.set(day, (totals.get(day) ?? 0) + ms);
    }
  }
  return totals;
}

export interface StreakStats {
  current: number;
  best: number;
}

/**
 * A day counts when it reaches `thresholdMs`. The current streak is still alive if only
 * yesterday counts, because today is not over yet.
 */
export function streakStats(
  totals: ReadonlyMap<string, number>,
  thresholdMs: number,
  today: string,
): StreakStats {
  const counts = (day: string): boolean => (totals.get(day) ?? 0) >= thresholdMs;

  let cursor = counts(today) ? today : shiftDayKey(today, -1);
  let current = 0;
  while (counts(cursor)) {
    current += 1;
    cursor = shiftDayKey(cursor, -1);
  }

  let best = 0;
  let run = 0;
  let previous: string | null = null;
  for (const day of [...totals.keys()].filter(counts).sort()) {
    run = previous !== null && shiftDayKey(previous, 1) === day ? run + 1 : 1;
    best = Math.max(best, run);
    previous = day;
  }
  return { current, best };
}
