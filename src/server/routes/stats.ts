import {
  GRANULARITIES,
  LEADERBOARD_PERIODS,
  type Granularity,
  type GoalResponse,
  type HistoryResponse,
  type LeaderboardPeriod,
  type LeaderboardResponse,
  type SubjectTotal,
} from '../../shared/api.ts';
import { HttpError, sendJson } from '../http.ts';
import { route, type Route } from '../router.ts';
import {
  buildHistory,
  dailyTotals,
  dayKeyOf,
  historyRangeStart,
  isValidTimeZone,
  periodStart,
  streakStats,
} from '../stats.ts';
import type { SubjectSegment } from '../study-store.ts';
import type { RouteDeps } from './deps.ts';

const LEADERBOARD_SIZE = 20;
const STREAK_LOOKBACK_MS = 800 * 24 * 60 * 60 * 1000;
const NO_SUBJECT = 'No subject';

type SubjectFilter = { kind: 'all' } | { kind: 'none' } | { kind: 'id'; id: number };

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

function subjectFilter(raw: string | null): SubjectFilter {
  if (raw === null) return { kind: 'all' };
  if (raw === 'none') return { kind: 'none' };
  if (/^\d+$/.test(raw)) return { kind: 'id', id: Number(raw) };
  throw new HttpError(400, 'Invalid subject');
}

function matches(filter: SubjectFilter, segment: SubjectSegment): boolean {
  if (filter.kind === 'all') return true;
  return filter.kind === 'none' ? segment.subjectId === null : segment.subjectId === filter.id;
}

export function statsRoutes(d: RouteDeps): Route[] {
  return [
    route('GET', /^\/api\/history$/, ({ req, res, query, now }) => {
      const user = d.sessions.require(req);
      const granularity: Granularity = oneOf(
        query.get('granularity'),
        GRANULARITIES,
        'granularity',
      );
      const timeZone = timeZoneParam(query);
      const filter = subjectFilter(query.get('subject'));

      d.flushIfStale(now);
      const rangeStart = historyRangeStart(now, granularity, timeZone);
      const segments = d.study.segmentsSince(user.id, rangeStart);
      const buckets = buildHistory(
        segments.filter((s) => matches(filter, s)),
        granularity,
        timeZone,
        now,
      );

      const names = new Map(d.subjects.list(user.id).map((s) => [s.id, s.name]));
      const perSubject = new Map<number | null, number>();
      for (const s of segments) {
        const ms = s.endMs - Math.max(s.startMs, rangeStart);
        perSubject.set(s.subjectId, (perSubject.get(s.subjectId) ?? 0) + ms);
      }
      const subjects: SubjectTotal[] = [...perSubject]
        .filter(([, ms]) => ms > 0)
        .map(([id, ms]) => ({
          id,
          name: id === null ? NO_SUBJECT : (names.get(id) ?? NO_SUBJECT),
          ms,
        }))
        .sort((a, b) => b.ms - a.ms);

      const body: HistoryResponse = {
        granularity,
        buckets,
        totalMs: buckets.reduce((sum, b) => sum + b.ms, 0),
        subjects,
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
        const viewer = d.sessions.user(req);
        d.flushIfStale(now);
        const rows = d.study.leaderboard(
          params[0] ?? '',
          periodStart(period, now, timeZone),
          LEADERBOARD_SIZE,
        );
        const body: LeaderboardResponse = {
          period,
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
