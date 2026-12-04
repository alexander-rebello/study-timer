import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import type { HistoryResponse, LeaderboardResponse, MeResponse } from '../src/shared/api.ts';
import { Browser, eventually, startServer, type TestServer } from './helpers.ts';

const MIN = 60_000;
const NOON = Date.UTC(2026, 2, 4, 12, 0, 0);

describe('pages and assets', () => {
  let server: TestServer;
  let http: Browser;

  before(async () => {
    server = await startServer();
    http = new Browser(server.base);
  });
  after(() => server.stop());

  it('serves the app shell at the root (personal timer) and for room slugs', async () => {
    for (const path of ['/', '/my-room']) {
      const res = await http.fetch(path);
      assert.equal(res.status, 200, path);
      assert.match(res.headers.get('content-type') ?? '', /text\/html/);
      assert.match(await res.text(), /<title>t<\/title>/);
    }
  });

  it('serves the profile page but never treats reserved words as rooms', async () => {
    assert.equal((await http.fetch('/profile')).status, 200);
    for (const name of ['settings', 'Admin', 'api']) {
      assert.equal((await http.fetch(`/${name}`)).status, 404, name);
    }
    const post = await http.fetch('/api/room/settings', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'start' }),
    });
    assert.equal(post.status, 400);
    assert.equal((await http.fetch('/api/events/profile')).status, 400);
  });

  it('revalidates assets with an ETag instead of caching them blindly', async () => {
    const first = await http.fetch('/assets/styles.css');
    const etag = first.headers.get('etag');
    assert.ok(etag);
    assert.equal(first.headers.get('cache-control'), 'no-cache');
    const again = await http.fetch('/assets/styles.css', { headers: { 'if-none-match': etag } });
    assert.equal(again.status, 304);
  });

  it('serves assets with the right content type', async () => {
    const res = await http.fetch('/assets/styles.css');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /text\/css/);
  });

  it('does not serve files outside the assets directory', async () => {
    for (const p of [
      '/secret.txt',
      '/assets/../secret.txt',
      '/assets/%2e%2e/secret.txt',
      '/assets/nope.css',
    ]) {
      assert.equal((await http.fetch(p)).status, 404, p);
    }
  });

  it('answers health checks and hands out random room names', async () => {
    assert.equal((await http.fetch('/healthz')).status, 200);
    const res = await http.fetch('/api/new-room');
    const body = (await res.json()) as { slug: string };
    assert.match(body.slug, /^[2-9a-z]{5}$/);
  });

  it('survives a malformed Host header', async () => {
    const { port } = server.app.server.address() as AddressInfo;
    const response = await new Promise<string>((resolve, reject) => {
      const socket = net.connect(port, '127.0.0.1', () => {
        socket.end('GET /abc HTTP/1.1\r\nHost: [::bad\r\nConnection: close\r\n\r\n');
      });
      let data = '';
      socket.on('data', (chunk: Buffer) => (data += chunk.toString()));
      socket.on('end', () => {
        resolve(data);
      });
      socket.on('error', reject);
    });
    assert.match(response, /^HTTP\/1\.1 (200|400)/);
    assert.equal((await http.fetch('/healthz')).status, 200);
  });

  it('returns 404 for unknown routes and 405 for wrong methods', async () => {
    assert.equal((await http.fetch('/a/b/c')).status, 404);
    assert.equal((await http.fetch('/api/room/x')).status, 405);
  });
});

