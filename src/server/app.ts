import crypto from 'node:crypto';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import {
  GRANULARITIES,
  LEADERBOARD_PERIODS,
  type Granularity,
  type HistoryResponse,
  type LeaderboardPeriod,
  type LeaderboardResponse,
  type MeResponse,
  type UserInfo,
} from '../shared/api.ts';
import type { RoomSnapshot } from '../shared/room.ts';
import { AuthService, SESSION_TTL_MS } from './auth.ts';
import {
  HttpError,
  clientIp,
  isSecureRequest,
  parseCookies,
  readJson,
  sendJson,
  sendText,
  serializeCookie,
} from './http.ts';
import { SseHub } from './hub.ts';
import type { Mailer } from './mailer.ts';
import { RateLimiter } from './ratelimit.ts';
import { applyAction, createRoom, parseAction, type Room } from './room.ts';
import { randomSlug } from './slug.ts';
import { buildHistory, historyRangeStart, isValidTimeZone, periodStart } from './stats.ts';
import { loadStatic, type StaticFile } from './static.ts';
import type { RoomStore } from './store.ts';
import { StudyTracker } from './study.ts';
import type { StudyStore } from './study-store.ts';
import type { User, UserStore } from './users.ts';

const DEFAULT_ROOM_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_KEEPALIVE_MS = 25_000;
const LEADERBOARD_SIZE = 20;
const FLUSH_MIN_INTERVAL_MS = 5_000;
const HOUR_MS = 60 * 60 * 1000;
const YEAR_SECONDS = 365 * 24 * 60 * 60;
const SESSION_COOKIE = 'st_session';
const PRIVATE_ID_COOKIE = 'st_pid';
const PRIVATE_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const SLUG = '([a-zA-Z0-9_-]{1,32})';

export interface AppOptions {
  store: RoomStore;
  users: UserStore;
  study: StudyStore;
  /** Null disables accounts: the timer keeps working but nobody can sign in. */
  mailer: Mailer | null;
  staticDir: string;
  roomTtlMs?: number;
  keepaliveMs?: number;
  /** Trust X-Real-IP from a reverse proxy when rate limiting by client address. */
  trustProxy?: boolean;
  /** Per-IP hourly limits for requesting and verifying login codes. */
  authRateLimits?: { request: number; verify: number };
  now?: () => number;
}

export interface App {
  server: http.Server;
  /** Persists progress of in-flight study segments; call periodically. */
  heartbeat: () => void;
  close: () => Promise<void>;
}

interface Ctx {
  req: IncomingMessage;
  res: ServerResponse;
  params: string[];
  query: URLSearchParams;
  now: number;
}

interface Route {
  method: string;
  pattern: RegExp;
  handle: (ctx: Ctx) => Promise<void>;
}

function route(method: string, pattern: RegExp, handle: (ctx: Ctx) => Promise<void>): Route {
  return { method, pattern, handle };
}

/** Identifies the room a request addresses: a shared slug, or the caller's personal room. */
interface RoomTarget {
  key: string;
  isPrivate: boolean;
}

function snapshot(room: Room, target: RoomTarget, now: number): RoomSnapshot {
  return {
    // The private key embeds an account or browser id, so it is never sent to clients.
    slug: target.isPrivate ? 'private' : room.slug,
    status: room.status,
    durationMs: room.durationMs,
    endTimestamp: room.endTimestamp,
    remainingMs: room.remainingMs,
    serverNow: now,
  };
}

function sendFile(res: ServerResponse, file: StaticFile, cacheControl: string): void {
  res.writeHead(200, { 'Content-Type': file.contentType, 'Cache-Control': cacheControl });
  res.end(file.body);
}

function userInfo(user: User): UserInfo {
  return { email: user.email, nickname: user.nickname };
}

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

