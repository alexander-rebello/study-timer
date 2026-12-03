import { HttpError, readJson, sendJson, sendText } from '../http.ts';
import { parseAction } from '../room.ts';
import { targetFor, type RoomTarget } from '../rooms.ts';
import { route, type Ctx, type Route } from '../router.ts';
import { randomSlug } from '../slug.ts';
import type { RouteDeps } from './deps.ts';

const SLUG = '([a-zA-Z0-9_-]{1,32})';

export function roomRoutes(d: RouteDeps): Route[] {
  const sendShell = ({ res }: Ctx): Promise<void> => {
    res.writeHead(200, { 'Content-Type': d.index.contentType, 'Cache-Control': 'no-cache' });
    res.end(d.index.body);
    return Promise.resolve();
  };

  const openEvents = ({ req, res, now }: Ctx, target: RoomTarget): Promise<void> => {
    d.rooms.open(res, target, d.sessions.user(req), now);
    return Promise.resolve();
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
      openEvents(ctx, targetFor(ctx.params[0] ?? '')),
    ),
    route('POST', new RegExp(`^/api/room/${SLUG}$`), (ctx) =>
      applyRoomAction(ctx, targetFor(ctx.params[0] ?? '')),
    ),
    route('GET', /^\/api\/private\/events$/, (ctx) =>
      openEvents(ctx, targetFor(d.sessions.privateRoomKey(ctx.req, ctx.res))),
    ),
    route('POST', /^\/api\/private\/room$/, (ctx) =>
      applyRoomAction(ctx, targetFor(d.sessions.privateRoomKey(ctx.req, ctx.res))),
    ),
  ];
}
