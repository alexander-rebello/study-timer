import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AuthService } from './auth.ts';
import { HttpError, isSecureRequest, parseCookies, serializeCookie } from './http.ts';
import type { User } from './users.ts';

const SESSION_COOKIE = 'st_session';
const PRIVATE_ID_COOKIE = 'st_pid';
const PRIVATE_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const YEAR_SECONDS = 365 * 24 * 60 * 60;

/** Maps requests to signed-in users and to the caller's personal room. */
export class Sessions {
  readonly #auth: AuthService | null;

  constructor(auth: AuthService | null) {
    this.#auth = auth;
  }

  token(req: IncomingMessage): string | undefined {
    return parseCookies(req.headers.cookie).get(SESSION_COOKIE);
  }

  user(req: IncomingMessage): User | undefined {
    const token = this.token(req);
    return this.#auth && token ? this.#auth.userForToken(token) : undefined;
  }

  require(req: IncomingMessage): User {
    const user = this.user(req);
    if (!user) throw new HttpError(401, 'Sign in required');
    return user;
  }

  setCookie(req: IncomingMessage, res: ServerResponse, token: string, maxAgeMs: number): void {
    res.appendHeader(
      'Set-Cookie',
      serializeCookie(SESSION_COOKIE, token, {
        maxAgeSeconds: Math.floor(maxAgeMs / 1000),
        secure: isSecureRequest(req),
      }),
    );
  }

  clearCookies(req: IncomingMessage, res: ServerResponse): void {
    this.setCookie(req, res, '', 0);
  }

  /**
   * Signed-in users get one personal room that follows them across devices. Anonymous visitors
   * get one tied to a random cookie. Keys start with "~", which no public slug can contain.
   */
  privateRoomKey(req: IncomingMessage, res: ServerResponse): string {
    const user = this.user(req);
    if (user) return `~u${String(user.id)}`;
    let pid = parseCookies(req.headers.cookie).get(PRIVATE_ID_COOKIE);
    if (pid === undefined || !PRIVATE_ID_PATTERN.test(pid)) {
      pid = crypto.randomBytes(16).toString('base64url');
      res.appendHeader(
        'Set-Cookie',
        serializeCookie(PRIVATE_ID_COOKIE, pid, {
          maxAgeSeconds: YEAR_SECONDS,
          secure: isSecureRequest(req),
        }),
      );
    }
    return `~a${pid}`;
  }
}
