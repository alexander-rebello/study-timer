import type { MeResponse, UserInfo } from '../../shared/api.ts';
import { parseSettings } from '../../shared/settings.ts';
import { SESSION_TTL_MS } from '../auth.ts';
import { HttpError, clientIp, readJson, sendJson } from '../http.ts';
import type { RateLimiter } from '../ratelimit.ts';
import { route, type Ctx, type Route } from '../router.ts';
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

  return [
    route('GET', /^\/api\/me$/, ({ req, res }) => {
      const user = d.sessions.user(req);
      const body: MeResponse = {
        user: user ? userInfo(user) : null,
        authEnabled: d.auth !== null,
        settings: user?.settings ?? null,
        version: d.version,
      };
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

    route('PUT', /^\/api\/settings$/, async ({ req, res }) => {
      const user = d.sessions.require(req);
      const raw = await readJson(req);
      if (typeof raw !== 'object' || raw === null) throw new HttpError(400, 'Invalid settings');
      const settings = parseSettings(raw);
      d.users.setSettings(user.id, settings);
      sendJson(res, 200, { settings });
      return Promise.resolve();
    }),
  ];
}
