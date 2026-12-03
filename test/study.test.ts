import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRoom, type Room } from '../src/server/room.ts';
import { openDatabase } from '../src/server/db.ts';
import { StudyTracker } from '../src/server/study.ts';
import { StudyStore, type SegmentSink } from '../src/server/study-store.ts';
import { SubjectStore } from '../src/server/subjects.ts';
import { UserStore } from '../src/server/users.ts';

interface Recorded {
  userId: number;
  roomKey: string;
  startMs: number;
  endMs: number;
  subjectId: number | null;
}

const T0 = 1_000_000;
const MIN = 60_000;

let segments: Recorded[];
let tracker: StudyTracker;

const sink: SegmentSink = {
  open(userId, roomKey, startMs, subjectId) {
    segments.push({ userId, roomKey, startMs, endMs: startMs, subjectId });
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
    tracker.connect('r', 1, null, idle(), T0);
    assert.equal(segments.length, 0);
    tracker.roomChanged('r', running(T0 + 60 * MIN), T0 + MIN);
    tracker.roomChanged('r', { ...idle(), status: 'paused' }, T0 + 11 * MIN);
    assert.deepEqual(segments, [
      { userId: 1, roomKey: 'r', startMs: T0 + MIN, endMs: T0 + 11 * MIN, subjectId: null },
    ]);
  });

  it('credits a late joiner only from the moment they connect', () => {
    tracker.connect('r', 1, null, running(T0 + 60 * MIN), T0);
    tracker.connect('r', 2, null, running(T0 + 60 * MIN), T0 + 20 * MIN);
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
    tracker.connect('r', 1, null, running(T0 + 60 * MIN), T0);
    tracker.disconnect('r', 1, T0 + 5 * MIN);
    assert.equal(segments[0]?.endMs, T0 + 5 * MIN);
    tracker.heartbeat(T0 + 50 * MIN);
    assert.equal(segments[0].endMs, T0 + 5 * MIN);
  });

  it('counts a user with several tabs once and until the last one closes', () => {
    tracker.connect('r', 1, null, running(T0 + 60 * MIN), T0);
    tracker.connect('r', 1, null, running(T0 + 60 * MIN), T0 + MIN);
    tracker.disconnect('r', 1, T0 + 2 * MIN);
    assert.equal(segments.length, 1);
    tracker.disconnect('r', 1, T0 + 3 * MIN);
    assert.equal(segments[0]?.endMs, T0 + 3 * MIN);
  });

  it('caps credit at the end of the countdown', () => {
    tracker.connect('r', 1, null, running(T0 + 10 * MIN), T0);
    tracker.disconnect('r', 1, T0 + 45 * MIN);
    assert.equal(segments[0]?.endMs, T0 + 10 * MIN);
  });

  it('closes expired segments on heartbeat and persists progress otherwise', () => {
    tracker.connect('r', 1, null, running(T0 + 10 * MIN), T0);
    tracker.heartbeat(T0 + 4 * MIN);
    assert.equal(segments[0]?.endMs, T0 + 4 * MIN);
    tracker.heartbeat(T0 + 30 * MIN);
    assert.equal(segments[0].endMs, T0 + 10 * MIN);
    tracker.heartbeat(T0 + 40 * MIN);
    assert.equal(segments.length, 1);
  });

  it('opens a fresh segment when an expired timer is restarted', () => {
    tracker.connect('r', 1, null, running(T0 + 10 * MIN), T0);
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
    tracker.connect('r', 1, null, running(T0 + 10 * MIN), T0);
    tracker.roomChanged('r', running(T0 + 5 * MIN + 20 * MIN), T0 + 5 * MIN);
    tracker.disconnect('r', 1, T0 + 15 * MIN);
    assert.equal(segments.length, 1);
    assert.equal(segments[0]?.endMs, T0 + 15 * MIN);
  });

  it('keeps rooms independent', () => {
    tracker.connect('a', 1, null, running(T0 + 60 * MIN), T0);
    tracker.roomChanged('b', idle(), T0 + MIN);
    tracker.roomChanged('a', idle(), T0 + 2 * MIN);
    assert.equal(segments.length, 1);
    assert.equal(segments[0]?.roomKey, 'a');
  });

  it('closes everything on shutdown', () => {
    tracker.connect('a', 1, null, running(T0 + 60 * MIN), T0);
    tracker.connect('b', 2, null, running(T0 + 60 * MIN), T0);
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
    study.close(study.open(a, 'r', 1000, null), 1000);
    assert.deepEqual(study.segmentsSince(a, 0), []);
  });

  it("returns a user's segments that end after the cutoff", () => {
    const { study, a, b } = setup();
    study.close(study.open(a, 'r', 100, null), 200);
    study.close(study.open(a, 'r', 1000, null), 2000);
    study.close(study.open(b, 'r', 1000, null), 2000);
    assert.deepEqual(study.segmentsSince(a, 500), [
      { startMs: 1000, endMs: 2000, subjectId: null },
    ]);
  });

  it("ranks the room's members by everything they studied, in any room", () => {
    const { study, a, b } = setup();
    study.close(study.open(a, 'r', 0, null), 1000);
    study.close(study.open(b, 'r', 500, null), 1200);
    study.close(study.open(b, 'other', 2000, null), 2600);
    const all = study.leaderboard('r', 0, 10);
    assert.deepEqual(
      all.map((r) => [r.nickname, r.ms]),
      [
        ['Bob', 1300],
        ['Ada', 1000],
      ],
    );
  });

  it('lists only people who have studied in the room, even if others studied more elsewhere', () => {
    const { study, a, b } = setup();
    study.close(study.open(a, 'r', 0, null), 100);
    study.close(study.open(b, 'elsewhere', 0, null), 99_999);
    assert.deepEqual(
      study.leaderboard('r', 0, 10).map((r) => r.nickname),
      ['Ada'],
    );
  });

  it('clamps segments that straddle the start of the period', () => {
    const { study, a, b } = setup();
    study.close(study.open(a, 'r', 0, null), 1000);
    study.close(study.open(b, 'r', 500, null), 1200);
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
    study.close(study.open(a, 'r', 0, null), 10);
    study.close(study.open(b, 'r', 0, null), 20);
    assert.equal(study.leaderboard('r', 0, 1).length, 1);
  });
});

