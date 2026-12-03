import crypto from 'node:crypto';
import {
  GOAL_MAX_MINUTES,
  GOAL_MIN_MINUTES,
  LOGIN_CODE_LENGTH,
  NICKNAME_MAX,
  NICKNAME_MIN,
  NICKNAME_PATTERN,
} from '../shared/api.ts';
import { HttpError } from './http.ts';
import type { Mailer } from './mailer.ts';
import type { User, UserStore } from './users.ts';

export const CODE_TTL_MS = 10 * 60 * 1000;
export const MAX_CODE_ATTEMPTS = 5;
export const RESEND_COOLDOWN_MS = 60 * 1000;
export const MAX_REQUESTS_PER_HOUR = 5;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const HOUR_MS = 60 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NICKNAME_SUFFIX_ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';

export interface AuthOptions {
  store: UserStore;
  mailer: Mailer;
  now: () => number;
  generateCode?: () => string;
  generateToken?: () => string;
}

export interface LoginResult {
  token: string;
  user: User;
}

export function normalizeEmail(raw: unknown): string {
  const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw new HttpError(400, 'Enter a valid email address');
  }
  return email;
}

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function nicknameKey(nickname: string): string {
  return nickname.normalize('NFKC').toLowerCase();
}

function defaultCode(): string {
  return String(crypto.randomInt(0, 10 ** LOGIN_CODE_LENGTH)).padStart(LOGIN_CODE_LENGTH, '0');
}

function defaultToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

/** Null clears the goal. */
function validGoal(raw: unknown): number | null {
  if (raw === null) return null;
  if (
    typeof raw !== 'number' ||
    !Number.isInteger(raw) ||
    raw < GOAL_MIN_MINUTES ||
    raw > GOAL_MAX_MINUTES
  ) {
    throw new HttpError(
      400,
      `Daily goal must be ${String(GOAL_MIN_MINUTES)}-${String(GOAL_MAX_MINUTES)} minutes`,
    );
  }
  return raw;
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

/** Passwordless accounts: an emailed one-time code both registers and signs in. */
export class AuthService {
  readonly #store: UserStore;
  readonly #mailer: Mailer;
  readonly #now: () => number;
  readonly #generateCode: () => string;
  readonly #generateToken: () => string;

  constructor(options: AuthOptions) {
    this.#store = options.store;
    this.#mailer = options.mailer;
    this.#now = options.now;
    this.#generateCode = options.generateCode ?? defaultCode;
    this.#generateToken = options.generateToken ?? defaultToken;
  }

  async requestCode(rawEmail: unknown): Promise<void> {
    const email = normalizeEmail(rawEmail);
    const now = this.#now();
    const last = this.#store.lastRequestAt(email);
    if (last !== undefined && now - last < RESEND_COOLDOWN_MS) {
      throw new HttpError(429, 'Wait a minute before requesting another code');
    }
    if (this.#store.countRequestsSince(email, now - HOUR_MS) >= MAX_REQUESTS_PER_HOUR) {
      throw new HttpError(429, 'Too many codes requested. Try again later');
    }

    const code = this.#generateCode();
    this.#store.putCode(email, sha256(`${email}:${code}`), now + CODE_TTL_MS);
    this.#store.logRequest(email, now);
    try {
      await this.#mailer.send({
        to: email,
        subject: 'Your Study Timer login code',
        text: `Your Study Timer login code is ${code}\n\nIt expires in 10 minutes. If you did not request it, you can ignore this email.`,
      });
    } catch (err) {
      console.error('Failed to send login email', err);
      throw new HttpError(502, 'Could not send the email. Try again later');
    }
  }

  verifyCode(rawEmail: unknown, rawCode: unknown): LoginResult {
    const email = normalizeEmail(rawEmail);
    const code = typeof rawCode === 'string' ? rawCode.replace(/\s+/g, '') : '';
    const invalid = new HttpError(400, 'Invalid or expired code');
    if (!new RegExp(`^\\d{${String(LOGIN_CODE_LENGTH)}}$`).test(code)) throw invalid;

    const now = this.#now();
    const stored = this.#store.getCode(email);
    if (!stored || stored.expiresAt <= now) throw invalid;
    if (stored.attempts >= MAX_CODE_ATTEMPTS) {
      this.#store.deleteCode(email);
      throw invalid;
    }
    if (!safeEqual(stored.codeHash, sha256(`${email}:${code}`))) {
      this.#store.bumpAttempts(email);
      throw invalid;
    }

    this.#store.deleteCode(email);
    const user = this.#store.findByEmail(email) ?? this.#register(email, now);
    const token = this.#generateToken();
    this.#store.createSession(sha256(token), user.id, now + SESSION_TTL_MS);
    return { token, user };
  }

  userForToken(token: string): User | undefined {
    return this.#store.findSession(sha256(token), this.#now());
  }

  logout(token: string): void {
    this.#store.deleteSession(sha256(token));
  }

  setNickname(user: User, raw: unknown): User {
    return this.updateProfile(user, { nickname: raw });
  }

  /** Applies whichever of `nickname` and `dailyGoalMinutes` are present, all or nothing. */
  updateProfile(user: User, patch: { nickname?: unknown; dailyGoalMinutes?: unknown }): User {
    const nickname = 'nickname' in patch ? this.#validNickname(user, patch.nickname) : undefined;
    const goal = 'dailyGoalMinutes' in patch ? validGoal(patch.dailyGoalMinutes) : undefined;
    let updated = user;
    if (nickname !== undefined) {
      this.#store.setNickname(user.id, nickname, nicknameKey(nickname));
      updated = { ...updated, nickname };
    }
    if (goal !== undefined) {
      this.#store.setDailyGoal(user.id, goal);
      updated = { ...updated, dailyGoalMin: goal };
    }
    return updated;
  }

  /** Permanently deletes the account; the caller must repeat the account's email to confirm. */
  deleteAccount(user: User, confirmEmail: unknown): void {
    if (typeof confirmEmail !== 'string' || confirmEmail.trim().toLowerCase() !== user.email) {
      throw new HttpError(400, 'Type your email address to confirm');
    }
    this.#store.deleteUser(user.id, user.email);
  }

  #validNickname(user: User, raw: unknown): string {
    const nickname = typeof raw === 'string' ? raw.trim() : '';
    if (
      nickname.length < NICKNAME_MIN ||
      nickname.length > NICKNAME_MAX ||
      !NICKNAME_PATTERN.test(nickname)
    ) {
      throw new HttpError(
        400,
        `Nickname must be ${String(NICKNAME_MIN)}-${String(NICKNAME_MAX)} characters: letters, numbers, spaces, . _ -`,
      );
    }
    const owner = this.#store.nicknameOwner(nicknameKey(nickname));
    if (owner !== undefined && owner !== user.id)
      throw new HttpError(409, 'That nickname is taken');
    return nickname;
  }

  #register(email: string, now: number): User {
    for (let attempt = 0; attempt < 20; attempt++) {
      let suffix = '';
      for (const byte of crypto.randomBytes(4)) {
        suffix += NICKNAME_SUFFIX_ALPHABET.charAt(byte % NICKNAME_SUFFIX_ALPHABET.length);
      }
      const nickname = `Student-${suffix}`;
      const key = nicknameKey(nickname);
      if (this.#store.nicknameOwner(key) === undefined) {
        return this.#store.createUser(email, nickname, key, now);
      }
    }
    throw new Error('Could not allocate a unique default nickname');
  }
}
