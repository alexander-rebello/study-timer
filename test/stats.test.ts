import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  bucketKeys,
  buildHistory,
  dailyTotals,
  dayKeyOf,
  shiftDayKey,
  streakStats,
  historyRangeStart,
  isValidTimeZone,
  periodStart,
} from '../src/server/stats.ts';

const HOUR = 3_600_000;
const utc = (iso: string): number => Date.parse(iso);

describe('bucketKeys', () => {
  it('lists days ending today', () => {
    const keys = bucketKeys(utc('2026-03-02T12:00:00Z'), 'day', 'UTC');
    assert.equal(keys.length, 14);
    assert.equal(keys.at(-1), '2026-03-02');
    assert.equal(keys[0], '2026-02-17');
  });

  it('keys weeks by their Monday', () => {
    // 2026-03-04 is a Wednesday; its week starts Monday 2026-03-02.
    const keys = bucketKeys(utc('2026-03-04T12:00:00Z'), 'week', 'UTC');
    assert.equal(keys.length, 12);
    assert.equal(keys.at(-1), '2026-03-02');
    assert.equal(keys.at(-2), '2026-02-23');
  });

  it('rolls months and years across boundaries', () => {
    const months = bucketKeys(utc('2026-02-10T00:00:00Z'), 'month', 'UTC');
    assert.deepEqual(months.slice(-3), ['2025-12', '2026-01', '2026-02']);
    const years = bucketKeys(utc('2026-02-10T00:00:00Z'), 'year', 'UTC');
    assert.deepEqual(years, ['2022', '2023', '2024', '2025', '2026']);
  });

  it('uses the viewer time zone to decide what today is', () => {
    const now = utc('2026-03-02T23:30:00Z');
    assert.equal(bucketKeys(now, 'day', 'UTC').at(-1), '2026-03-02');
    assert.equal(bucketKeys(now, 'day', 'Asia/Tokyo').at(-1), '2026-03-03');
  });
});

describe('buildHistory', () => {
  const now = utc('2026-03-04T12:00:00Z');

  it('zero-fills empty buckets', () => {
    const buckets = buildHistory([], 'day', 'UTC', now);
    assert.equal(buckets.length, 14);
    assert.ok(buckets.every((b) => b.ms === 0));
  });

  it('sums segments per day and rolls them into weeks, months and years', () => {
    const segments = [
      { startMs: utc('2026-03-03T09:00:00Z'), endMs: utc('2026-03-03T10:00:00Z') },
      { startMs: utc('2026-03-02T09:00:00Z'), endMs: utc('2026-03-02T09:30:00Z') },
      { startMs: utc('2026-02-20T09:00:00Z'), endMs: utc('2026-02-20T11:00:00Z') },
    ];
    const byDay = buildHistory(segments, 'day', 'UTC', now);
    assert.equal(byDay.find((b) => b.key === '2026-03-03')?.ms, HOUR);
    assert.equal(byDay.find((b) => b.key === '2026-03-02')?.ms, HOUR / 2);
    const byWeek = buildHistory(segments, 'week', 'UTC', now);
    assert.equal(byWeek.find((b) => b.key === '2026-03-02')?.ms, 1.5 * HOUR);
    assert.equal(byWeek.find((b) => b.key === '2026-02-16')?.ms, 2 * HOUR);
    const byMonth = buildHistory(segments, 'month', 'UTC', now);
    assert.equal(byMonth.find((b) => b.key === '2026-03')?.ms, 1.5 * HOUR);
    assert.equal(byMonth.find((b) => b.key === '2026-02')?.ms, 2 * HOUR);
    const byYear = buildHistory(segments, 'year', 'UTC', now);
    assert.equal(byYear.find((b) => b.key === '2026')?.ms, 3.5 * HOUR);
  });

  it('splits a segment that crosses local midnight', () => {
    const segment = { startMs: utc('2026-03-03T23:00:00Z'), endMs: utc('2026-03-04T02:00:00Z') };
    const byDay = buildHistory([segment], 'day', 'UTC', now);
    assert.equal(byDay.find((b) => b.key === '2026-03-03')?.ms, HOUR);
    assert.equal(byDay.find((b) => b.key === '2026-03-04')?.ms, 2 * HOUR);
  });

  it('assigns segments to local days in the viewer time zone', () => {
    // 23:00-01:00 UTC is 08:00-10:00 on 2026-03-04 in Tokyo (UTC+9).
    const segment = { startMs: utc('2026-03-03T23:00:00Z'), endMs: utc('2026-03-04T01:00:00Z') };
    const byDay = buildHistory([segment], 'day', 'Asia/Tokyo', now);
    assert.equal(byDay.find((b) => b.key === '2026-03-04')?.ms, 2 * HOUR);
    assert.equal(byDay.find((b) => b.key === '2026-03-03')?.ms, 0);
  });

  it('handles the 23-hour day when DST starts', () => {
    // Berlin DST began 2026-03-29: local midnight is 23:00Z the day before.
    const dstNow = utc('2026-03-30T12:00:00Z');
    const segment = { startMs: utc('2026-03-28T23:00:00Z'), endMs: utc('2026-03-29T22:00:00Z') };
    const byDay = buildHistory([segment], 'day', 'Europe/Berlin', dstNow);
    assert.equal(byDay.find((b) => b.key === '2026-03-29')?.ms, 23 * HOUR);
  });

  it('ignores segments outside the shown range', () => {
    const old = { startMs: utc('2020-01-01T00:00:00Z'), endMs: utc('2020-01-01T05:00:00Z') };
    assert.ok(buildHistory([old], 'day', 'UTC', now).every((b) => b.ms === 0));
  });
});

