import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, createRoom, parseAction, settle, type Room } from '../src/server/room.ts';
import { DEFAULT_DURATION_MS, type RoomAction } from '../src/shared/room.ts';

const T0 = 1_000_000;

function apply(room: Room, action: RoomAction, now: number): Room {
  const result = applyAction(room, action, now);
  assert.ok(result.ok, 'expected action to succeed');
  return result.room;
}

describe('applyAction', () => {
  it('starts an idle room from its full duration', () => {
    const room = apply(createRoom('abc', T0), { action: 'start' }, T0);
    assert.equal(room.status, 'running');
    assert.equal(room.endTimestamp, T0 + DEFAULT_DURATION_MS);
  });

  it('pauses and resumes keeping the remaining time', () => {
    let room = apply(createRoom('abc', T0), { action: 'start' }, T0);
    room = apply(room, { action: 'pause' }, T0 + 10_000);
    assert.equal(room.status, 'paused');
    assert.equal(room.remainingMs, DEFAULT_DURATION_MS - 10_000);
    assert.equal(room.endTimestamp, null);
    room = apply(room, { action: 'start' }, T0 + 50_000);
    assert.equal(room.endTimestamp, T0 + 50_000 + DEFAULT_DURATION_MS - 10_000);
  });

  it('treats start on a running room as a no-op instead of restarting', () => {
    const running = apply(createRoom('abc', T0), { action: 'start' }, T0);
    const again = apply(running, { action: 'start' }, T0 + 30_000);
    assert.equal(again.endTimestamp, running.endTimestamp);
  });

  it('restarts a timer that already expired', () => {
    const running = apply(createRoom('abc', T0), { action: 'start' }, T0);
    const later = T0 + DEFAULT_DURATION_MS + 5_000;
    const restarted = apply(running, { action: 'start' }, later);
    assert.equal(restarted.endTimestamp, later + DEFAULT_DURATION_MS);
  });

  it('ignores pause on a non-running room', () => {
    const idle = createRoom('abc', T0);
    const room = apply(idle, { action: 'pause' }, T0);
    assert.equal(room.status, 'idle');
  });

  it('resets to the configured duration', () => {
    let room = apply(createRoom('abc', T0), { action: 'set', durationMs: 120_000 }, T0);
    room = apply(room, { action: 'start' }, T0);
    room = apply(room, { action: 'reset' }, T0 + 1_000);
    assert.equal(room.status, 'idle');
    assert.equal(room.remainingMs, 120_000);
    assert.equal(room.endTimestamp, null);
  });

  it('set on a running room stops it at the new duration', () => {
    let room = apply(createRoom('abc', T0), { action: 'start' }, T0);
    room = apply(room, { action: 'set', durationMs: 90_000 }, T0 + 1_000);
    assert.equal(room.status, 'idle');
    assert.equal(room.endTimestamp, null);
    assert.equal(room.remainingMs, 90_000);
  });

  it('set on a paused room makes it idle', () => {
    let room = apply(createRoom('abc', T0), { action: 'start' }, T0);
    room = apply(room, { action: 'pause' }, T0 + 1_000);
    room = apply(room, { action: 'set', durationMs: 90_000 }, T0 + 2_000);
    assert.equal(room.status, 'idle');
    assert.equal(room.remainingMs, 90_000);
  });

  it('rejects out-of-range durations', () => {
    for (const durationMs of [4_999, 24 * 60 * 60 * 1000 + 1, Number.NaN, Infinity]) {
      const result = applyAction(createRoom('abc', T0), { action: 'set', durationMs }, T0);
      assert.equal(result.ok, false);
    }
  });

  it('bumps updatedAt', () => {
    const room = apply(createRoom('abc', T0), { action: 'reset' }, T0 + 42);
    assert.equal(room.updatedAt, T0 + 42);
  });
});

describe('parseAction', () => {
  it('accepts valid actions', () => {
    assert.deepEqual(parseAction({ action: 'start' }), { action: 'start' });
    assert.deepEqual(parseAction({ action: 'set', durationMs: 60_000 }), {
      action: 'set',
      durationMs: 60_000,
    });
  });

  it('rejects malformed input', () => {
    for (const body of [
      null,
      'start',
      42,
      [],
      {},
      { action: 'explode' },
      { action: 'set' },
      { action: 'set', durationMs: '5' },
    ]) {
      assert.equal(parseAction(body), null, JSON.stringify(body));
    }
  });
});

