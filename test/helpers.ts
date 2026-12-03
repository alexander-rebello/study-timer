import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { DatabaseSync } from 'node:sqlite';
import { createApp, type App, type AppOptions } from '../src/server/app.ts';
import { openDatabase } from '../src/server/db.ts';
import type { MailMessage, Mailer } from '../src/server/mailer.ts';
import type { Scheduler } from '../src/server/scheduler.ts';
import { RoomStore } from '../src/server/store.ts';
import { FriendStore } from '../src/server/friends.ts';
import { StudyStore } from '../src/server/study-store.ts';
import { UserStore } from '../src/server/users.ts';
import type { PresenceInfo, RoomSnapshot } from '../src/shared/room.ts';

/** Records scheduled callbacks so a test can fire a Pomodoro phase boundary by hand. */
export class FakeScheduler implements Scheduler {
  readonly #pending = new Map<string, () => void>();

  schedule(key: string, _delayMs: number, run: () => void): void {
    this.#pending.set(key, run);
  }

  cancel(key: string): void {
    this.#pending.delete(key);
  }

  isScheduled(key: string): boolean {
    return this.#pending.has(key);
  }

  fire(key: string): void {
    const run = this.#pending.get(key);
    if (!run) throw new Error(`Nothing scheduled for ${key}`);
    this.#pending.delete(key);
    run();
  }
}

export interface TestServer {
  scheduler: FakeScheduler;
  app: App;
  db: DatabaseSync;
  base: string;
  mails: MailMessage[];
  setNow: (ms: number) => void;
  advance: (ms: number) => void;
  store: RoomStore;
  stop: () => Promise<void>;
}

export interface StartOptions extends Partial<
  Pick<AppOptions, 'authRateLimits' | 'trustProxy' | 'writesPerMinute' | 'maxStreamsPerIp'>
> {
  accounts?: boolean;
  startMs?: number;
}

/** Starts the app on an ephemeral port with an in-memory database and a controllable clock. */
export async function startServer(options: StartOptions = {}): Promise<TestServer> {
  const staticDir = fs.mkdtempSync(path.join(os.tmpdir(), 'timer-static-'));
  fs.mkdirSync(path.join(staticDir, 'assets'));
  fs.writeFileSync(path.join(staticDir, 'index.html'), '<!doctype html><title>t</title>');
  fs.writeFileSync(path.join(staticDir, 'assets', 'styles.css'), 'body{}');
  fs.writeFileSync(path.join(staticDir, 'secret.txt'), 'nope');
  fs.writeFileSync(path.join(staticDir, 'sw.js'), '// worker');
  fs.writeFileSync(path.join(staticDir, 'manifest.webmanifest'), '{"name":"t"}');

  const db = openDatabase(':memory:');
  const store = new RoomStore(db);
  const mails: MailMessage[] = [];
  const mailer: Mailer = {
    send(message) {
      mails.push(message);
      return Promise.resolve();
    },
  };
  let now = options.startMs ?? Date.now();
  const scheduler = new FakeScheduler();
  const app = createApp({
    store,
    users: new UserStore(db),
    study: new StudyStore(db),
    friends: new FriendStore(db),
    scheduler,
    mailer: options.accounts === false ? null : mailer,
    staticDir,
    keepaliveMs: 60_000,
    now: () => now,
    ...(options.authRateLimits ? { authRateLimits: options.authRateLimits } : {}),
    ...(options.writesPerMinute === undefined ? {} : { writesPerMinute: options.writesPerMinute }),
    ...(options.maxStreamsPerIp === undefined ? {} : { maxStreamsPerIp: options.maxStreamsPerIp }),
    ...(options.trustProxy === undefined ? {} : { trustProxy: options.trustProxy }),
  });
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  return {
    scheduler,
    app,
    db,
    base: `http://127.0.0.1:${String((app.server.address() as AddressInfo).port)}`,
    mails,
    store,
    setNow: (ms: number): void => {
      now = ms;
    },
    advance: (ms: number): void => {
      now += ms;
    },
    stop: async (): Promise<void> => {
      await app.close();
      db.close();
      fs.rmSync(staticDir, { recursive: true, force: true });
    },
  };
}

/** A fetch wrapper with its own cookie jar, standing in for one browser. */
export class Browser {
  readonly #base: string;
  readonly #cookies = new Map<string, string>();

  constructor(base: string) {
    this.#base = base;
  }

  get cookieHeader(): string {
    return [...this.#cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  cookie(name: string): string | undefined {
    return this.#cookies.get(name);
  }

  #remember(res: Response): void {
    for (const line of res.headers.getSetCookie()) {
      const [pair = '', ...attrs] = line.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const expired = attrs.some((a) => a.trim().toLowerCase() === 'max-age=0');
      if (expired || value === '') this.#cookies.delete(name);
      else this.#cookies.set(name, value);
    }
  }

  async fetch(pathname: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (this.#cookies.size > 0) headers.set('Cookie', this.cookieHeader);
    const res = await fetch(`${this.#base}${pathname}`, { ...init, headers, redirect: 'manual' });
    this.#remember(res);
    return res;
  }

  json(method: string, pathname: string, body: unknown): Promise<Response> {
    return this.fetch(pathname, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  async signIn(server: TestServer, email: string): Promise<void> {
    const before = server.mails.length;
    const requested = await this.json('POST', '/api/auth/request', { email });
    assert.equal(requested.status, 200);
    const code = /login code is (\d{6})/.exec(server.mails[before]?.text ?? '')?.[1];
    assert.ok(code, 'expected a login code email');
    const verified = await this.json('POST', '/api/auth/verify', { email, code });
    assert.equal(verified.status, 200);
  }

  /** Opens an SSE stream; snapshots and presence events are read from separate queues. */
  async subscribe(pathname: string): Promise<{
    next: () => Promise<RoomSnapshot>;
    nextPresence: () => Promise<PresenceInfo>;
    close: () => void;
  }> {
    const controller = new AbortController();
    const headers = new Headers();
    if (this.#cookies.size > 0) headers.set('Cookie', this.cookieHeader);
    const res = await fetch(`${this.#base}${pathname}`, { headers, signal: controller.signal });
    this.#remember(res);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'text/event-stream');
    assert.ok(res.body);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    const queues: Record<'message' | 'presence', unknown[]> = { message: [], presence: [] };

    async function pull(kind: 'message' | 'presence'): Promise<unknown> {
      for (;;) {
        const ready = queues[kind].shift();
        if (ready !== undefined) return ready;
        const { value, done } = await reader.read();
        if (done) throw new Error('stream ended');
        buffer += value;
        for (let end = buffer.indexOf('\n\n'); end >= 0; end = buffer.indexOf('\n\n')) {
          const frame = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const data = /^data: (.*)$/m.exec(frame)?.[1];
          if (data === undefined) continue;
          const event = /^event: (.*)$/m.exec(frame)?.[1] === 'presence' ? 'presence' : 'message';
          queues[event].push(JSON.parse(data));
        }
      }
    }

    return {
      next: async () => (await pull('message')) as RoomSnapshot,
      nextPresence: async () => (await pull('presence')) as PresenceInfo,
      close: (): void => {
        controller.abort();
      },
    };
  }
}

/** Waits until the predicate holds; used where the server reacts asynchronously to a closed socket. */
export async function eventually(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('Condition not met in time');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
