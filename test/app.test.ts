import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp, type App } from '../src/server/app.ts';
import { RoomStore } from '../src/server/store.ts';
import type { RoomSnapshot } from '../src/shared/room.ts';

let app: App;
let store: RoomStore;
let base: string;
let staticDir: string;

before(async () => {
  staticDir = fs.mkdtempSync(path.join(os.tmpdir(), 'timer-static-'));
  fs.mkdirSync(path.join(staticDir, 'assets'));
  fs.writeFileSync(path.join(staticDir, 'index.html'), '<!doctype html><title>t</title>');
  fs.writeFileSync(path.join(staticDir, 'assets', 'styles.css'), 'body{}');
  fs.writeFileSync(path.join(staticDir, 'secret.txt'), 'nope');

  store = new RoomStore(':memory:');
  app = createApp({ store, staticDir, keepaliveMs: 60_000 });
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});

after(async () => {
  await app.close();
  store.close();
  fs.rmSync(staticDir, { recursive: true, force: true });
});

function post(slug: string, body: string): Promise<Response> {
  return fetch(`${base}/api/room/${slug}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
}

/** Opens an SSE stream and returns a reader that yields parsed `data:` events. */
async function subscribe(
  slug: string,
): Promise<{ next: () => Promise<RoomSnapshot>; close: () => void }> {
  const controller = new AbortController();
  const res = await fetch(`${base}/api/events/${slug}`, { signal: controller.signal });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'text/event-stream');
  assert.ok(res.body);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  return {
    async next(): Promise<RoomSnapshot> {
      for (;;) {
        const match = /data: (.*)\n\n/.exec(buffer);
        if (match?.[1] !== undefined) {
          buffer = buffer.slice(match.index + match[0].length);
          return JSON.parse(match[1]) as RoomSnapshot;
        }
        const { value, done } = await reader.read();
        if (done) throw new Error('stream ended');
        buffer += value;
      }
    },
    close: (): void => {
      controller.abort();
    },
  };
}

describe('pages and assets', () => {
  it('redirects / to a random room', async () => {
    const res = await fetch(`${base}/`, { redirect: 'manual' });
    assert.equal(res.status, 302);
    assert.match(res.headers.get('location') ?? '', /^\/[2-9a-z]{5}$/);
  });

  it('serves the app shell for room slugs', async () => {
    const res = await fetch(`${base}/my-room`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /text\/html/);
    assert.match(await res.text(), /<title>t<\/title>/);
  });

  it('serves assets with the right content type', async () => {
    const res = await fetch(`${base}/assets/styles.css`);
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
      const res = await fetch(`${base}${p}`);
      assert.equal(res.status, 404, p);
    }
  });

  it('answers health checks', async () => {
    const res = await fetch(`${base}/healthz`);
    assert.equal(res.status, 200);
  });

  it('survives a malformed Host header', async () => {
    const { port } = app.server.address() as AddressInfo;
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
    const res = await fetch(`${base}/healthz`);
    assert.equal(res.status, 200);
  });
});

describe('room API', () => {
  it('sends the current state on connect without persisting unseen rooms', async () => {
    const sub = await subscribe('ghost-room');
    const snapshot = await sub.next();
    sub.close();
    assert.equal(snapshot.slug, 'ghost-room');
    assert.equal(snapshot.status, 'idle');
    assert.equal(typeof snapshot.serverNow, 'number');
    assert.equal(store.load('ghost-room'), undefined);
  });

  it('applies actions, persists them and broadcasts to subscribers', async () => {
    const sub = await subscribe('live');
    await sub.next();

    const res = await post('live', JSON.stringify({ action: 'set', durationMs: 120_000 }));
    assert.equal(res.status, 200);
    const update = await sub.next();
    assert.equal(update.durationMs, 120_000);
    assert.equal(store.load('live')?.durationMs, 120_000);

    await post('live', JSON.stringify({ action: 'start' }));
    const started = await sub.next();
    assert.equal(started.status, 'running');
    assert.ok(started.endTimestamp !== null && started.endTimestamp > Date.now());
    sub.close();
  });

  it('rejects bad requests', async () => {
    assert.equal((await post('x', '{not json')).status, 400);
    assert.equal((await post('x', JSON.stringify({ action: 'explode' }))).status, 400);
    assert.equal((await post('x', JSON.stringify({ action: 'set', durationMs: 1 }))).status, 400);
    assert.equal((await post('a.b', JSON.stringify({ action: 'start' }))).status, 404);
    assert.equal((await post('x', 'x'.repeat(5000))).status, 413);
  });

  it('returns 404 for unknown routes and 405 for wrong methods', async () => {
    assert.equal((await fetch(`${base}/a/b/c`)).status, 404);
    assert.equal((await fetch(`${base}/api/room/x`)).status, 405);
  });
});

describe('RoomStore', () => {
  it('prunes rooms not updated within the TTL', () => {
    const s = new RoomStore(':memory:');
    s.save({
      slug: 'old',
      status: 'idle',
      durationMs: 1,
      endTimestamp: null,
      remainingMs: 1,
      updatedAt: 100,
    });
    s.save({
      slug: 'new',
      status: 'idle',
      durationMs: 1,
      endTimestamp: null,
      remainingMs: 1,
      updatedAt: 200,
    });
    s.pruneOlderThan(150);
    assert.equal(s.load('old'), undefined);
    assert.equal(s.load('new')?.slug, 'new');
    s.close();
  });
});
