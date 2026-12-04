import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { FriendStore } from './friends.ts';
import { AuthService } from './auth.ts';
import { HttpError, clientIp, sendJson, sendText } from './http.ts';
import { SseHub } from './hub.ts';
import type { Mailer } from './mailer.ts';
import { ConnectionLimiter, RateLimiter } from './ratelimit.ts';
import { RoomRuntime } from './rooms.ts';
import { match } from './router.ts';
import { accountRoutes } from './routes/account.ts';
import { friendRoutes } from './routes/friends.ts';
import type { RouteDeps } from './routes/deps.ts';
import { roomRoutes } from './routes/rooms.ts';
import { statsRoutes } from './routes/stats.ts';
import { createTimeoutScheduler, type Scheduler } from './scheduler.ts';
import { Sessions } from './sessions.ts';
import { loadStatic, type StaticFile } from './static.ts';
import type { RoomStore } from './store.ts';
import { StudyTracker } from './study.ts';
import type { StudyStore } from './study-store.ts';
import type { UserStore } from './users.ts';

const DEFAULT_ROOM_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_KEEPALIVE_MS = 25_000;
const FLUSH_MIN_INTERVAL_MS = 5_000;
const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
/** Generous enough for a classroom behind one address, tight enough to stop scripted floods. */
const DEFAULT_WRITES_PER_MINUTE = 300;
const DEFAULT_STREAMS_PER_IP = 100;

/**
 * The page loads only its own scripts and styles. `connect-src 'self'` covers the event stream and
 * API; nothing may frame the app.
 */
const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
};

export interface AppOptions {
  store: RoomStore;
  users: UserStore;
  study: StudyStore;
  friends: FriendStore;
  /** Null disables accounts: the timer keeps working but nobody can sign in. */
  mailer: Mailer | null;
  staticDir: string;
  roomTtlMs?: number;
  keepaliveMs?: number;
  /** Trust X-Real-IP from a reverse proxy when rate limiting by client address. */
  trustProxy?: boolean;
  /** Per-IP limit on state-changing API requests per minute (login has its own limits). */
  writesPerMinute?: number;
  /** Most event streams one address may hold open. */
  maxStreamsPerIp?: number;
  /** Per-IP hourly limits for requesting and verifying login codes. */
  authRateLimits?: { request: number; verify: number };
  now?: () => number;
  scheduler?: Scheduler;
}

export interface App {
  server: http.Server;
  /** Persists progress of in-flight study segments; call periodically. */
  heartbeat: () => void;
  close: () => Promise<void>;
}

/**
 * Files are always revalidated: the client is a graph of ES modules, and a long max-age would let
 * browsers mix old and new modules for minutes after a deploy. The ETag keeps revalidation cheap.
 */
function sendFile(req: IncomingMessage, res: ServerResponse, file: StaticFile): void {
  if (req.headers['if-none-match'] === file.etag) {
    res.writeHead(304, { ETag: file.etag, 'Cache-Control': 'no-cache' });
    res.end();
    return;
  }
  res.writeHead(200, {
    'Content-Type': file.contentType,
    'Cache-Control': 'no-cache',
    ETag: file.etag,
  });
  res.end(file.body);
}

export function createApp(options: AppOptions): App {
  const clock = options.now ?? Date.now;
  const hub = new SseHub(options.keepaliveMs ?? DEFAULT_KEEPALIVE_MS);
  const tracker = new StudyTracker(options.study);
  const auth = options.mailer
    ? new AuthService({ store: options.users, mailer: options.mailer, now: clock })
    : null;
  const { index, assets, rootFiles, version } = loadStatic(options.staticDir);
  let lastFlush = 0;

  const deps: RouteDeps = {
    clock,
    store: options.store,
    users: options.users,
    study: options.study,
    friends: options.friends,
    auth,
    sessions: new Sessions(auth),
    tracker,
    hub,
    rooms: new RoomRuntime({
      store: options.store,
      users: options.users,
      hub,
      tracker,
      scheduler: options.scheduler ?? createTimeoutScheduler(),
      clock,
      roomTtlMs: options.roomTtlMs ?? DEFAULT_ROOM_TTL_MS,
      version,
    }),
    index,
    version,
    requestLimiter: new RateLimiter(options.authRateLimits?.request ?? 10, HOUR_MS),
    verifyLimiter: new RateLimiter(options.authRateLimits?.verify ?? 30, HOUR_MS),
    streamLimiter: new ConnectionLimiter(options.maxStreamsPerIp ?? DEFAULT_STREAMS_PER_IP),
    trustProxy: options.trustProxy ?? false,
    requireAuth: () => {
      if (!auth) throw new HttpError(503, 'Accounts are not enabled on this server');
      return auth;
    },
    // Flushing on every read keeps totals fresh without letting readers trigger unbounded writes.
    flushIfStale: (now) => {
      if (now - lastFlush >= FLUSH_MIN_INTERVAL_MS) {
        tracker.heartbeat(now);
        lastFlush = now;
      }
    },
  };
  const writeLimiter = new RateLimiter(
    options.writesPerMinute ?? DEFAULT_WRITES_PER_MINUTE,
    MINUTE_MS,
  );
  const routes = [
    ...roomRoutes(deps),
    ...accountRoutes(deps),
    ...friendRoutes(deps),
    ...statsRoutes(deps),
  ];

  async function dispatch(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // Parse the target directly rather than via `new URL(req.url, host)`: a malformed Host header must not throw.
    const [pathname = '/', queryString = ''] = (req.url ?? '/').split('?', 2);
    const method = req.method ?? 'GET';
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);

    const isWrite = method !== 'GET' && method !== 'HEAD';
    if (isWrite && pathname.startsWith('/api/') && !pathname.startsWith('/api/auth/')) {
      if (!writeLimiter.hit(clientIp(req, deps.trustProxy), clock())) {
        throw new HttpError(429, 'Too many requests. Slow down');
      }
    }

    if (method === 'GET') {
      const asset = assets.get(pathname);
      if (asset) {
        sendFile(req, res, asset);
        return;
      }
      // The service worker and manifest must always be revalidated so updates reach installed apps.
      const rootFile = rootFiles.get(pathname);
      if (rootFile) {
        sendFile(req, res, rootFile);
        return;
      }
    }

    const hit = match(routes, method, pathname);
    if (hit === undefined) throw new HttpError(404, 'Not found');
    if (hit === 'method') throw new HttpError(405, 'Method not allowed');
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
