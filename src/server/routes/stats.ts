import {
  HISTORY_RANGES,
  LEADERBOARD_PERIODS,
  LEADERBOARD_SCOPES,
  type HistoryRange,
  type GoalResponse,
  type HistoryResponse,
  type LeaderboardPeriod,
  type LeaderboardResponse,
  type LeaderboardScope,
} from '../../shared/api.ts';
import { HttpError, sendJson } from '../http.ts';
import { route, type Route } from '../router.ts';
import {
  buildHistory,
  dailyTotals,
  dayKeyOf,
  historyPlan,
  historyRangeStart,
  isValidTimeZone,
  periodStart,
  streakStats,
} from '../stats.ts';
import type { RouteDeps } from './deps.ts';

const LEADERBOARD_SIZE = 20;
const STREAK_LOOKBACK_MS = 800 * 24 * 60 * 60 * 1000;

function oneOf<T extends string>(value: string | null, allowed: readonly T[], name: string): T {
  const match = allowed.find((candidate) => candidate === value);
  if (match === undefined) throw new HttpError(400, `Invalid ${name}`);
  return match;
}

function timeZoneParam(query: URLSearchParams): string {
  const tz = query.get('tz') ?? 'UTC';
  if (!isValidTimeZone(tz)) throw new HttpError(400, 'Invalid time zone');
  return tz;
}

export function statsRoutes(d: RouteDeps): Route[] {
  return [
    route('GET', /^\/api\/history$/, ({ req, res, query, now }) => {
      const user = d.sessions.require(req);
      const range: HistoryRange = oneOf(query.get('range'), HISTORY_RANGES, 'range');
      const timeZone = timeZoneParam(query);

      d.flushIfStale(now);
      const plan = historyPlan(range, now, timeZone, d.study.firstStartMs(user.id));
      const segments = d.study.segmentsSince(user.id, historyRangeStart(now, plan, timeZone));
      const buckets = buildHistory(segments, plan, timeZone, now);
      const body: HistoryResponse = {
        range,
        granularity: plan.granularity,
        buckets,
        totalMs: buckets.reduce((sum, b) => sum + b.ms, 0),
      };
      sendJson(res, 200, body);
      return Promise.resolve();
    }),

    route('GET', /^\/api\/goal$/, ({ req, res, query, now }) => {
      const user = d.sessions.require(req);
      const timeZone = timeZoneParam(query);
      d.flushIfStale(now);
      const totals = dailyTotals(
        d.study.segmentsSince(user.id, now - STREAK_LOOKBACK_MS),
        timeZone,
      );
      const today = dayKeyOf(now, timeZone);
      // Without a goal, any studied minute keeps the streak going.
      const threshold = (user.dailyGoalMin ?? 1) * 60_000;
      const streak = streakStats(totals, threshold, today);
      const body: GoalResponse = {
        goalMinutes: user.dailyGoalMin,
        todayMs: totals.get(today) ?? 0,
        currentStreak: streak.current,
        streakActive: (totals.get(today) ?? 0) >= threshold,
        bestStreak: streak.best,
      };
      sendJson(res, 200, body);
      return Promise.resolve();
    }),

    route(
      'GET',
      /^\/api\/leaderboard\/([a-zA-Z0-9_-]{1,32})$/,
      ({ req, res, params, query, now }) => {
        const period: LeaderboardPeriod = oneOf(query.get('period'), LEADERBOARD_PERIODS, 'period');
        const timeZone = timeZoneParam(query);
        const scope: LeaderboardScope =
          query.get('scope') === null
            ? 'room'
            : oneOf(query.get('scope'), LEADERBOARD_SCOPES, 'scope');
        const viewer = scope === 'friends' ? d.sessions.require(req) : d.sessions.user(req);
        d.flushIfStale(now);
        const since = periodStart(period, now, timeZone);
        const rows =
          scope === 'friends' && viewer
            ? d.study.friendsLeaderboard(viewer.id, since, LEADERBOARD_SIZE)
            : d.study.leaderboard(params[0] ?? '', since, LEADERBOARD_SIZE);
        const body: LeaderboardResponse = {
          period,
          scope,
          entries: rows.map((row, i) => ({
            rank: i + 1,
            nickname: row.nickname,
            ms: row.ms,
            isYou: row.userId === viewer?.id,
          })),
        };
        sendJson(res, 200, body);
        return Promise.resolve();
      },
    ),
  ];
}
