import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { RoomSnapshot } from '../shared/room.ts';
import { SseHub } from './hub.ts';
import { applyAction, createRoom, parseAction, type Room } from './room.ts';
import { isValidSlug, randomSlug } from './slug.ts';
import { loadStatic, type StaticFile } from './static.ts';
import type { RoomStore } from './store.ts';

const MAX_BODY_BYTES = 4096;
const DEFAULT_ROOM_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_KEEPALIVE_MS = 25_000;

export interface AppOptions {
  store: RoomStore;
  staticDir: string;
  roomTtlMs?: number;
  keepaliveMs?: number;
}

export interface App {
  server: http.Server;
  close: () => Promise<void>;
}

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function snapshot(room: Room): RoomSnapshot {
  return {
    slug: room.slug,
    status: room.status,
    durationMs: room.durationMs,
    endTimestamp: room.endTimestamp,
    remainingMs: room.remainingMs,
    serverNow: Date.now(),
  };
}

function sendFile(res: ServerResponse, file: StaticFile, cacheControl: string): void {
  res.writeHead(200, { 'Content-Type': file.contentType, 'Cache-Control': cacheControl });
  res.end(file.body);
}

function sendText(res: ServerResponse, status: number, text: string): void {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(text);
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Payload too large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

export function createApp(options: AppOptions): App {
  const { store, staticDir } = options;
  const roomTtlMs = options.roomTtlMs ?? DEFAULT_ROOM_TTL_MS;
  const hub = new SseHub(options.keepaliveMs ?? DEFAULT_KEEPALIVE_MS);
  const { index, assets } = loadStatic(staticDir);

  function loadRoom(slug: string, now: number): Room {
    const stored = store.load(slug);
    return stored && now - stored.updatedAt <= roomTtlMs ? stored : createRoom(slug, now);
  }

  function handleEvents(res: ServerResponse, slug: string): void {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      // Disables response buffering in nginx so events are delivered immediately.
      'X-Accel-Buffering': 'no',
    });
    res.write(`data: ${JSON.stringify(snapshot(loadRoom(slug, Date.now())))}\n\n`);
    hub.subscribe(slug, res);
  }

  async function handleAction(
    req: IncomingMessage,
    res: ServerResponse,
    slug: string,
  ): Promise<void> {
    const action = parseAction(await readJson(req));
    if (!action) throw new HttpError(400, 'Unknown action');

    const now = Date.now();
    const result = applyAction(loadRoom(slug, now), action, now);
    if (!result.ok) throw new HttpError(400, result.error);

    store.save(result.room);
    hub.publish(slug, snapshot(result.room));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  }

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // Parse the path directly rather than via `new URL(req.url, host)`: a malformed Host header must not throw.
    const pathname = (req.url ?? '/').split('?', 1)[0] ?? '/';
    const segments = pathname.split('/').slice(1);
    const method = req.method ?? 'GET';

    if (pathname === '/healthz') {
      sendText(res, 200, 'ok');
      return;
    }

    const asset = assets.get(pathname);
    if (asset) {
      sendFile(res, asset, 'public, max-age=300');
      return;
    }

    if (segments[0] === 'api' && segments.length === 3) {
      const [, resource, slug = ''] = segments;
      if (!isValidSlug(slug)) throw new HttpError(404, 'Not found');
      if (resource === 'events') {
        if (method !== 'GET') throw new HttpError(405, 'Method not allowed');
        handleEvents(res, slug);
        return;
      }
      if (resource === 'room') {
        if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
        await handleAction(req, res, slug);
        return;
      }
    }

    if (method === 'GET' && segments.length === 1) {
      const [slug = ''] = segments;
      if (slug === '') {
        res.writeHead(302, { Location: `/${randomSlug()}` });
        res.end();
        return;
      }
      if (isValidSlug(slug)) {
        sendFile(res, index, 'no-cache');
        return;
      }
    }

    throw new HttpError(404, 'Not found');
  }

  function handleError(res: ServerResponse, err: unknown): void {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    if (err instanceof HttpError) {
      // The rest of an oversized body is never read, so the connection cannot be reused.
      if (err.status === 413) res.setHeader('Connection', 'close');
      sendText(res, err.status, err.message);
      return;
    }
    console.error(err);
    sendText(res, 500, 'Internal server error');
  }

  const server = http.createServer((req, res) => {
    route(req, res).catch((err: unknown) => {
      handleError(res, err);
    });
  });

  return {
    server,
    close: () =>
      new Promise<void>((resolve, reject) => {
        hub.closeAll();
        server.close((err) => {
          if (err) reject(err);
          else resolve();
        });
        server.closeIdleConnections();
      }),
  };
}
