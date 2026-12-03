import { isReservedSlug } from '../../shared/room.ts';
import { HttpError, clientIp, readJson, sendJson, sendText } from '../http.ts';
import { parseAction } from '../room.ts';
import { targetFor, type RoomTarget } from '../rooms.ts';
import { route, type Ctx, type Route } from '../router.ts';
import { randomSlug } from '../slug.ts';
import type { RouteDeps } from './deps.ts';

const SLUG = '([a-zA-Z0-9_-]{1,32})';

export function roomRoutes(d: RouteDeps): Route[] {
  /** `/profile` is the account page; every other reserved word is not a room and not a page. */
  const sendShell = ({ res, params }: Ctx): Promise<void> => {
    const name = params[0];
    if (name !== undefined && name !== 'profile' && isReservedSlug(name)) {
      throw new HttpError(404, 'Not found');
    }
    res.writeHead(200, { 'Content-Type': d.index.contentType, 'Cache-Control': 'no-cache' });
    res.end(d.index.body);
    return Promise.resolve();
  };

  const openEvents = ({ req, res, now }: Ctx, target: RoomTarget): Promise<void> => {
    const release = d.streamLimiter.acquire(clientIp(req, d.trustProxy));
    if (!release) throw new HttpError(429, 'Too many open connections from your network');
    res.on('close', release);
    d.rooms.open(res, target, d.sessions.user(req), now);
    return Promise.resolve();
  };

  const roomTarget = (name: string | undefined): RoomTarget => {
    if (isReservedSlug(name ?? '')) throw new HttpError(400, 'That name is reserved');
    return targetFor(name ?? '');
  };

  const applyRoomAction = async ({ req, res, now }: Ctx, target: RoomTarget): Promise<void> => {
    const action = parseAction(await readJson(req));
    if (!action) throw new HttpError(400, 'Unknown action');
    d.rooms.apply(target, action, now);
    sendJson(res, 200, { ok: true });
  };

  return [
    route('GET', /^\/healthz$/, ({ res }) => {
      sendText(res, 200, 'ok');
      return Promise.resolve();
    }),
    route('GET', new RegExp(`^/(?:${SLUG})?$`), sendShell),
    route('GET', /^\/api\/new-room$/, ({ res }) => {
      sendJson(res, 200, { slug: randomSlug() });
      return Promise.resolve();
    }),
    route('GET', new RegExp(`^/api/events/${SLUG}$`), (ctx) =>
      openEvents(ctx, roomTarget(ctx.params[0])),
    ),
    route('POST', new RegExp(`^/api/room/${SLUG}$`), (ctx) =>
      applyRoomAction(ctx, roomTarget(ctx.params[0])),
    ),
    route('GET', /^\/api\/private\/events$/, (ctx) =>
      openEvents(ctx, targetFor(d.sessions.privateRoomKey(ctx.req, ctx.res))),
    ),
    route('POST', /^\/api\/private\/room$/, (ctx) =>
      applyRoomAction(ctx, targetFor(d.sessions.privateRoomKey(ctx.req, ctx.res))),
    ),
  ];
}
