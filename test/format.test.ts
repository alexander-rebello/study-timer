import { it } from 'node:test';
import assert from 'node:assert/strict';
import { formatTime } from '../src/client/format.ts';

it('formats minutes and seconds, rounding partial seconds up', () => {
  assert.equal(formatTime(0), '00:00');
  assert.equal(formatTime(1), '00:01');
  assert.equal(formatTime(59_001), '01:00');
  assert.equal(formatTime(45 * 60_000), '45:00');
});

it('adds hours when needed', () => {
  assert.equal(formatTime(60 * 60_000), '1:00:00');
  assert.equal(formatTime(90 * 60_000 + 5_000), '1:30:05');
});

it('clamps negatives to zero', () => {
  assert.equal(formatTime(-500), '00:00');
});

it('formats studied durations', async () => {
  const { formatDuration } = await import('../src/client/format.ts');
  assert.equal(formatDuration(0), '0m');
  assert.equal(formatDuration(20_000), '<1m');
  assert.equal(formatDuration(45 * 60_000), '45m');
  assert.equal(formatDuration(125 * 60_000), '2h 05m');
  assert.equal(formatDuration(120 * 60_000), '2h 00m');
});

it('labels history buckets', async () => {
  const { bucketLabel, bucketTitle } = await import('../src/client/format.ts');
  assert.equal(bucketLabel('2026-03-04', 'day', 'en-US'), '4 Wed');
  assert.equal(bucketLabel('2026-03-02', 'week', 'en-US'), 'Mar 2');
  assert.equal(bucketLabel('2026-03', 'month', 'en-US'), 'Mar');
  assert.equal(bucketLabel('2026', 'year', 'en-US'), '2026');
  assert.equal(bucketTitle('2026-03-02', 'week', 'en-US'), 'Week of March 2, 2026');
  const { labelStride } = await import('../src/client/format.ts');
  assert.equal(labelStride('day', 7), 2);
  assert.equal(labelStride('day', 30), 6);
  assert.equal(labelStride('week', 26), 5);
  assert.equal(labelStride('month', 12), 1);
  assert.equal(labelStride('month', 36), 3);
  assert.equal(labelStride('year', 6), 1);
  assert.equal(bucketTitle('2026-03', 'month', 'en-US'), 'March 2026');
});

it('picks a tidy axis ceiling', async () => {
  const { niceCeilingMs } = await import('../src/client/format.ts');
  assert.equal(niceCeilingMs(0), 15 * 60_000);
  assert.equal(niceCeilingMs(20 * 60_000), 30 * 60_000);
  assert.equal(niceCeilingMs(61 * 60_000), 120 * 60_000);
  assert.equal(niceCeilingMs(30 * 60_000), 30 * 60_000);
});
