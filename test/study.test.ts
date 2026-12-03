import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRoom, type Room } from '../src/server/room.ts';
import { openDatabase } from '../src/server/db.ts';
import { StudyTracker } from '../src/server/study.ts';
import { StudyStore, type SegmentSink } from '../src/server/study-store.ts';
import { UserStore } from '../src/server/users.ts';

interface Recorded {
  userId: number;
  roomKey: string;
  startMs: number;
  endMs: number;
}

const T0 = 1_000_000;
const MIN = 60_000;

let segments: Recorded[];
let tracker: StudyTracker;

const sink: SegmentSink = {
  open(userId, roomKey, startMs) {
    segments.push({ userId, roomKey, startMs, endMs: startMs });
    return segments.length - 1;
  },
  extend(id, endMs) {
    const segment = segments[id];
    assert.ok(segment);
    segment.endMs = endMs;
  },
  close(id, endMs) {
    const segment = segments[id];
    assert.ok(segment);
    segment.endMs = endMs;
  },
};

function running(untilMs: number): Room {
  return { ...createRoom('r', T0), status: 'running', endTimestamp: untilMs };
}

const idle = (): Room => createRoom('r', T0);

beforeEach(() => {
  segments = [];
  tracker = new StudyTracker(sink);
});

describe('StudyTracker', () => {
  it('credits a connected user while the timer runs and stops on pause', () => {
    tracker.connect('r', 1, idle(), T0);
    assert.equal(segments.length, 0);
    tracker.roomChanged('r', running(T0 + 60 * MIN), T0 + MIN);
    tracker.roomChanged('r', { ...idle(), status: 'paused' }, T0 + 11 * MIN);
    assert.deepEqual(segments, [
      { userId: 1, roomKey: 'r', startMs: T0 + MIN, endMs: T0 + 11 * MIN },
    ]);
  });

  it('credits a late joiner only from the moment they connect', () => {
    tracker.connect('r', 1, running(T0 + 60 * MIN), T0);
    tracker.connect('r', 2, running(T0 + 60 * MIN), T0 + 20 * MIN);
    tracker.roomChanged('r', idle(), T0 + 30 * MIN);
    assert.deepEqual(
      segments.map((s) => [s.userId, s.endMs - s.startMs]),
      [
        [1, 30 * MIN],
        [2, 10 * MIN],
      ],
    );
  });

  it('stops crediting a user who disconnects', () => {
    tracker.connect('r', 1, running(T0 + 60 * MIN), T0);
    tracker.disconnect('r', 1, T0 + 5 * MIN);
    assert.equal(segments[0]?.endMs, T0 + 5 * MIN);
    tracker.heartbeat(T0 + 50 * MIN);
    assert.equal(segments[0].endMs, T0 + 5 * MIN);
  });

  it('counts a user with several tabs once and until the last one closes', () => {
    tracker.connect('r', 1, running(T0 + 60 * MIN), T0);
    tracker.connect('r', 1, running(T0 + 60 * MIN), T0 + MIN);
    tracker.disconnect('r', 1, T0 + 2 * MIN);
    assert.equal(segments.length, 1);
    tracker.disconnect('r', 1, T0 + 3 * MIN);
    assert.equal(segments[0]?.endMs, T0 + 3 * MIN);
  });

  it('caps credit at the end of the countdown', () => {
    tracker.connect('r', 1, running(T0 + 10 * MIN), T0);
    tracker.disconnect('r', 1, T0 + 45 * MIN);
    assert.equal(segments[0]?.endMs, T0 + 10 * MIN);
  });

  it('closes expired segments on heartbeat and persists progress otherwise', () => {
    tracker.connect('r', 1, running(T0 + 10 * MIN), T0);
    tracker.heartbeat(T0 + 4 * MIN);
    assert.equal(segments[0]?.endMs, T0 + 4 * MIN);
    tracker.heartbeat(T0 + 30 * MIN);
    assert.equal(segments[0].endMs, T0 + 10 * MIN);
    tracker.heartbeat(T0 + 40 * MIN);
    assert.equal(segments.length, 1);
  });

  it('opens a fresh segment when an expired timer is restarted', () => {
    tracker.connect('r', 1, running(T0 + 10 * MIN), T0);
    tracker.roomChanged('r', running(T0 + 90 * MIN), T0 + 30 * MIN);
    assert.deepEqual(
      segments.map((s) => [s.startMs, s.endMs]),
      [
        [T0, T0 + 10 * MIN],
        [T0 + 30 * MIN, T0 + 30 * MIN],
      ],
    );
  });

  it('keeps one segment when a running timer is re-set', () => {
    tracker.connect('r', 1, running(T0 + 10 * MIN), T0);
    tracker.roomChanged('r', running(T0 + 5 * MIN + 20 * MIN), T0 + 5 * MIN);
    tracker.disconnect('r', 1, T0 + 15 * MIN);
    assert.equal(segments.length, 1);
    assert.equal(segments[0]?.endMs, T0 + 15 * MIN);
  });

  it('keeps rooms independent', () => {
    tracker.connect('a', 1, running(T0 + 60 * MIN), T0);
    tracker.roomChanged('b', idle(), T0 + MIN);
    tracker.roomChanged('a', idle(), T0 + 2 * MIN);
    assert.equal(segments.length, 1);
    assert.equal(segments[0]?.roomKey, 'a');
  });

  it('closes everything on shutdown', () => {
    tracker.connect('a', 1, running(T0 + 60 * MIN), T0);
    tracker.connect('b', 2, running(T0 + 60 * MIN), T0);
    tracker.closeAll(T0 + 7 * MIN);
    assert.deepEqual(
      segments.map((s) => s.endMs),
      [T0 + 7 * MIN, T0 + 7 * MIN],
    );
  });
});

