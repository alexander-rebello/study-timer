import {
  DEFAULT_DURATION_MS,
  MAX_DURATION_MS,
  MIN_DURATION_MS,
  type RoomAction,
  type RoomStatus,
} from '../shared/room.ts';

export interface Room {
  slug: string;
  status: RoomStatus;
  durationMs: number;
  endTimestamp: number | null;
  remainingMs: number;
  updatedAt: number;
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
  };
}

/** A running timer that already passed zero is equivalent to a fresh idle timer. */
function normalize(room: Room, now: number): Room {
  if (room.status === 'running' && room.endTimestamp !== null && room.endTimestamp <= now) {
    return { ...room, status: 'idle', remainingMs: room.durationMs, endTimestamp: null };
  }
  return room;
}

export function applyAction(current: Room, input: RoomAction, now: number): ApplyResult {
  const room = normalize(current, now);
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
      return touched({ status: 'idle', remainingMs: room.durationMs, endTimestamp: null });
    case 'set': {
      const ms = input.durationMs;
      if (!Number.isFinite(ms) || ms < MIN_DURATION_MS || ms > MAX_DURATION_MS) {
        return { ok: false, error: 'Duration must be between 5s and 24h' };
      }
      const durationMs = Math.round(ms);
      return room.status === 'running'
        ? touched({ durationMs, remainingMs: durationMs, endTimestamp: now + durationMs })
        : touched({ status: 'idle', durationMs, remainingMs: durationMs, endTimestamp: null });
    }
  }
}

/** Validates an untrusted request body into a RoomAction. */
export function parseAction(body: unknown): RoomAction | null {
  if (typeof body !== 'object' || body === null) return null;
  const { action, durationMs } = body as Record<string, unknown>;
  switch (action) {
    case 'start':
    case 'pause':
    case 'reset':
      return { action };
    case 'set':
      return typeof durationMs === 'number' ? { action, durationMs } : null;
    default:
      return null;
  }
}
