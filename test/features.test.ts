import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type {
  GoalResponse,
  HistoryResponse,
  LeaderboardResponse,
  MeResponse,
} from '../src/shared/api.ts';
import { Browser, startServer, type TestServer } from './helpers.ts';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const NOON = Date.UTC(2026, 2, 4, 12, 0, 0);

async function json<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

/** Signs a new person in with a unique email and nickname. */
async function person(server: TestServer, name: string): Promise<Browser> {
  const browser = new Browser(server.base);
  server.advance(2 * MIN);
  await browser.signIn(server, `${name.toLowerCase()}@example.com`);
  assert.equal((await browser.json('PATCH', '/api/me', { nickname: name })).status, 200);
  return browser;
}

/** Studies in a shared room for the given time and returns once the timer is paused. */
async function study(
  server: TestServer,
  browser: Browser,
  room: string,
  minutes: number,
): Promise<void> {
  const stream = await browser.subscribe(`/api/events/${room}`);
  await stream.next();
  await browser.json('POST', `/api/room/${room}`, { action: 'start' });
  await stream.next();
  server.advance(minutes * MIN);
  await browser.json('POST', `/api/room/${room}`, { action: 'pause' });
  await stream.next();
  stream.close();
}

describe('pomodoro rooms', () => {
  let server: TestServer;
  before(async () => {
    server = await startServer({ startMs: NOON });
  });
  after(() => server.stop());

  it('rolls through focus and break phases on the server clock and credits only focus time', async () => {
    const ada = await person(server, 'Ada');
    const stream = await ada.subscribe('/api/events/pomo');
    await stream.next();

    await ada.json('POST', '/api/room/pomo', { action: 'pomodoro', focusMs: MIN, breakMs: MIN });
    const configured = await stream.next();
    assert.equal(configured.mode, 'pomodoro');
    assert.equal(configured.durationMs, MIN);

    await ada.json('POST', '/api/room/pomo', { action: 'start' });
    assert.equal((await stream.next()).status, 'running');
    assert.ok(
      server.scheduler.isScheduled('pomo'),
      'a wake-up is scheduled for the phase boundary',
    );

    server.advance(MIN);
    server.scheduler.fire('pomo');
    const rest = await stream.next();
    assert.equal(rest.phase, 'break');
    assert.equal(rest.cycle, 1);
    assert.equal(rest.status, 'running');

    server.advance(MIN);
    server.scheduler.fire('pomo');
    const again = await stream.next();
    assert.equal(again.phase, 'focus');
    assert.equal(again.cycle, 1);

    server.advance(30_000);
    await ada.json('POST', '/api/room/pomo', { action: 'pause' });
    assert.equal((await stream.next()).status, 'paused');
    assert.equal(server.scheduler.isScheduled('pomo'), false);
    stream.close();

    const history = await json<HistoryResponse>(await ada.fetch('/api/history?range=month&tz=UTC'));
    assert.equal(
      history.totalMs,
      MIN + 30_000,
      'one focus minute plus thirty seconds, no break time',
    );
  });

  it('works in the personal timer and survives a client joining mid-phase', async () => {
    const solo = new Browser(server.base);
    const first = await solo.subscribe('/api/private/events');
    await first.next();
    await solo.json('POST', '/api/private/room', {
      action: 'pomodoro',
      focusMs: 25 * MIN,
      breakMs: 5 * MIN,
    });
    await solo.json('POST', '/api/private/room', { action: 'start' });
    await first.next();
    await first.next();
    first.close();

    server.advance(26 * MIN);
    const late = await solo.subscribe('/api/private/events');
    const snapshot = await late.next();
    late.close();
    assert.equal(snapshot.phase, 'break', 'a reconnecting client sees the phase it missed');
    assert.equal(snapshot.cycle, 1);
  });

  it('rejects invalid pomodoro settings', async () => {
    const browser = new Browser(server.base);
    const res = await browser.json('POST', '/api/room/bad', {
      action: 'pomodoro',
      focusMs: 1000,
      breakMs: MIN,
    });
    assert.equal(res.status, 400);
  });
});

describe('presence', () => {
  let server: TestServer;
  before(async () => {
    server = await startServer({ startMs: NOON });
  });
  after(() => server.stop());

  it('tells everyone in a shared room who is here and who is studying', async () => {
    const ada = await person(server, 'Ada');
    const visitor = new Browser(server.base);

    const adaStream = await ada.subscribe('/api/events/crowd');
    await adaStream.next();
    assert.deepEqual(await adaStream.nextPresence(), {
      members: [{ nickname: 'Ada', studying: false }],
      anonymous: 0,
      more: 0,
    });

    const visitorStream = await visitor.subscribe('/api/events/crowd');
    assert.equal((await adaStream.nextPresence()).anonymous, 1);
    assert.equal((await visitorStream.nextPresence()).anonymous, 1);

    await ada.json('POST', '/api/room/crowd', { action: 'start' });
    const studying = await adaStream.nextPresence();
    assert.deepEqual(studying.members, [{ nickname: 'Ada', studying: true }]);

    visitorStream.close();
    assert.equal((await adaStream.nextPresence()).anonymous, 0);
    adaStream.close();
  });

  it('does not report presence for personal rooms', async () => {
    const browser = new Browser(server.base);
    const stream = await browser.subscribe('/api/private/events');
    await stream.next();
    await browser.json('POST', '/api/private/room', { action: 'start' });
    await stream.next();
    const outcome = await Promise.race([
      stream.nextPresence().then(() => 'presence'),
      new Promise<string>((resolve) =>
        setTimeout(() => {
          resolve('none');
        }, 150),
      ),
    ]);
    stream.close();
    assert.equal(outcome, 'none');
  });
});