describe('group rooms', () => {
  let server: TestServer;
  let http: Browser;

  before(async () => {
    server = await startServer();
    http = new Browser(server.base);
  });
  after(() => server.stop());

  it('reports the running build on /api/me so pages without a stream can detect a deploy', async () => {
    const me = (await (await http.fetch('/api/me')).json()) as MeResponse;
    assert.equal(typeof me.version, 'string');
    assert.notEqual(me.version, '');
    const sub = await http.subscribe('/api/events/ghost-room');
    const snapshot = await sub.next();
    sub.close();
    assert.equal(me.version, snapshot.version);
  });

  it('sends the current state on connect without persisting unseen rooms', async () => {
    const sub = await http.subscribe('/api/events/ghost-room');
    const snapshot = await sub.next();
    sub.close();
    assert.equal(snapshot.slug, 'ghost-room');
    assert.equal(snapshot.status, 'idle');
    assert.equal(typeof snapshot.serverNow, 'number');
    assert.equal(typeof snapshot.version, 'string');
    assert.notEqual(snapshot.version, '');
    assert.equal(server.store.load('ghost-room'), undefined);
  });

  it('applies actions, persists them and broadcasts to subscribers', async () => {
    const sub = await http.subscribe('/api/events/live');
    await sub.next();

    assert.equal(
      (await http.json('POST', '/api/room/live', { action: 'set', durationMs: 120_000 })).status,
      200,
    );
    const update = await sub.next();
    assert.equal(update.durationMs, 120_000);
    assert.equal(server.store.load('live')?.durationMs, 120_000);

    await http.json('POST', '/api/room/live', { action: 'start' });
    const started = await sub.next();
    assert.equal(started.status, 'running');
    assert.ok(started.endTimestamp !== null && started.endTimestamp > Date.now() - 1000);
    sub.close();
  });

  it('rejects bad requests', async () => {
    const post = (slug: string, body: string): Promise<Response> =>
      http.fetch(`/api/room/${slug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
    assert.equal((await post('x', '{not json')).status, 400);
    assert.equal((await post('x', JSON.stringify({ action: 'explode' }))).status, 400);
    assert.equal((await post('x', JSON.stringify({ action: 'set', durationMs: 1 }))).status, 400);
    assert.equal((await post('a.b', JSON.stringify({ action: 'start' }))).status, 404);
    assert.equal((await post('x', 'x'.repeat(5000))).status, 413);
  });

  it('requires a JSON content type on writes', async () => {
    const res = await http.fetch('/api/room/x', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ action: 'start' }),
    });
    assert.equal(res.status, 415);
  });
});

describe('private rooms', () => {
  let server: TestServer;

  before(async () => {
    server = await startServer();
  });
  after(() => server.stop());

  it('give an anonymous visitor a personal room that other visitors cannot see', async () => {
    const alice = new Browser(server.base);
    const bob = new Browser(server.base);

    const sub = await alice.subscribe('/api/private/events');
    const first = await sub.next();
    assert.equal(first.slug, 'private');
    assert.ok(alice.cookie('st_pid'), 'a personal room cookie is issued');

    await alice.json('POST', '/api/private/room', { action: 'set', durationMs: 300_000 });
    assert.equal((await sub.next()).durationMs, 300_000);
    sub.close();

    const again = await alice.subscribe('/api/private/events');
    assert.equal((await again.next()).durationMs, 300_000);
    again.close();

    const other = await bob.subscribe('/api/private/events');
    assert.equal((await other.next()).durationMs, 60 * MIN);
    other.close();
  });

  it('never exposes the internal room key', async () => {
    const browser = new Browser(server.base);
    const sub = await browser.subscribe('/api/private/events');
    const snapshot = await sub.next();
    sub.close();
    assert.ok(!JSON.stringify(snapshot).includes('~'));
  });

  it('follow a signed-in user across devices and stay separate from anonymous ones', async () => {
    const phone = new Browser(server.base);
    const laptop = new Browser(server.base);
    const stranger = new Browser(server.base);
    await phone.signIn(server, 'dana@example.com');
    server.advance(2 * MIN);
    await laptop.signIn(server, 'dana@example.com');

    const watching = await laptop.subscribe('/api/private/events');
    await watching.next();
    await phone.json('POST', '/api/private/room', { action: 'set', durationMs: 25 * MIN });
    assert.equal((await watching.next()).durationMs, 25 * MIN);
    watching.close();

    const anonymous = await stranger.subscribe('/api/private/events');
    assert.equal((await anonymous.next()).durationMs, 60 * MIN);
    anonymous.close();
  });

  it('do not collide with a public room whose name looks similar', async () => {
    const browser = new Browser(server.base);
    await browser.json('POST', '/api/room/private', { action: 'set', durationMs: 10 * MIN });
    const sub = await browser.subscribe('/api/private/events');
    assert.equal((await sub.next()).durationMs, 60 * MIN);
    sub.close();
  });
});

describe('accounts', () => {
  let server: TestServer;

  before(async () => {
    server = await startServer();
  });
  after(() => server.stop());

  it('registers and signs in with an emailed code, then supports logout', async () => {
    const browser = new Browser(server.base);
    const anonymous = (await (await browser.fetch('/api/me')).json()) as MeResponse;
    assert.deepEqual(anonymous, {
      user: null,
      authEnabled: true,
      settings: null,
      version: anonymous.version,
    });

    await browser.signIn(server, 'Eve@Example.com');
    const me = (await (await browser.fetch('/api/me')).json()) as MeResponse;
    assert.equal(me.user?.email, 'eve@example.com');
    assert.match(me.user.nickname, /^Student-/);

    const cookie = browser.cookie('st_session');
    assert.ok(cookie);
    assert.equal((await browser.json('POST', '/api/auth/logout', {})).status, 200);
    const after = (await (await browser.fetch('/api/me')).json()) as MeResponse;
    assert.equal(after.user, null);

    const stale = await fetch(`${server.base}/api/me`, {
      headers: { Cookie: `st_session=${cookie}` },
    });
    assert.equal(((await stale.json()) as MeResponse).user, null, 'old session token is dead');
  });

  it('sets an HttpOnly, SameSite session cookie, Secure behind HTTPS', async () => {
    const browser = new Browser(server.base);
    server.advance(2 * MIN);
    await browser.json('POST', '/api/auth/request', { email: 'frank@example.com' });
    const code = /(\d{6})/.exec(server.mails.at(-1)?.text ?? '')?.[1];
    const res = await fetch(`${server.base}/api/auth/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'https' },
      body: JSON.stringify({ email: 'frank@example.com', code }),
    });
    const setCookie = res.headers.getSetCookie().join('\n');
    assert.match(setCookie, /st_session=[\w-]+/);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    assert.match(setCookie, /Secure/);
  });

  it('rejects wrong codes without creating a session', async () => {
    const browser = new Browser(server.base);
    server.advance(2 * MIN);
    await browser.json('POST', '/api/auth/request', { email: 'gina@example.com' });
    const res = await browser.json('POST', '/api/auth/verify', {
      email: 'gina@example.com',
      code: '000000',
    });
    assert.equal(res.status, 400);
    assert.equal(browser.cookie('st_session'), undefined);
  });

  it('changes the nickname, enforces uniqueness and requires sign-in', async () => {
    const hal = new Browser(server.base);
    const ivy = new Browser(server.base);
    assert.equal(
      (await new Browser(server.base).json('PATCH', '/api/me', { nickname: 'Nobody' })).status,
      401,
    );

    await hal.signIn(server, 'hal@example.com');
    assert.equal((await hal.json('PATCH', '/api/me', { nickname: 'Hal 9000' })).status, 200);
    const me = (await (await hal.fetch('/api/me')).json()) as MeResponse;
    assert.equal(me.user?.nickname, 'Hal 9000');

    server.advance(2 * MIN);
    await ivy.signIn(server, 'ivy@example.com');
    assert.equal((await ivy.json('PATCH', '/api/me', { nickname: 'hal 9000' })).status, 409);
    assert.equal((await ivy.json('PATCH', '/api/me', { nickname: '<script>' })).status, 400);
  });

  it('rate limits code requests per client address', async () => {
    const limited = await startServer({ authRateLimits: { request: 2, verify: 30 } });
    try {
      const browser = new Browser(limited.base);
      for (const email of ['a@example.com', 'b@example.com']) {
        assert.equal((await browser.json('POST', '/api/auth/request', { email })).status, 200);
      }
      assert.equal(
        (await browser.json('POST', '/api/auth/request', { email: 'c@example.com' })).status,
        429,
      );
    } finally {
      await limited.stop();
    }
  });

  it('keeps the timer working but disables accounts when no mail transport exists', async () => {
    const plain = await startServer({ accounts: false });
    try {
      const browser = new Browser(plain.base);
      const me = (await (await browser.fetch('/api/me')).json()) as MeResponse;
      assert.deepEqual(me, { user: null, authEnabled: false, settings: null, version: me.version });
      assert.notEqual(me.version, '');
      assert.equal(
        (await browser.json('POST', '/api/auth/request', { email: 'a@example.com' })).status,
        503,
      );
      const sub = await browser.subscribe('/api/events/still-works');
      assert.equal((await sub.next()).status, 'idle');
      sub.close();
    } finally {
      await plain.stop();
    }
  });
});