describe('pomodoro', () => {
  const FOCUS = 25 * 60_000;
  const BREAK = 5 * 60_000;

  function pomodoro(now = T0): Room {
    return apply(
      createRoom('abc', T0),
      { action: 'pomodoro', focusMs: FOCUS, breakMs: BREAK },
      now,
    );
  }

  it('configures an idle focus phase', () => {
    const room = pomodoro();
    assert.equal(room.mode, 'pomodoro');
    assert.equal(room.phase, 'focus');
    assert.equal(room.status, 'idle');
    assert.equal(room.durationMs, FOCUS);
    assert.equal(room.remainingMs, FOCUS);
    assert.equal(room.cycle, 0);
  });

  it('starts the focus phase and rolls into a break at the boundary', () => {
    const running = apply(pomodoro(), { action: 'start' }, T0);
    assert.equal(running.endTimestamp, T0 + FOCUS);
    const duringFocus = settle(running, T0 + FOCUS - 1);
    assert.equal(duringFocus.phase, 'focus');
    const inBreak = settle(running, T0 + FOCUS);
    assert.equal(inBreak.phase, 'break');
    assert.equal(inBreak.cycle, 1);
    assert.equal(inBreak.endTimestamp, T0 + FOCUS + BREAK);
    assert.equal(inBreak.durationMs, BREAK);
    assert.equal(inBreak.status, 'running');
  });

  it('alternates indefinitely and counts completed focus sessions', () => {
    const running = apply(pomodoro(), { action: 'start' }, T0);
    const later = settle(running, T0 + FOCUS + BREAK + 10 * 60_000);
    assert.equal(later.phase, 'focus');
    assert.equal(later.cycle, 1);
    assert.equal(later.endTimestamp, T0 + 2 * FOCUS + BREAK);
  });

  it('catches up over a long absence exactly like stepping phase by phase', () => {
    const running = apply(pomodoro(), { action: 'start' }, T0);
    for (const minutes of [29, 30, 31, 59, 61, 200, 1000, 5000, 100_000]) {
      const jumped = settle(running, T0 + minutes * 60_000);
      let stepped = running;
      for (let t = 0; t <= minutes; t++) stepped = settle(stepped, T0 + t * 60_000);
      assert.deepEqual(jumped, stepped, `after ${String(minutes)} minutes`);
    }
  });

  it('pauses and resumes within a break', () => {
    const running = apply(pomodoro(), { action: 'start' }, T0);
    const breakAt = T0 + FOCUS + 60_000;
    const paused = apply(running, { action: 'pause' }, breakAt);
    assert.equal(paused.phase, 'break');
    assert.equal(paused.remainingMs, BREAK - 60_000);
    const resumed = apply(paused, { action: 'start' }, breakAt + 10 * 60_000);
    assert.equal(resumed.endTimestamp, breakAt + 10 * 60_000 + BREAK - 60_000);
  });

  it('resets to a fresh focus phase', () => {
    const running = apply(pomodoro(), { action: 'start' }, T0);
    const reset = apply(running, { action: 'reset' }, T0 + FOCUS + 2 * 60_000);
    assert.equal(reset.status, 'idle');
    assert.equal(reset.phase, 'focus');
    assert.equal(reset.cycle, 0);
    assert.equal(reset.remainingMs, FOCUS);
    assert.equal(reset.mode, 'pomodoro');
  });

  it('leaves pomodoro mode when a plain duration is set', () => {
    const room = apply(pomodoro(), { action: 'set', durationMs: 30 * 60_000 }, T0);
    assert.equal(room.mode, 'timer');
    assert.equal(room.phase, 'focus');
    assert.equal(room.durationMs, 30 * 60_000);
  });

  it('stops a running room when reconfigured', () => {
    const running = apply(pomodoro(), { action: 'start' }, T0);
    const room = apply(
      running,
      { action: 'pomodoro', focusMs: 50 * 60_000, breakMs: 10 * 60_000 },
      T0 + 1000,
    );
    assert.equal(room.status, 'idle');
    assert.equal(room.endTimestamp, null);
    assert.equal(room.remainingMs, 50 * 60_000);
  });

  it('rejects out-of-range phase lengths', () => {
    const cases: [number, number][] = [
      [59_999, BREAK],
      [181 * 60_000, BREAK],
      [FOCUS, 59_999],
      [FOCUS, 61 * 60_000],
      [Number.NaN, BREAK],
    ];
    for (const [focusMs, breakMs] of cases) {
      const result = applyAction(
        createRoom('abc', T0),
        { action: 'pomodoro', focusMs, breakMs },
        T0,
      );
      assert.equal(result.ok, false, `${String(focusMs)}/${String(breakMs)}`);
    }
  });

  it('parses pomodoro actions', () => {
    assert.deepEqual(parseAction({ action: 'pomodoro', focusMs: 1, breakMs: 2 }), {
      action: 'pomodoro',
      focusMs: 1,
      breakMs: 2,
    });
    assert.equal(parseAction({ action: 'pomodoro', focusMs: 1 }), null);
  });
});
