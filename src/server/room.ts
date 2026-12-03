import {
  DEFAULT_BREAK_MS,
  DEFAULT_DURATION_MS,
  DEFAULT_FOCUS_MS,
  MAX_BREAK_MS,
  MAX_DURATION_MS,
  MAX_FOCUS_MS,
  MIN_DURATION_MS,
  MIN_PHASE_MS,
  type PomodoroPhase,
  type RoomAction,
  type RoomMode,
  type RoomStatus,
} from '../shared/room.ts';

export interface Room {
  slug: string;
  status: RoomStatus;
  /** Full length of the countdown in progress: the timer duration, or the current Pomodoro phase. */
  durationMs: number;
  endTimestamp: number | null;
  remainingMs: number;
  updatedAt: number;
  mode: RoomMode;
  phase: PomodoroPhase;
  focusMs: number;
  breakMs: number;
  /** Focus sessions completed since the Pomodoro cycle began. */
  cycle: number;
}

export type ApplyResult = { ok: true; room: Room } | { ok: false; error: string };

export function createRoom(slug: string, now: number): Room {
  return {
    slug,
    status: 'idle',
    durationMs: DEFAULT_DURATION_MS,
    endTimestamp: null,
    remainingMs: DEFAULT_DURATION_MS,
    updatedAt: now,
    mode: 'timer',
    phase: 'focus',
    focusMs: DEFAULT_FOCUS_MS,
    breakMs: DEFAULT_BREAK_MS,
    cycle: 0,
  };
}

/**
 * Brings a stored room up to date with the clock without any background work.
 * An expired plain timer becomes idle; a running Pomodoro rolls through however many
 * focus and break phases have elapsed. The result is a pure function of `now`.
 */
export function settle(room: Room, now: number): Room {
  if (room.status !== 'running' || room.endTimestamp === null || room.endTimestamp > now) {
    return room;
  }
  if (room.mode === 'timer') {
    return { ...room, status: 'idle', remainingMs: room.durationMs, endTimestamp: null };
  }

  let { phase, cycle, endTimestamp: end } = room;
  // Skip whole cycles arithmetically so a room left running for days does not loop.
  const cycleMs = room.focusMs + room.breakMs;
  const skipped = Math.floor((now - end) / cycleMs);
  end += skipped * cycleMs;
  cycle += skipped;
  while (end <= now) {
    if (phase === 'focus') {
      cycle += 1;
      phase = 'break';
      end += room.breakMs;
    } else {
      phase = 'focus';
      end += room.focusMs;
    }
  }
  return {
    ...room,
    phase,
    cycle,
    endTimestamp: end,
    durationMs: phase === 'focus' ? room.focusMs : room.breakMs,
  };
}

export function applyAction(current: Room, input: RoomAction, now: number): ApplyResult {
  const room = settle(current, now);
  const touched = (next: Partial<Room>): ApplyResult => ({
    ok: true,
    room: { ...room, ...next, updatedAt: now },
  });

  switch (input.action) {
    case 'start': {
      if (room.status === 'running') return touched({});
      const remaining = room.status === 'paused' ? room.remainingMs : room.durationMs;
      return touched({ status: 'running', endTimestamp: now + remaining });
    }
    case 'pause': {
      if (room.status !== 'running' || room.endTimestamp === null) return touched({});
      return touched({
        status: 'paused',
        remainingMs: Math.max(0, room.endTimestamp - now),
        endTimestamp: null,
      });
    }
    case 'reset':
      return room.mode === 'pomodoro'
        ? touched({
            status: 'idle',
            phase: 'focus',
            cycle: 0,
            durationMs: room.focusMs,
            remainingMs: room.focusMs,
            endTimestamp: null,
          })
        : touched({ status: 'idle', remainingMs: room.durationMs, endTimestamp: null });
    case 'set': {
      const ms = input.durationMs;
      if (!Number.isFinite(ms) || ms < MIN_DURATION_MS || ms > MAX_DURATION_MS) {
        return { ok: false, error: 'Duration must be between 5s and 24h' };
      }
      return restart(room, now, Math.round(ms), { mode: 'timer', phase: 'focus', cycle: 0 });
    }
    case 'pomodoro': {
      const { focusMs, breakMs } = input;
      if (
        !Number.isFinite(focusMs) ||
        !Number.isFinite(breakMs) ||
        focusMs < MIN_PHASE_MS ||
        focusMs > MAX_FOCUS_MS ||
        breakMs < MIN_PHASE_MS ||
        breakMs > MAX_BREAK_MS
      ) {
        return { ok: false, error: 'Focus must be 1-180 minutes and break 1-60 minutes' };
      }
      const focus = Math.round(focusMs);
      return restart(room, now, focus, {
        mode: 'pomodoro',
        phase: 'focus',
        cycle: 0,
        focusMs: focus,
        breakMs: Math.round(breakMs),
      });
    }
  }
}

/** Replaces the countdown: a running room keeps running, anything else goes idle. */
function restart(room: Room, now: number, durationMs: number, changes: Partial<Room>): ApplyResult {
  const base = { ...room, ...changes, durationMs, remainingMs: durationMs, updatedAt: now };
  return {
    ok: true,
    room:
      room.status === 'running'
        ? { ...base, status: 'running', endTimestamp: now + durationMs }
        : { ...base, status: 'idle', endTimestamp: null },
  };
}

/** Validates an untrusted request body into a RoomAction. */
export function parseAction(body: unknown): RoomAction | null {
  if (typeof body !== 'object' || body === null) return null;
  const { action, durationMs, focusMs, breakMs } = body as Record<string, unknown>;
  switch (action) {
    case 'start':
    case 'pause':
    case 'reset':
      return { action };
    case 'set':
      return typeof durationMs === 'number' ? { action, durationMs } : null;
    case 'pomodoro':
      return typeof focusMs === 'number' && typeof breakMs === 'number'
        ? { action, focusMs, breakMs }
        : null;
    default:
      return null;
  }
}