describe('study history and leaderboard', () => {
  let server: TestServer;
  let ada: Browser;
  let bob: Browser;
  let guest: Browser;

  before(async () => {
    server = await startServer({ startMs: NOON });
    ada = new Browser(server.base);
    bob = new Browser(server.base);
    guest = new Browser(server.base);
    await ada.signIn(server, 'ada@example.com');
    await ada.json('PATCH', '/api/me', { nickname: 'Ada' });
    server.advance(2 * MIN);
    await bob.signIn(server, 'bob@example.com');
    await bob.json('PATCH', '/api/me', { nickname: 'Bob' });
  });
  after(() => server.stop());

  it('credits everyone connected while the timer runs, from the moment they joined', async () => {
    const adaStream = await ada.subscribe('/api/events/study');
    await adaStream.next();
    await ada.json('POST', '/api/room/study', { action: 'start' });
    await adaStream.next();

    server.advance(6 * MIN);
    const bobStream = await bob.subscribe('/api/events/study');
    await bobStream.next();
    const guestStream = await guest.subscribe('/api/events/study');
    await guestStream.next();

    server.advance(4 * MIN);
    await ada.json('POST', '/api/room/study', { action: 'pause' });
    await adaStream.next();
    adaStream.close();
    bobStream.close();
    guestStream.close();

    const board = (await (
      await guest.fetch('/api/leaderboard/study?period=all&tz=UTC')
    ).json()) as LeaderboardResponse;
    assert.deepEqual(
      board.entries.map((e) => [e.rank, e.nickname, e.ms, e.isYou]),
      [
        [1, 'Ada', 10 * MIN, false],
        [2, 'Bob', 4 * MIN, false],
      ],
    );

    const asBob = (await (
      await bob.fetch('/api/leaderboard/study?period=day&tz=UTC')
    ).json()) as LeaderboardResponse;
    assert.deepEqual(
      asBob.entries.map((e) => e.isYou),
      [false, true],
    );
  });

  it('shows each person their own history, split by day', async () => {
    const res = await ada.fetch('/api/history?range=month&tz=UTC');
    const history = (await res.json()) as HistoryResponse;
    assert.equal(history.range, 'month');
    assert.equal(history.granularity, 'day');
    assert.equal(history.buckets.length, 30);
    assert.equal(history.buckets.at(-1)?.key, '2026-03-04');
    assert.equal(history.buckets.at(-1)?.ms, 10 * MIN);
    assert.equal(history.totalMs, 10 * MIN);

    const bobs = (await (
      await bob.fetch('/api/history?range=all&tz=UTC')
    ).json()) as HistoryResponse;
    assert.equal(bobs.buckets.at(-1)?.ms, 4 * MIN);
  });

  it('counts personal-timer time in history and in the totals ranked in rooms', async () => {
    const stream = await ada.subscribe('/api/private/events');
    await stream.next();
    await ada.json('POST', '/api/private/room', { action: 'start' });
    await stream.next();
    server.advance(3 * MIN);
    await ada.json('POST', '/api/private/room', { action: 'pause' });
    await stream.next();
    stream.close();

    const history = (await (
      await ada.fetch('/api/history?range=month&tz=UTC')
    ).json()) as HistoryResponse;
    assert.equal(history.totalMs, 13 * MIN);
    const board = (await (
      await ada.fetch('/api/leaderboard/study?period=all&tz=UTC')
    ).json()) as LeaderboardResponse;
    // Ranked by everything studied, wherever it happened: 10 min in the room plus 3 in the personal timer.
    assert.equal(board.entries.find((e) => e.nickname === 'Ada')?.ms, 13 * MIN);
  });

  it('stops crediting someone who leaves the room while the timer keeps running', async () => {
    const cara = new Browser(server.base);
    server.advance(2 * MIN);
    await cara.signIn(server, 'cara@example.com');
    await cara.json('PATCH', '/api/me', { nickname: 'Cara' });

    const stream = await cara.subscribe('/api/events/leaver');
    await stream.next();
    await cara.json('POST', '/api/room/leaver', { action: 'start' });
    await stream.next();
    server.advance(5 * MIN);
    stream.close();
    await eventually(
      () =>
        server.db
          .prepare('SELECT 1 FROM study_segments WHERE room_key = ? AND end_ms > start_ms')
          .all('leaver').length > 0,
    );
    server.advance(20 * MIN);

    const board = (await (
      await guest.fetch('/api/leaderboard/leaver?period=all&tz=UTC')
    ).json()) as LeaderboardResponse;
    assert.equal(board.entries[0]?.ms, 5 * MIN);
  });

  it('does not credit anonymous visitors', async () => {
    const stream = await guest.subscribe('/api/events/anon-only');
    await stream.next();
    await guest.json('POST', '/api/room/anon-only', { action: 'start' });
    await stream.next();
    server.advance(5 * MIN);
    await guest.json('POST', '/api/room/anon-only', { action: 'pause' });
    stream.close();
    const board = (await (
      await guest.fetch('/api/leaderboard/anon-only?period=all&tz=UTC')
    ).json()) as LeaderboardResponse;
    assert.deepEqual(board.entries, []);
  });

  it('requires sign-in for history and validates parameters', async () => {
    assert.equal((await guest.fetch('/api/history?range=month&tz=UTC')).status, 401);
    assert.equal((await ada.fetch('/api/history?range=hour&tz=UTC')).status, 400);
    assert.equal((await ada.fetch('/api/history?granularity=day&tz=Nope/Zone')).status, 400);
    assert.equal((await guest.fetch('/api/leaderboard/study?period=decade&tz=UTC')).status, 400);
    assert.equal((await guest.fetch('/api/leaderboard/study?period=day&tz=Nope/Zone')).status, 400);
  });
});