describe('StudyTracker subjects, pomodoro and removal', () => {
  it("tags new segments with the connected user's subject", () => {
    tracker.connect('r', 1, 7, running(T0 + 60 * MIN), T0);
    assert.equal(segments[0]?.subjectId, 7);
  });

  it('splits ongoing study when the subject changes', () => {
    tracker.connect('r', 1, 7, running(T0 + 60 * MIN), T0);
    tracker.setSubject(1, 8, T0 + 10 * MIN);
    tracker.setSubject(1, 8, T0 + 11 * MIN);
    tracker.disconnect('r', 1, T0 + 25 * MIN);
    assert.deepEqual(
      segments.map((s) => [s.subjectId, s.startMs - T0, s.endMs - T0]),
      [
        [7, 0, 10 * MIN],
        [8, 10 * MIN, 25 * MIN],
      ],
    );
  });

  it('does not credit break phases of a pomodoro', () => {
    const base = { ...createRoom('r', T0), mode: 'pomodoro' as const };
    tracker.connect(
      'r',
      1,
      null,
      { ...base, status: 'running', phase: 'break', endTimestamp: T0 + 5 * MIN },
      T0,
    );
    assert.equal(segments.length, 0);
    tracker.roomChanged(
      'r',
      { ...base, status: 'running', phase: 'focus', endTimestamp: T0 + 30 * MIN },
      T0 + 5 * MIN,
    );
    assert.equal(segments.length, 1);
    tracker.roomChanged(
      'r',
      { ...base, status: 'running', phase: 'break', endTimestamp: T0 + 35 * MIN },
      T0 + 30 * MIN,
    );
    assert.equal(segments[0]?.endMs, T0 + 30 * MIN);
    assert.equal(segments.length, 1);
  });

  it('reports who is being credited', () => {
    tracker.connect('r', 1, null, running(T0 + 60 * MIN), T0);
    tracker.connect('r', 2, null, running(T0 + 60 * MIN), T0);
    tracker.disconnect('r', 2, T0 + MIN);
    assert.deepEqual([...tracker.studying('r', T0 + 2 * MIN)], [1]);
    assert.deepEqual([...tracker.studying('r', T0 + 90 * MIN)], []);
  });

  it('stops tracking a deleted user and reports their rooms', () => {
    tracker.connect('a', 1, null, running(T0 + 60 * MIN), T0);
    tracker.connect('b', 1, null, idle(), T0);
    tracker.connect('a', 2, null, running(T0 + 60 * MIN), T0);
    assert.deepEqual(tracker.removeUser(1, T0 + 3 * MIN).sort(), ['a', 'b']);
    assert.equal(segments[0]?.endMs, T0 + 3 * MIN);
    tracker.roomChanged('a', running(T0 + 90 * MIN), T0 + 4 * MIN);
    assert.equal(segments.filter((s) => s.userId === 1).length, 1);
    assert.equal(segments.filter((s) => s.userId === 2).length, 1);
  });
});