describe('periodStart', () => {
  const now = utc('2026-03-04T12:00:00Z');

  it('returns the start of the local day, week and month', () => {
    assert.equal(periodStart('day', now, 'UTC'), utc('2026-03-04T00:00:00Z'));
    assert.equal(periodStart('week', now, 'UTC'), utc('2026-03-02T00:00:00Z'));
    assert.equal(periodStart('month', now, 'UTC'), utc('2026-03-01T00:00:00Z'));
    assert.equal(periodStart('all', now, 'UTC'), 0);
  });

  it('respects the time zone', () => {
    assert.equal(periodStart('day', now, 'Asia/Tokyo'), utc('2026-03-03T15:00:00Z'));
  });
});

describe('historyRangeStart', () => {
  it('starts at the first day of the oldest bucket', () => {
    const now = utc('2026-03-04T12:00:00Z');
    assert.equal(historyRangeStart(now, 'day', 'UTC'), utc('2026-02-19T00:00:00Z'));
    assert.equal(historyRangeStart(now, 'year', 'UTC'), utc('2022-01-01T00:00:00Z'));
  });
});

it('validates time zones', () => {
  assert.ok(isValidTimeZone('Europe/Berlin'));
  assert.equal(isValidTimeZone('Not/AZone'), false);
});

describe('dailyTotals and streakStats', () => {
  const MIN = 60_000;
  const day = (iso: string, minutes: number): { startMs: number; endMs: number } => ({
    startMs: utc(`${iso}T10:00:00Z`),
    endMs: utc(`${iso}T10:00:00Z`) + minutes * MIN,
  });

  it('totals per local day, splitting across midnight', () => {
    const totals = dailyTotals(
      [{ startMs: utc('2026-03-03T23:30:00Z'), endMs: utc('2026-03-04T00:30:00Z') }],
      'UTC',
    );
    assert.equal(totals.get('2026-03-03'), 30 * MIN);
    assert.equal(totals.get('2026-03-04'), 30 * MIN);
  });

  it('counts consecutive days that reach the goal', () => {
    const totals = dailyTotals(
      [day('2026-03-02', 60), day('2026-03-03', 45), day('2026-03-04', 50)],
      'UTC',
    );
    assert.deepEqual(streakStats(totals, 45 * MIN, '2026-03-04'), { current: 3, best: 3 });
  });

  it('keeps the streak alive when only today is still short', () => {
    const totals = dailyTotals(
      [day('2026-03-02', 60), day('2026-03-03', 60), day('2026-03-04', 5)],
      'UTC',
    );
    assert.deepEqual(streakStats(totals, 30 * MIN, '2026-03-04'), { current: 2, best: 2 });
  });

  it('breaks the streak after a missed day, remembering the best run', () => {
    const totals = dailyTotals(
      [day('2026-02-20', 60), day('2026-02-21', 60), day('2026-02-22', 60), day('2026-03-04', 60)],
      'UTC',
    );
    assert.deepEqual(streakStats(totals, 30 * MIN, '2026-03-04'), { current: 1, best: 3 });
    assert.deepEqual(streakStats(totals, 30 * MIN, '2026-03-06'), { current: 0, best: 3 });
  });

  it('is zero with no study at all', () => {
    assert.deepEqual(streakStats(new Map(), MIN, '2026-03-04'), { current: 0, best: 0 });
  });

  it('shifts day keys across month boundaries', () => {
    assert.equal(shiftDayKey('2026-03-01', -1), '2026-02-28');
    assert.equal(shiftDayKey('2026-12-31', 1), '2027-01-01');
    assert.equal(dayKeyOf(utc('2026-03-02T23:30:00Z'), 'Asia/Tokyo'), '2026-03-03');
  });
});