describe('StudyStore', () => {
  function setup(): { study: StudyStore; users: UserStore; a: number; b: number } {
    const db = openDatabase(':memory:');
    const users = new UserStore(db);
    const a = users.createUser('a@x.io', 'Ada', 'ada', 0).id;
    const b = users.createUser('b@x.io', 'Bob', 'bob', 0).id;
    return { study: new StudyStore(db), users, a, b };
  }

  it('drops segments that never accrued time', () => {
    const { study, a } = setup();
    study.close(study.open(a, 'r', 1000), 1000);
    assert.deepEqual(study.segmentsSince(a, 0), []);
  });

  it("returns a user's segments that end after the cutoff", () => {
    const { study, a, b } = setup();
    study.close(study.open(a, 'r', 100), 200);
    study.close(study.open(a, 'r', 1000), 2000);
    study.close(study.open(b, 'r', 1000), 2000);
    assert.deepEqual(study.segmentsSince(a, 500), [{ startMs: 1000, endMs: 2000 }]);
  });

  it('ranks a room by time within the period, clamping segments that straddle its start', () => {
    const { study, a, b } = setup();
    study.close(study.open(a, 'r', 0), 1000);
    study.close(study.open(b, 'r', 500), 1200);
    study.close(study.open(b, 'other', 0), 99_999);
    const all = study.leaderboard('r', 0, 10);
    assert.deepEqual(
      all.map((r) => [r.nickname, r.ms]),
      [
        ['Ada', 1000],
        ['Bob', 700],
      ],
    );
    const recent = study.leaderboard('r', 800, 10);
    assert.deepEqual(
      recent.map((r) => [r.nickname, r.ms]),
      [
        ['Bob', 400],
        ['Ada', 200],
      ],
    );
  });

  it('limits the leaderboard size', () => {
    const { study, a, b } = setup();
    study.close(study.open(a, 'r', 0), 10);
    study.close(study.open(b, 'r', 0), 20);
    assert.equal(study.leaderboard('r', 0, 1).length, 1);
  });
});
