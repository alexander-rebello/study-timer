import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, createRoom, parseAction, type Room } from '../src/server/room.ts';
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

  it('set on a running room restarts it with the new duration', () => {
    let room = apply(createRoom('abc', T0), { action: 'start' }, T0);
    room = apply(room, { action: 'set', durationMs: 90_000 }, T0 + 1_000);
    assert.equal(room.status, 'running');
    assert.equal(room.endTimestamp, T0 + 1_000 + 90_000);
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