export function createApp(options: AppOptions): App {
  const { store, users, study, staticDir } = options;
  const clock = options.now ?? Date.now;
  const roomTtlMs = options.roomTtlMs ?? DEFAULT_ROOM_TTL_MS;
  const hub = new SseHub(options.keepaliveMs ?? DEFAULT_KEEPALIVE_MS);
  const tracker = new StudyTracker(study);
  const auth = options.mailer
    ? new AuthService({ store: users, mailer: options.mailer, now: clock })
    : null;
  const requestLimiter = new RateLimiter(options.authRateLimits?.request ?? 10, HOUR_MS);
  const verifyLimiter = new RateLimiter(options.authRateLimits?.verify ?? 30, HOUR_MS);
  const trustProxy = options.trustProxy ?? false;
  const { index, assets } = loadStatic(staticDir);
  let lastFlush = 0;

  function requireAuth(): AuthService {
    if (!auth) throw new HttpError(503, 'Accounts are not enabled on this server');
    return auth;
  }

  function sessionToken(req: IncomingMessage): string | undefined {
    return parseCookies(req.headers.cookie).get(SESSION_COOKIE);
  }

  function currentUser(req: IncomingMessage): User | undefined {
    const token = sessionToken(req);
    return auth && token ? auth.userForToken(token) : undefined;
  }

  function requireUser(req: IncomingMessage): User {
    const user = currentUser(req);
    if (!user) throw new HttpError(401, 'Sign in required');
    return user;
  }

  /**
   * Signed-in users get one personal room that follows them across devices. Anonymous visitors
   * get one tied to a random cookie. Keys start with "~", which no public slug can contain.
   */
  function privateTarget(req: IncomingMessage, res: ServerResponse): RoomTarget {
    const user = currentUser(req);
    if (user) return { key: `~u${String(user.id)}`, isPrivate: true };
    let pid = parseCookies(req.headers.cookie).get(PRIVATE_ID_COOKIE);
    if (pid === undefined || !PRIVATE_ID_PATTERN.test(pid)) {
      pid = crypto.randomBytes(16).toString('base64url');
      res.appendHeader(
        'Set-Cookie',
        serializeCookie(PRIVATE_ID_COOKIE, pid, {
          maxAgeSeconds: YEAR_SECONDS,
          secure: isSecureRequest(req),
        }),
      );
    }
    return { key: `~a${pid}`, isPrivate: true };
  }

  function loadRoom(key: string, now: number): Room {
    const stored = store.load(key);
    return stored && now - stored.updatedAt <= roomTtlMs ? stored : createRoom(key, now);
  }

  /** Flushing on every read keeps totals fresh without letting readers trigger unbounded writes. */
  function flushIfStale(now: number): void {
    if (now - lastFlush >= FLUSH_MIN_INTERVAL_MS) {
      tracker.heartbeat(now);
      lastFlush = now;
    }
  }

  function openEvents({ req, res, now }: Ctx, target: RoomTarget): void {
    const user = currentUser(req);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      // Disables response buffering in nginx so events are delivered immediately.
      'X-Accel-Buffering': 'no',
    });
    const room = loadRoom(target.key, now);
    res.write(`data: ${JSON.stringify(snapshot(room, target, now))}\n\n`);
    hub.subscribe(target.key, res);
    if (user) {
      tracker.connect(target.key, user.id, room, now);
      res.on('close', () => {
        tracker.disconnect(target.key, user.id, clock());
      });
    }
  }

  async function applyRoomAction({ req, res, now }: Ctx, target: RoomTarget): Promise<void> {
    const action = parseAction(await readJson(req));
    if (!action) throw new HttpError(400, 'Unknown action');

    const result = applyAction(loadRoom(target.key, now), action, now);
    if (!result.ok) throw new HttpError(400, result.error);

    store.save(result.room);
    tracker.roomChanged(target.key, result.room, now);
    hub.publish(target.key, snapshot(result.room, target, now));
    sendJson(res, 200, { ok: true });
  }

  function setSessionCookie(
    req: IncomingMessage,
    res: ServerResponse,
    token: string,
    maxAgeMs: number,
  ): void {
    res.appendHeader(
      'Set-Cookie',
      serializeCookie(SESSION_COOKIE, token, {
        maxAgeSeconds: Math.floor(maxAgeMs / 1000),
        secure: isSecureRequest(req),
      }),
    );
  }

  function enforce(limiter: RateLimiter, { req, now }: Ctx): void {
    if (!limiter.hit(clientIp(req, trustProxy), now)) {
      throw new HttpError(429, 'Too many attempts. Try again later');
    }
  }

  const routes: Route[] = [
    route('GET', /^\/healthz$/, ({ res }) => {
      sendText(res, 200, 'ok');
      return Promise.resolve();
    }),
    route('GET', new RegExp(`^/(?:${SLUG})?$`), ({ res }) => {
      sendFile(res, index, 'no-cache');
      return Promise.resolve();
    }),
    route('GET', /^\/api\/new-room$/, ({ res }) => {
      sendJson(res, 200, { slug: randomSlug() });
      return Promise.resolve();
    }),
    route('GET', new RegExp(`^/api/events/${SLUG}$`), (ctx) => {
      openEvents(ctx, { key: ctx.params[0] ?? '', isPrivate: false });
      return Promise.resolve();
    }),
    route('POST', new RegExp(`^/api/room/${SLUG}$`), (ctx) =>
      applyRoomAction(ctx, { key: ctx.params[0] ?? '', isPrivate: false }),
    ),
    route('GET', /^\/api\/private\/events$/, (ctx) => {
      openEvents(ctx, privateTarget(ctx.req, ctx.res));
      return Promise.resolve();
    }),
    route('POST', /^\/api\/private\/room$/, (ctx) =>
      applyRoomAction(ctx, privateTarget(ctx.req, ctx.res)),
    ),
    route('GET', /^\/api\/me$/, ({ req, res }) => {
      const user = currentUser(req);
      const body: MeResponse = { user: user ? userInfo(user) : null, authEnabled: auth !== null };
      sendJson(res, 200, body);
      return Promise.resolve();
    }),
    route('PATCH', /^\/api\/me$/, async ({ req, res }) => {
      const user = requireUser(req);
      const body = (await readJson(req)) as { nickname?: unknown } | null;
      const updated = requireAuth().setNickname(user, body?.nickname);
      sendJson(res, 200, { user: userInfo(updated) });
    }),
    route('POST', /^\/api\/auth\/request$/, async (ctx) => {
      const service = requireAuth();
      enforce(requestLimiter, ctx);
      const body = (await readJson(ctx.req)) as { email?: unknown } | null;
      await service.requestCode(body?.email);
      sendJson(ctx.res, 200, { ok: true });
    }),
    route('POST', /^\/api\/auth\/verify$/, async (ctx) => {
      const service = requireAuth();
      enforce(verifyLimiter, ctx);
      const body = (await readJson(ctx.req)) as { email?: unknown; code?: unknown } | null;
      const { token, user } = service.verifyCode(body?.email, body?.code);
      setSessionCookie(ctx.req, ctx.res, token, SESSION_TTL_MS);
      sendJson(ctx.res, 200, { user: userInfo(user) });
    }),
    route('POST', /^\/api\/auth\/logout$/, ({ req, res }) => {
      const token = sessionToken(req);
      if (auth && token) auth.logout(token);
      setSessionCookie(req, res, '', 0);
      sendJson(res, 200, { ok: true });
      return Promise.resolve();
    }),
    route('GET', /^\/api\/history$/, ({ req, res, query, now }) => {
      const user = requireUser(req);
      const granularity: Granularity = oneOf(
        query.get('granularity'),
        GRANULARITIES,
        'granularity',
      );
      const timeZone = timeZoneParam(query);
      flushIfStale(now);
      const segments = study.segmentsSince(user.id, historyRangeStart(now, granularity, timeZone));
      const buckets = buildHistory(segments, granularity, timeZone, now);
      const body: HistoryResponse = {
        granularity,
        buckets,
        totalMs: buckets.reduce((sum, b) => sum + b.ms, 0),
      };
      sendJson(res, 200, body);
      return Promise.resolve();
    }),
    route('GET', new RegExp(`^/api/leaderboard/${SLUG}$`), ({ req, res, params, query, now }) => {
      const period: LeaderboardPeriod = oneOf(query.get('period'), LEADERBOARD_PERIODS, 'period');
      const timeZone = timeZoneParam(query);
      const viewer = currentUser(req);
      flushIfStale(now);
      const rows = study.leaderboard(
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
    }),
  ];

  async function dispatch(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // Parse the target directly rather than via `new URL(req.url, host)`: a malformed Host header must not throw.
    const [pathname = '/', queryString = ''] = (req.url ?? '/').split('?', 2);
    const method = req.method ?? 'GET';

    const asset = assets.get(pathname);
    if (asset && method === 'GET') {
      sendFile(res, asset, 'public, max-age=300');
      return;
    }

    const matching = routes.flatMap((route) => {
      const match = route.pattern.exec(pathname);
      return match
        ? [{ route, params: match.slice(1).map((p: string | undefined): string => p ?? '') }]
        : [];
    });
    if (matching.length === 0) throw new HttpError(404, 'Not found');
    const hit = matching.find(({ route }) => route.method === method);
    if (!hit) throw new HttpError(405, 'Method not allowed');

    await hit.route.handle({
      req,
      res,
      params: hit.params,
      query: new URLSearchParams(queryString),
      now: clock(),
    });
  }

  function handleError(req: IncomingMessage, res: ServerResponse, err: unknown): void {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    const isApi = (req.url ?? '').startsWith('/api/');
    const send = (status: number, message: string): void => {
      if (isApi) sendJson(res, status, { error: message });
      else sendText(res, status, message);
    };
    if (err instanceof HttpError) {
      // The rest of an oversized body is never read, so the connection cannot be reused.
      if (err.status === 413) res.setHeader('Connection', 'close');
      send(err.status, err.message);
      return;
    }
    console.error(err);
    send(500, 'Internal server error');
  }

  const server = http.createServer((req, res) => {
    dispatch(req, res).catch((err: unknown) => {
      handleError(req, res, err);
    });
  });

  return {
    server,
    heartbeat: (): void => {
      tracker.heartbeat(clock());
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        tracker.closeAll(clock());
        hub.closeAll();
        server.close((err) => {
          if (err) reject(err);
          else resolve();
        });
        server.closeIdleConnections();
      }),
  };
}
