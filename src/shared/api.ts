import type { UserSettings } from './settings.ts';

export interface UserInfo {
  email: string;
  nickname: string;
  dailyGoalMinutes: number | null;
}

export const GOAL_MIN_MINUTES = 5;
export const GOAL_MAX_MINUTES = 24 * 60;

export interface GoalResponse {
  goalMinutes: number | null;
  todayMs: number;
  /** Consecutive days reaching the goal (any studied time if no goal is set), still alive if yesterday counts. */
  currentStreak: number;
  /** True when today already counts toward the streak; false when it is only waiting on today. */
  streakActive: boolean;
  bestStreak: number;
}

export interface MeResponse {
  user: UserInfo | null;
  /** False when the server has no way to send login emails; the UI then hides accounts. */
  authEnabled: boolean;
  /** Saved preferences of the signed-in user; null before they first save any. */
  settings: UserSettings | null;
  /** The build the server is running; pages without a live stream compare it with their own. */
  version: string;
}

export const GRANULARITIES = ['day', 'week', 'month', 'year'] as const;
export type Granularity = (typeof GRANULARITIES)[number];

export const HISTORY_RANGES = ['week', 'month', 'halfyear', 'year', 'all'] as const;
export type HistoryRange = (typeof HISTORY_RANGES)[number];

/** Bucket size and how many buckets a history range shows, ending with the current one. */
export interface HistoryPlan {
  granularity: Granularity;
  count: number;
}

/** Ranges with a fixed window. "all" depends on when the person first studied. */
export const FIXED_HISTORY_PLANS: Readonly<Record<Exclude<HistoryRange, 'all'>, HistoryPlan>> = {
  week: { granularity: 'day', count: 7 },
  month: { granularity: 'day', count: 30 },
  halfyear: { granularity: 'week', count: 26 },
  year: { granularity: 'month', count: 12 },
};

export interface HistoryBucket {
  /** Local calendar start of the bucket: YYYY-MM-DD (day, week: Monday), YYYY-MM (month), YYYY (year). */
  key: string;
  ms: number;
}

export interface HistoryResponse {
  range: HistoryRange;
  granularity: Granularity;
  buckets: HistoryBucket[];
  totalMs: number;
}

/** How a person relates to you: a friend, someone who asked you, or someone you asked. */
export type FriendStatus = 'friend' | 'incoming' | 'outgoing';

export interface FriendEntry {
  nickname: string;
  status: FriendStatus;
}

export interface FriendsResponse {
  friends: FriendEntry[];
}

export const FRIEND_REQUEST_LIMIT = 30;

export const LEADERBOARD_SCOPES = ['room', 'friends'] as const;
export type LeaderboardScope = (typeof LEADERBOARD_SCOPES)[number];

export const LEADERBOARD_PERIODS = ['day', 'week', 'month', 'all'] as const;
export type LeaderboardPeriod = (typeof LEADERBOARD_PERIODS)[number];

export interface LeaderboardEntry {
  rank: number;
  nickname: string;
  ms: number;
  isYou: boolean;
}

export interface LeaderboardResponse {
  period: LeaderboardPeriod;
  scope: LeaderboardScope;
  entries: LeaderboardEntry[];
}

export interface ErrorResponse {
  error: string;
}

export const NICKNAME_MIN = 2;
export const NICKNAME_MAX = 24;
export const NICKNAME_PATTERN = /^[\p{L}\p{N}_. -]+$/u;
export const LOGIN_CODE_LENGTH = 6;
