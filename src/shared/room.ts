export type RoomStatus = 'idle' | 'running' | 'paused';
export type RoomMode = 'timer' | 'pomodoro';
export type PomodoroPhase = 'focus' | 'break';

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
  mode: RoomMode;
  /** Current Pomodoro phase; always 'focus' in plain timer mode. */
  phase: PomodoroPhase;
  focusMs: number;
  breakMs: number;
  /** Completed focus sessions since the Pomodoro cycle was started or reset. */
  cycle: number;
  /** Build the server is serving; a tab running another build reloads itself. */
  version: string;
}

export type RoomAction =
  | { action: 'start' }
  | { action: 'pause' }
  | { action: 'reset' }
  | { action: 'set'; durationMs: number }
  | { action: 'pomodoro'; focusMs: number; breakMs: number };

export const SLUG_PATTERN = /^[a-zA-Z0-9_-]{1,32}$/;

/** Paths the app itself uses or may use later; they can never be room names. */
export const RESERVED_SLUGS: readonly string[] = [
  'about',
  'account',
  'admin',
  'api',
  'app',
  'assets',
  'dashboard',
  'help',
  'history',
  'home',
  'index',
  'leaderboard',
  'login',
  'logout',
  'me',
  'new',
  'personal',
  'privacy',
  'profile',
  'register',
  'room',
  'rooms',
  'settings',
  'signin',
  'signup',
  'stats',
  'static',
  'support',
  'terms',
  'timer',
];

export function isReservedSlug(slug: string): boolean {
  return RESERVED_SLUGS.includes(slug.toLowerCase());
}

/** A name someone may use for a shared room. */
export function isRoomName(slug: string): boolean {
  return SLUG_PATTERN.test(slug) && !isReservedSlug(slug);
}

export const MIN_DURATION_MS = 5 * 1000;
export const MAX_DURATION_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_DURATION_MS = 60 * 60 * 1000;

export const MIN_PHASE_MS = 60 * 1000;
export const MAX_FOCUS_MS = 3 * 60 * 60 * 1000;
export const MAX_BREAK_MS = 60 * 60 * 1000;
export const DEFAULT_FOCUS_MS = 25 * 60 * 1000;
export const DEFAULT_BREAK_MS = 5 * 60 * 1000;

export interface PresenceMember {
  nickname: string;
  /** True while the person is connected and the room's focus timer is running. */
  studying: boolean;
}

/** Who is in a shared room right now. Sent as an SSE `presence` event. */
export interface PresenceInfo {
  /** Signed-in people, studying first, capped at PRESENCE_MEMBER_LIMIT. */
  members: PresenceMember[];
  /** Connections from visitors who are not signed in. */
  anonymous: number;
  /** Signed-in people beyond the cap. */
  more: number;
}

export const PRESENCE_MEMBER_LIMIT = 50;
