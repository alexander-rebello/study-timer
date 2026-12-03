import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { LeaderboardEntry, SubjectTotal } from '../src/shared/api.ts';
import { collapseSubjects } from '../src/client/breakdown.ts';
import { bucketRowLabel } from '../src/client/format.ts';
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

describe('collapseSubjects', () => {
  const s = (name: string, ms: number): SubjectTotal => ({ id: null, name, ms });

  it('keeps small lists sorted', () => {
    assert.deepEqual(
      collapseSubjects([s('a', 1), s('b', 3)], 3).map((x) => x.name),
      ['b', 'a'],
    );
  });

  it('folds the tail into Other without losing time', () => {
    const rows = collapseSubjects([s('a', 5), s('b', 4), s('c', 3), s('d', 2)], 3);
    assert.deepEqual(
      rows.map((x) => x.name),
      ['a', 'b', 'Other'],
    );
    assert.equal(rows[2]?.ms, 5);
  });
});

describe('bucketRowLabel', () => {
  it('stays compact for days and weeks', () => {
    assert.equal(bucketRowLabel('2026-12-03', 'day', 'en-US'), 'Thu, Dec 3');
    assert.equal(bucketRowLabel('2026-03-02', 'week', 'en-US'), 'Week of Mar 2, 2026');
  });
});