describe('daily goal and streaks', () => {
  let server: TestServer;
  let ada: Browser;
  before(async () => {
    server = await startServer({ startMs: NOON });
    ada = await person(server, 'Ada');
    const id = server.db.prepare('SELECT id FROM users').get()?.id;
    const insert = server.db.prepare(
      'INSERT INTO study_segments (user_id, room_key, start_ms, end_ms) VALUES (?, ?, ?, ?)',
    );
    for (const [daysAgo, minutes] of [
      [2, 45],
      [1, 45],
    ] as const) {
      const start = NOON - daysAgo * DAY;
      insert.run(Number(id), 'r', start, start + minutes * MIN);
    }
    insert.run(Number(id), 'r', NOON - 10 * MIN, NOON);
  });
  after(() => server.stop());

  const goal = async (): Promise<GoalResponse> =>
    json<GoalResponse>(await ada.fetch('/api/goal?tz=UTC'));

  it('reports progress and the streak against the goal', async () => {
    assert.equal((await ada.json('PATCH', '/api/me', { dailyGoalMinutes: 30 })).status, 200);
    const me = await json<MeResponse>(await ada.fetch('/api/me'));
    assert.equal(me.user?.dailyGoalMinutes, 30);
    assert.deepEqual(await goal(), {
      goalMinutes: 30,
      todayMs: 10 * MIN,
      currentStreak: 2,
      // 10 of 30 minutes: yesterday keeps the streak alive, but today has not counted yet.
      streakActive: false,
      bestStreak: 2,
    });
  });

  it('counts any studied day when no goal is set', async () => {
    await ada.json('PATCH', '/api/me', { dailyGoalMinutes: null });
    const result = await goal();
    assert.equal(result.goalMinutes, null);
    assert.equal(result.currentStreak, 3);
    assert.equal(result.streakActive, true);
  });

  it('validates the goal and the whole update atomically', async () => {
    for (const bad of [4, 1441, 'x', 2.5]) {
      assert.equal(
        (await ada.json('PATCH', '/api/me', { dailyGoalMinutes: bad })).status,
        400,
        String(bad),
      );
    }
    const res = await ada.json('PATCH', '/api/me', { nickname: 'Renamed', dailyGoalMinutes: 1 });
    assert.equal(res.status, 400);
    const me = await json<MeResponse>(await ada.fetch('/api/me'));
    assert.equal(me.user?.nickname, 'Ada', 'nothing is applied when part of the update is invalid');
    assert.equal((await ada.json('PATCH', '/api/me', {})).status, 400);
  });

  it('requires sign-in', async () => {
    assert.equal((await new Browser(server.base).fetch('/api/goal?tz=UTC')).status, 401);
  });
});

describe('settings', () => {
  let server: TestServer;
  before(async () => {
    server = await startServer({ startMs: NOON });
  });
  after(() => server.stop());

  it('reports no saved settings until the user saves some', async () => {
    const ada = await person(server, 'Ada');
    assert.equal((await json<MeResponse>(await ada.fetch('/api/me'))).settings, null);
  });

  it('saves sanitised settings per account and returns them with /api/me', async () => {
    const ada = await person(server, 'Ada2');
    const bob = await person(server, 'Bob2');
    const res = await ada.json('PUT', '/api/settings', {
      palette: 'rose',
      clock: 'analog',
      theme: 'bogus',
      timerPresets: [10, 10, 0, 25],
    });
    assert.equal(res.status, 200);
    const me = await json<MeResponse>(await ada.fetch('/api/me'));
    assert.ok(me.settings);
    assert.equal(me.settings.palette, 'rose');
    assert.equal(me.settings.clock, 'analog');
    assert.equal(me.settings.theme, 'system');
    assert.deepEqual(me.settings.timerPresets, [10, 25]);
    assert.equal((await json<MeResponse>(await bob.fetch('/api/me'))).settings, null);
  });

  it('keeps an emptied suggestion list', async () => {
    const ada = await person(server, 'Ada3');
    await ada.json('PUT', '/api/settings', { timerPresets: [], pomodoroPresets: [] });
    const me = await json<MeResponse>(await ada.fetch('/api/me'));
    assert.ok(me.settings);
    assert.deepEqual(me.settings.timerPresets, []);
    assert.deepEqual(me.settings.pomodoroPresets, []);
  });

  it('requires sign-in and an object body', async () => {
    assert.equal((await new Browser(server.base).json('PUT', '/api/settings', {})).status, 401);
    const ada = await person(server, 'Ada4');
    assert.equal((await ada.json('PUT', '/api/settings', 'text')).status, 400);
  });

  it('no longer serves subjects', async () => {
    const ada = await person(server, 'Ada5');
    assert.equal((await ada.fetch('/api/subjects')).status, 404);
  });
});

