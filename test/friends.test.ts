import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { FriendsResponse, LeaderboardResponse } from '../src/shared/api.ts';
import { Browser, startServer, type TestServer } from './helpers.ts';

const MIN = 60_000;
const NOON = Date.UTC(2026, 2, 4, 12, 0, 0);

async function json<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

async function person(server: TestServer, name: string): Promise<Browser> {
  const browser = new Browser(server.base);
  server.advance(2 * MIN);
  await browser.signIn(server, `${name.toLowerCase()}@example.com`);
  assert.equal((await browser.json('PATCH', '/api/me', { nickname: name })).status, 200);
  return browser;
}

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

const list = async (who: Browser): Promise<FriendsResponse['friends']> =>
  (await json<FriendsResponse>(await who.fetch('/api/friends'))).friends;

describe('friends', () => {
  let server: TestServer;
  before(async () => {
    server = await startServer({ startMs: NOON });
  });
  after(() => server.stop());

  it('only lets you ask people you have shared a room with', async () => {
    const ada = await person(server, 'Ada');
    const bob = await person(server, 'Bob');
    const denied = await ada.json('POST', '/api/friends/request', { nickname: 'Bob' });
    assert.equal(denied.status, 403);

    await study(server, ada, 'shared', 5);
    assert.equal((await ada.json('POST', '/api/friends/request', { nickname: 'Bob' })).status, 403);
    await study(server, bob, 'shared', 5);
    const sent = await ada.json('POST', '/api/friends/request', { nickname: 'bob' });
    assert.equal(sent.status, 200);
    assert.deepEqual(await sent.json(), { status: 'outgoing' });
  });

  it('counts being connected to the same room right now as sharing it', async () => {
    const cara = await person(server, 'Cara');
    const dan = await person(server, 'Dan');
    const a = await cara.subscribe('/api/events/lobby');
    const b = await dan.subscribe('/api/events/lobby');
    await a.next();
    await b.next();
    assert.equal(
      (await cara.json('POST', '/api/friends/request', { nickname: 'Dan' })).status,
      200,
    );
    a.close();
    b.close();
  });

  it('shows requests on both sides and lets the addressee accept', async () => {
    const ada = await person(server, 'Ada2');
    const bob = await person(server, 'Bob2');
    await study(server, ada, 'pair', 5);
    await study(server, bob, 'pair', 5);
    await ada.json('POST', '/api/friends/request', { nickname: 'Bob2' });
    assert.deepEqual(await list(ada), [{ nickname: 'Bob2', status: 'outgoing' }]);
    assert.deepEqual(await list(bob), [{ nickname: 'Ada2', status: 'incoming' }]);

    assert.equal((await ada.json('POST', '/api/friends/accept', { nickname: 'Bob2' })).status, 404);
    assert.equal((await bob.json('POST', '/api/friends/accept', { nickname: 'Ada2' })).status, 200);
    assert.deepEqual(await list(ada), [{ nickname: 'Bob2', status: 'friend' }]);
    assert.deepEqual(await list(bob), [{ nickname: 'Ada2', status: 'friend' }]);
    assert.equal(
      (await ada.json('POST', '/api/friends/request', { nickname: 'Bob2' })).status,
      409,
    );
  });

  it('treats asking back as accepting', async () => {
    const ada = await person(server, 'Ada3');
    const bob = await person(server, 'Bob3');
    await study(server, ada, 'mutual', 5);
    await study(server, bob, 'mutual', 5);
    await ada.json('POST', '/api/friends/request', { nickname: 'Bob3' });
    const back = await bob.json('POST', '/api/friends/request', { nickname: 'Ada3' });
    assert.deepEqual(await back.json(), { status: 'friend' });
    assert.deepEqual(await list(ada), [{ nickname: 'Bob3', status: 'friend' }]);
  });

  it('lets the sender revoke, the addressee decline and either side unfriend', async () => {
    const ada = await person(server, 'Ada4');
    const bob = await person(server, 'Bob4');
    await study(server, ada, 'undo', 5);
    await study(server, bob, 'undo', 5);

    await ada.json('POST', '/api/friends/request', { nickname: 'Bob4' });
    assert.equal((await ada.json('DELETE', '/api/friends', { nickname: 'Bob4' })).status, 200);
    assert.deepEqual(await list(bob), []);

    await ada.json('POST', '/api/friends/request', { nickname: 'Bob4' });
    await bob.json('DELETE', '/api/friends', { nickname: 'Ada4' });
    assert.deepEqual(await list(ada), []);

    await ada.json('POST', '/api/friends/request', { nickname: 'Bob4' });
    await bob.json('POST', '/api/friends/accept', { nickname: 'Ada4' });
    await bob.json('DELETE', '/api/friends', { nickname: 'Ada4' });
    assert.deepEqual(await list(ada), []);
  });

  it('validates the request and requires sign-in', async () => {
    const ada = await person(server, 'Ada5');
    assert.equal(
      (await ada.json('POST', '/api/friends/request', { nickname: 'Ada5' })).status,
      400,
    );
    assert.equal(
      (await ada.json('POST', '/api/friends/request', { nickname: 'Nobody' })).status,
      404,
    );
    assert.equal((await ada.json('POST', '/api/friends/request', {})).status, 400);
    const anon = new Browser(server.base);
    assert.equal((await anon.fetch('/api/friends')).status, 401);
    assert.equal(
      (await anon.json('POST', '/api/friends/request', { nickname: 'Ada5' })).status,
      401,
    );
  });

  it('ranks you and your friends by total time, ignoring other people', async () => {
    const ada = await person(server, 'Ada6');
    const bob = await person(server, 'Bob6');
    const eve = await person(server, 'Eve6');
    await study(server, ada, 'board', 10);
    await study(server, bob, 'other', 30);
    await study(server, eve, 'board', 50);
    await study(server, bob, 'board', 1);
    await ada.json('POST', '/api/friends/request', { nickname: 'Bob6' });
    await bob.json('POST', '/api/friends/accept', { nickname: 'Ada6' });

    const board = await json<LeaderboardResponse>(
      await ada.fetch('/api/leaderboard/board?period=all&tz=UTC&scope=friends'),
    );
    assert.equal(board.scope, 'friends');
    // Streaks are private: boards carry names and times only.
    for (const entry of board.entries) {
      assert.deepEqual(Object.keys(entry).sort(), ['isYou', 'ms', 'nickname', 'rank']);
    }
    assert.deepEqual(
      board.entries.map((e) => [e.nickname, e.ms, e.isYou]),
      [
        ['Bob6', 31 * MIN, false],
        ['Ada6', 10 * MIN, true],
      ],
    );
    const room = await json<LeaderboardResponse>(
      await ada.fetch('/api/leaderboard/board?period=all&tz=UTC'),
    );
    assert.equal(room.scope, 'room');
    assert.deepEqual(
      room.entries.map((e) => e.nickname),
      ['Eve6', 'Bob6', 'Ada6'],
    );
    assert.equal(
      (
        await new Browser(server.base).fetch(
          '/api/leaderboard/board?period=all&tz=UTC&scope=friends',
        )
      ).status,
      401,
    );
    assert.equal((await ada.fetch('/api/leaderboard/board?period=all&tz=UTC&scope=x')).status, 400);
  });

  it('lists friends and you with zero when nobody studied in the period', async () => {
    const quiet = await startServer({ startMs: NOON });
    after(() => quiet.stop());
    const ada = await person(quiet, 'Ada8');
    const bob = await person(quiet, 'Bob8');
    const eve = await person(quiet, 'Eve8');
    await study(quiet, eve, 'quiet', 5);
    await study(quiet, ada, 'quiet', 5);
    await study(quiet, bob, 'quiet', 5);
    await ada.json('POST', '/api/friends/request', { nickname: 'Bob8' });
    await bob.json('POST', '/api/friends/accept', { nickname: 'Ada8' });
    // Past midnight UTC, so nothing counts as today any more.
    quiet.advance(36 * 60 * MIN);
    const board = async (who: Browser): Promise<[string, number][]> =>
      (
        await json<LeaderboardResponse>(
          await who.fetch('/api/leaderboard/quiet?period=day&tz=UTC&scope=friends'),
        )
      ).entries.map((e): [string, number] => [e.nickname, e.ms]);

    assert.deepEqual(await board(ada), [
      ['Ada8', 0],
      ['Bob8', 0],
    ]);
    assert.deepEqual(await board(eve), [['Eve8', 0]]);
  });

  it('removes friendships with the account', async () => {
    const ada = await person(server, 'Ada7');
    const bob = await person(server, 'Bob7');
    await study(server, ada, 'gone', 5);
    await study(server, bob, 'gone', 5);
    await ada.json('POST', '/api/friends/request', { nickname: 'Bob7' });
    await ada.json('DELETE', '/api/me', { email: 'ada7@example.com' });
    assert.deepEqual(await list(bob), []);
  });
});