describe('security headers and abuse limits', () => {
  it('sends a strict content security policy and hardening headers on every kind of response', async () => {
    const server = await startServer();
    try {
      for (const path of ['/', '/api/me', '/assets/styles.css', '/nope/not/here']) {
        const res = await fetch(`${server.base}${path}`);
        const csp = res.headers.get('content-security-policy') ?? '';
        assert.match(csp, /default-src 'self'/, path);
        assert.match(csp, /script-src 'self'(?!.*unsafe)/, path);
        assert.match(csp, /frame-ancestors 'none'/, path);
        assert.equal(res.headers.get('x-content-type-options'), 'nosniff', path);
        assert.equal(res.headers.get('x-frame-options'), 'DENY', path);
        await res.arrayBuffer();
      }
    } finally {
      await server.stop();
    }
  });

  it('limits state-changing API requests per address but not reads or login', async () => {
    const server = await startServer({ writesPerMinute: 3 });
    try {
      const post = (): Promise<Response> =>
        fetch(`${server.base}/api/room/limit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'reset' }),
        });
      const statuses: number[] = [];
      for (let i = 0; i < 5; i++) statuses.push((await post()).status);
      assert.deepEqual(statuses, [200, 200, 200, 429, 429]);
      assert.equal((await fetch(`${server.base}/api/me`)).status, 200);

      server.advance(61_000);
      assert.equal((await post()).status, 200, 'the window resets');
    } finally {
      await server.stop();
    }
  });

  it('caps open event streams per address and frees the slot when one closes', async () => {
    const server = await startServer({ maxStreamsPerIp: 2 });
    try {
      const a = await new Browser(server.base).subscribe('/api/events/capped');
      const b = await new Browser(server.base).subscribe('/api/events/capped');
      const refused = await fetch(`${server.base}/api/events/capped`);
      assert.equal(refused.status, 429);
      await refused.arrayBuffer();
      a.close();
      await new Promise((resolve) => setTimeout(resolve, 50));
      const c = await new Browser(server.base).subscribe('/api/events/capped');
      b.close();
      c.close();
    } finally {
      await server.stop();
    }
  });
});
