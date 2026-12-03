export type RoomStatus = 'idle' | 'running' | 'paused';

/** Room state as broadcast to clients over SSE. */
export interface RoomSnapshot {
  slug: string;
  status: RoomStatus;
  durationMs: number;
  /** Server-clock epoch ms at which a running timer hits zero; null unless running. */
  endTimestamp: number | null;
  /** Remaining time for idle/paused rooms. Meaningless while running. */
  remainingMs: number;
  /** Server clock at send time, used by clients to correct for clock skew. */
  serverNow: number;
}

export type RoomAction =
  | { action: 'start' }
  | { action: 'pause' }
  | { action: 'reset' }
  | { action: 'set'; durationMs: number };

export const SLUG_PATTERN = /^[a-zA-Z0-9_-]{1,32}$/;

export const MIN_DURATION_MS = 5 * 1000;
export const MAX_DURATION_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_DURATION_MS = 60 * 60 * 1000;
