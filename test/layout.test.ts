import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { LeaderboardEntry } from '../src/shared/api.ts';
import { handAngles } from '../src/client/hands.ts';
import { paginate } from '../src/client/pager.ts';
import { visibleEntries } from '../src/client/ranking.ts';
import {
  DIGIT_WIDTH,
  layoutClock,
  litSegments,
  segmentPoints,
  SEGMENT_IDS,
} from '../src/client/segments.ts';

describe('seven-segment clock', () => {
  it('lights the right segments per digit', () => {
    assert.deepEqual(litSegments('8'), SEGMENT_IDS);
    assert.deepEqual(litSegments('1'), ['b', 'c']);
    assert.deepEqual(litSegments('-'), ['g']);
    assert.deepEqual(litSegments('x'), []);
  });

  it('lays out digits and colons left to right', () => {
    const short = layoutClock('12:34');
    const long = layoutClock('1:02:03');
    assert.equal(short.glyphs.filter((g) => g.colon).length, 1);
    assert.equal(long.glyphs.filter((g) => g.colon).length, 2);
    assert.ok(long.width > short.width);
    const xs = short.glyphs.map((g) => g.x);
    assert.deepEqual(
      xs,
      [...xs].sort((a, b) => a - b),
    );
    assert.equal(layoutClock('').width, 10);
    assert.equal(short.glyphs[0]?.x, 0);
    assert.equal(short.glyphs[1]?.x, DIGIT_WIDTH + 10);
  });

  it('describes every segment as a closed polygon', () => {
    for (const id of SEGMENT_IDS) assert.equal(segmentPoints(id).split(' ').length, 6);
  });
});

const entry = (rank: number, isYou = false): LeaderboardEntry => ({
  rank,
  nickname: `n${String(rank)}`,
  ms: 1,
  isYou,
});

describe('visibleEntries', () => {
  const all = [1, 2, 3, 4, 5, 6, 7].map((r) => entry(r, r === 6));

  it('returns everything when it fits', () => {
    assert.equal(visibleEntries(all, 10).length, 7);
  });

  it('keeps the viewer visible by replacing the last row', () => {
    const rows = visibleEntries(all, 4);
    assert.deepEqual(
      rows.map((r) => r.rank),
      [1, 2, 3, 6],
    );
  });

  it('shows the plain top when the viewer is already in it', () => {
    const rows = visibleEntries(
      [1, 2, 3, 4].map((r) => entry(r, r === 2)),
      3,
    );
    assert.deepEqual(
      rows.map((r) => r.rank),
      [1, 2, 3],
    );
  });

  it('never returns zero rows', () => {
    assert.equal(visibleEntries(all, 0).length, 1);
  });
});

describe('analog clock hands', () => {
  it('points at hours, minutes and seconds of the remaining time', () => {
    assert.deepEqual(handAngles('00:00'), { hour: 0, minute: 0, second: 0 });
    assert.deepEqual(handAngles('15:30'), { hour: 7.5, minute: 93, second: 180 });
    assert.deepEqual(handAngles('1:30:00'), { hour: 45, minute: 180, second: 0 });
  });

  it('wraps the hour hand around a 12-hour dial', () => {
    assert.equal(handAngles('13:00:00').hour, 30);
  });
});

describe('paginate', () => {
  const items = [1, 2, 3, 4, 5];

  it('splits into pages and reports the page count', () => {
    assert.deepEqual(paginate(items, 2, 0), { items: [1, 2], page: 0, pages: 3 });
    assert.deepEqual(paginate(items, 2, 2), { items: [5], page: 2, pages: 3 });
  });

  it('clamps the page and the size, and handles an empty list', () => {
    assert.equal(paginate(items, 2, 9).page, 2);
    assert.equal(paginate(items, 2, -3).page, 0);
    assert.deepEqual(paginate(items, 0, 0).items, [1]);
    assert.deepEqual(paginate([], 4, 0), { items: [], page: 0, pages: 1 });
  });
});
