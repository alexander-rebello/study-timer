import type { MeResponse, SubjectsResponse, UserInfo } from '../../shared/api.ts';
import { SUBJECT_LIMIT } from '../../shared/api.ts';
import { SESSION_TTL_MS } from '../auth.ts';
import { HttpError, clientIp, readJson, sendJson } from '../http.ts';
import type { RateLimiter } from '../ratelimit.ts';
import { route, type Ctx, type Route } from '../router.ts';
import { parseSubjectName } from '../subjects.ts';
import type { User } from '../users.ts';
import type { RouteDeps } from './deps.ts';

export function userInfo(user: User): UserInfo {
  return { email: user.email, nickname: user.nickname, dailyGoalMinutes: user.dailyGoalMin };
}

function bodyOf<T extends object>(raw: unknown): Partial<T> {
  return typeof raw === 'object' && raw !== null ? raw : {};
}

export function accountRoutes(d: RouteDeps): Route[] {
  const enforce = (limiter: RateLimiter, { req, now }: Ctx): void => {
    if (!limiter.hit(clientIp(req, d.trustProxy), now)) {
      throw new HttpError(429, 'Too many attempts. Try again later');
    }
  };

  const subjectsOf = (user: User): SubjectsResponse => ({
    subjects: d.subjects.list(user.id),
    activeId: d.users.findById(user.id)?.activeSubjectId ?? null,
  });

  return [
    route('GET', /^\/api\/me$/, ({ req, res }) => {
      const user = d.sessions.user(req);
      const body: MeResponse = { user: user ? userInfo(user) : null, authEnabled: d.auth !== null };
      sendJson(res, 200, body);
      return Promise.resolve();
    }),

    route('PATCH', /^\/api\/me$/, async ({ req, res }) => {
      const user = d.sessions.require(req);
      const patch = bodyOf<{ nickname: unknown; dailyGoalMinutes: unknown }>(await readJson(req));
      if (!('nickname' in patch) && !('dailyGoalMinutes' in patch)) {
        throw new HttpError(400, 'Nothing to update');
      }
      sendJson(res, 200, { user: userInfo(d.requireAuth().updateProfile(user, patch)) });
    }),

    route('DELETE', /^\/api\/me$/, async ({ req, res, now }) => {
      const user = d.sessions.require(req);
      const { email } = bodyOf<{ email: unknown }>(await readJson(req));
      d.requireAuth().deleteAccount(user, email);

      const rooms = d.tracker.removeUser(user.id, now);
      d.store.delete(`~u${String(user.id)}`);
      d.sessions.clearCookies(req, res);
      rooms.forEach((key) => {
        d.rooms.publishPresence({ key, isPrivate: key.startsWith('~') }, now);
      });
      sendJson(res, 200, { ok: true });
    }),

    route('POST', /^\/api\/auth\/request$/, async (ctx) => {
      const service = d.requireAuth();
      enforce(d.requestLimiter, ctx);
      await service.requestCode(bodyOf<{ email: unknown }>(await readJson(ctx.req)).email);
      sendJson(ctx.res, 200, { ok: true });
    }),

    route('POST', /^\/api\/auth\/verify$/, async (ctx) => {
      const service = d.requireAuth();
      enforce(d.verifyLimiter, ctx);
      const { email, code } = bodyOf<{ email: unknown; code: unknown }>(await readJson(ctx.req));
      const { token, user } = service.verifyCode(email, code);
      d.sessions.setCookie(ctx.req, ctx.res, token, SESSION_TTL_MS);
      sendJson(ctx.res, 200, { user: userInfo(user) });
    }),

    route('POST', /^\/api\/auth\/logout$/, ({ req, res }) => {
      const token = d.sessions.token(req);
      if (d.auth && token) d.auth.logout(token);
      d.sessions.clearCookies(req, res);
      sendJson(res, 200, { ok: true });
      return Promise.resolve();
    }),

    route('GET', /^\/api\/subjects$/, ({ req, res }) => {
      sendJson(res, 200, subjectsOf(d.sessions.require(req)));
      return Promise.resolve();
    }),

    route('POST', /^\/api\/subjects$/, async ({ req, res, now }) => {
      const user = d.sessions.require(req);
      const { name, key } = parseSubjectName(bodyOf<{ name: unknown }>(await readJson(req)).name);
      if (d.subjects.list(user.id).length >= SUBJECT_LIMIT) {
        throw new HttpError(400, `You can have at most ${String(SUBJECT_LIMIT)} subjects`);
      }
      if (d.subjects.exists(user.id, key))
        throw new HttpError(409, 'You already have that subject');
      sendJson(res, 200, { subject: d.subjects.create(user.id, name, key, now) });
    }),

    route('PUT', /^\/api\/subjects\/active$/, async ({ req, res, now }) => {
      const user = d.sessions.require(req);
      const { id } = bodyOf<{ id: unknown }>(await readJson(req));
      if (id !== null && (typeof id !== 'number' || !Number.isInteger(id))) {
        throw new HttpError(400, 'Invalid subject');
      }
      if (id !== null && !d.subjects.get(user.id, id)) throw new HttpError(404, 'Unknown subject');
      d.users.setActiveSubject(user.id, id);
      d.tracker.setSubject(user.id, id, now);
      sendJson(res, 200, { activeId: id });
    }),

    route('DELETE', /^\/api\/subjects\/(\d+)$/, ({ req, res, params, now }) => {
      const user = d.sessions.require(req);
      const id = Number(params[0]);
      const wasActive = d.users.findById(user.id)?.activeSubjectId === id;
      if (!d.subjects.delete(user.id, id)) throw new HttpError(404, 'Unknown subject');
      if (wasActive) d.tracker.setSubject(user.id, null, now);
      sendJson(res, 200, { ok: true });
      return Promise.resolve();
    }),
  ];
}