describe('SubjectStore and account deletion', () => {
  it('creates, lists and deletes subjects per user, keeping study time untagged', () => {
    const db = openDatabase(':memory:');
    const users = new UserStore(db);
    const subjects = new SubjectStore(db);
    const study = new StudyStore(db);
    const ada = users.createUser('a@x.io', 'Ada', 'ada', 0).id;
    const bob = users.createUser('b@x.io', 'Bob', 'bob', 0).id;

    const maths = subjects.create(ada, 'Maths', 'maths', 1);
    subjects.create(ada, 'Art', 'art', 2);
    subjects.create(bob, 'Maths', 'maths', 3);
    assert.deepEqual(
      subjects.list(ada).map((s) => s.name),
      ['Art', 'Maths'],
    );
    assert.ok(subjects.exists(ada, 'maths'));
    assert.equal(subjects.get(bob, maths.id), undefined, 'subjects are private to their owner');

    study.close(study.open(ada, 'r', 0, maths.id), 1000);
    users.setActiveSubject(ada, maths.id);
    assert.equal(users.findById(ada)?.activeSubjectId, maths.id);
    assert.equal(subjects.delete(bob, maths.id), false);
    assert.equal(subjects.delete(ada, maths.id), true);
    assert.equal(study.segmentsSince(ada, 0)[0]?.subjectId, null);
    assert.equal(users.findById(ada)?.activeSubjectId, null);
  });

  it('deleting a user removes their sessions, subjects and study time but not others', () => {
    const db = openDatabase(':memory:');
    const users = new UserStore(db);
    const subjects = new SubjectStore(db);
    const study = new StudyStore(db);
    const ada = users.createUser('a@x.io', 'Ada', 'ada', 0);
    const bob = users.createUser('b@x.io', 'Bob', 'bob', 0);
    users.createSession('hash', ada.id, 10_000);
    users.putCode('a@x.io', 'code', 10_000);
    subjects.create(ada.id, 'Maths', 'maths', 1);
    study.close(study.open(ada.id, 'r', 0, null), 1000);
    study.close(study.open(bob.id, 'r', 0, null), 1000);

    users.deleteUser(ada.id, ada.email);
    assert.equal(users.findById(ada.id), undefined);
    assert.equal(users.findSession('hash', 0), undefined);
    assert.equal(users.getCode('a@x.io'), undefined);
    assert.deepEqual(subjects.list(ada.id), []);
    assert.deepEqual(study.segmentsSince(ada.id, 0), []);
    assert.equal(study.segmentsSince(bob.id, 0).length, 1);
    assert.ok(users.nicknameOwner('ada') === undefined, 'the nickname is free again');
  });
});