describe('room leaderboard totals', () => {
  it("ranks the room's members by everything they studied, and only members", async () => {
    const server = await startServer({ startMs: NOON });
    try {
      const ada = await person(server, 'Ada');
      const bob = await person(server, 'Bob');
      const cara = await person(server, 'Cara');
      await study(server, ada, 'alpha', 10);
      await study(server, ada, 'beta', 20);
      await study(server, bob, 'alpha', 5);
      await study(server, cara, 'gamma', 60);

      const alpha = await json<LeaderboardResponse>(
        await bob.fetch('/api/leaderboard/alpha?period=all&tz=UTC'),
      );
      assert.deepEqual(
        alpha.entries.map((e) => [e.nickname, e.ms, e.isYou]),
        [
          ['Ada', 30 * MIN, false],
          ['Bob', 5 * MIN, true],
        ],
      );
      const beta = await json<LeaderboardResponse>(
        await bob.fetch('/api/leaderboard/beta?period=all&tz=UTC'),
      );
      assert.deepEqual(
        beta.entries.map((e) => e.nickname),
        ['Ada'],
      );
    } finally {
      await server.stop();
    }
  });
});

describe('account deletion', () => {
  let server: TestServer;
  before(async () => {
    server = await startServer({ startMs: NOON });
  });
  after(() => server.stop());

  it('requires the email as confirmation and removes everything about the person', async () => {
    const ada = await person(server, 'Ada');
    const bob = await person(server, 'Bob');
    await ada.json('PUT', '/api/settings', { palette: 'mint' });
    await study(server, ada, 'bye', 10);
    await study(server, bob, 'bye', 5);
    const board = (): Promise<Response> => bob.fetch('/api/leaderboard/bye?period=all&tz=UTC');
    assert.equal((await json<LeaderboardResponse>(await board())).entries.length, 2);

    assert.equal((await ada.json('DELETE', '/api/me', { email: 'someone@else.com' })).status, 400);
    assert.equal((await ada.json('DELETE', '/api/me', {})).status, 400);
    assert.equal(
      (await new Browser(server.base).json('DELETE', '/api/me', { email: 'x@y.zz' })).status,
      401,
    );

    assert.equal((await ada.json('DELETE', '/api/me', { email: ' ADA@example.com ' })).status, 200);
    assert.equal(ada.cookie('st_session'), undefined, 'the session cookie is cleared');
    assert.equal((await json<MeResponse>(await ada.fetch('/api/me'))).user, null);
    assert.deepEqual(
      (await json<LeaderboardResponse>(await board())).entries.map((e) => e.nickname),
      ['Bob'],
    );
    assert.equal(server.store.load('~u1'), undefined, 'the personal room is gone');
    const users = server.db.prepare('SELECT COUNT(*) AS n FROM users').get();
    assert.equal(users?.n, 1, 'only Bob remains');
  });

  it('lets the same email register again as a brand-new account', async () => {
    const again = await person(server, 'Ada');
    const me = await json<MeResponse>(await again.fetch('/api/me'));
    assert.equal(me.user?.nickname, 'Ada');
    assert.equal(me.settings, null, 'settings do not survive deletion');
    assert.equal(
      (await json<HistoryResponse>(await again.fetch('/api/history?range=month&tz=UTC'))).totalMs,
      0,
    );
  });

  it('does not break a room that a deleted person was connected to', async () => {
    const carol = await person(server, 'Carol');
    const stream = await carol.subscribe('/api/events/ghosted');
    await stream.next();
    await carol.json('POST', '/api/room/ghosted', { action: 'start' });
    await stream.next();
    assert.equal(
      (await carol.json('DELETE', '/api/me', { email: 'carol@example.com' })).status,
      200,
    );

    const other = new Browser(server.base);
    assert.equal((await other.json('POST', '/api/room/ghosted', { action: 'pause' })).status, 200);
    stream.close();
  });
});

describe('installable app files', () => {
  it('serves the manifest and service worker from the root, always revalidated', async () => {
    const server = await startServer();
    try {
      const browser = new Browser(server.base);
      const manifest = await browser.fetch('/manifest.webmanifest');
      assert.equal(manifest.status, 200);
      assert.match(manifest.headers.get('content-type') ?? '', /application\/manifest\+json/);
      assert.equal(manifest.headers.get('cache-control'), 'no-cache');
      const worker = await browser.fetch('/sw.js');
      assert.equal(worker.status, 200);
      assert.match(worker.headers.get('content-type') ?? '', /javascript/);
      assert.equal(worker.headers.get('cache-control'), 'no-cache');
      assert.equal(
        (await browser.fetch('/secret.txt')).status,
        404,
        'other root files stay private',
      );
    } finally {
      await server.stop();
    }
  });
});
