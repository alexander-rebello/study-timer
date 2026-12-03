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
