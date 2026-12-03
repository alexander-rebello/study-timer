import { FRIEND_REQUEST_LIMIT, type FriendStatus, type FriendsResponse } from '../../shared/api.ts';
import { nicknameKey } from '../auth.ts';
import { HttpError, readJson, sendJson } from '../http.ts';
import { route, type Route } from '../router.ts';
import type { RouteDeps } from './deps.ts';

export function friendRoutes(d: RouteDeps): Route[] {
  /** Reads `{ nickname }` and resolves it to a different, existing account. */
  const targetOf = async (req: Parameters<typeof readJson>[0], myId: number): Promise<number> => {
    const raw = await readJson(req);
    const nickname =
      typeof raw === 'object' && raw !== null
        ? (raw as { nickname?: unknown }).nickname
        : undefined;
    if (typeof nickname !== 'string') throw new HttpError(400, 'Nickname required');
    const id = d.users.nicknameOwner(nicknameKey(nickname.trim()));
    if (id === undefined) throw new HttpError(404, 'Nobody has that nickname');
    if (id === myId) throw new HttpError(400, 'You cannot add yourself');
    return id;
  };

  const reply = (status: FriendStatus | 'none'): { status: FriendStatus | 'none' } => ({ status });

  return [
    route('GET', /^\/api\/friends$/, ({ req, res }) => {
      const user = d.sessions.require(req);
      const body: FriendsResponse = { friends: d.friends.list(user.id) };
      sendJson(res, 200, body);
      return Promise.resolve();
    }),

    route('POST', /^\/api\/friends\/request$/, async ({ req, res, now }) => {
      const user = d.sessions.require(req);
      const target = await targetOf(req, user.id);
      const existing = d.friends.between(user.id, target);
      if (existing?.accepted) throw new HttpError(409, 'You are already friends');
      if (existing?.requesterId === user.id) {
        sendJson(res, 200, reply('outgoing'));
        return;
      }
      if (existing) {
        // They already asked you, so asking back is the same as accepting.
        d.friends.accept(target, user.id);
        sendJson(res, 200, reply('friend'));
        return;
      }
      if (!d.tracker.coPresent(user.id, target) && !d.friends.sharedStudyRoom(user.id, target)) {
        throw new HttpError(403, 'You can only add people you have shared a room with');
      }
      if (d.friends.outgoingCount(user.id) >= FRIEND_REQUEST_LIMIT) {
        throw new HttpError(429, 'You have too many open requests. Withdraw some first');
      }
      d.friends.request(user.id, target, now);
      sendJson(res, 200, reply('outgoing'));
    }),

    route('POST', /^\/api\/friends\/accept$/, async ({ req, res }) => {
      const user = d.sessions.require(req);
      const target = await targetOf(req, user.id);
      if (!d.friends.accept(target, user.id))
        throw new HttpError(404, 'No request from that person');
      sendJson(res, 200, reply('friend'));
    }),

    route('DELETE', /^\/api\/friends$/, async ({ req, res }) => {
      const user = d.sessions.require(req);
      const target = await targetOf(req, user.id);
      d.friends.remove(user.id, target);
      sendJson(res, 200, reply('none'));
    }),
  ];
}
