import type { DatabaseSync, StatementSync } from 'node:sqlite';
import { parseSettings, type UserSettings } from '../shared/settings.ts';

export interface User {
  id: number;
  email: string;
  nickname: string;
  dailyGoalMin: number | null;
  /** Null until the user first saves preferences; the client then uploads its local ones. */
  settings: UserSettings | null;
}

const USER_COLUMNS = 'id, email, nickname, daily_goal_min, settings';

export interface StoredCode {
  codeHash: string;
  expiresAt: number;
  attempts: number;
}

function toUser(row: Record<string, unknown> | undefined): User | undefined {
  if (!row) return undefined;
  const { id, email, nickname, daily_goal_min, settings } = row;
  if (
    typeof id !== 'number' ||
    typeof email !== 'string' ||
    typeof nickname !== 'string' ||
    (daily_goal_min !== null && typeof daily_goal_min !== 'number') ||
    (settings !== null && typeof settings !== 'string')
  ) {
    throw new Error(`Corrupt user row: ${JSON.stringify(row)}`);
  }
  return {
    id,
    email,
    nickname,
    dailyGoalMin: daily_goal_min,
    settings: settings === null ? null : parseStoredSettings(settings),
  };
}

function parseStoredSettings(json: string): UserSettings {
  try {
    return parseSettings(JSON.parse(json));
  } catch {
    return parseSettings(null);
  }
}

/** Persistence for accounts, one-time login codes, rate-limit bookkeeping and sessions. */
export class UserStore {
  readonly #db: DatabaseSync;
  readonly #byEmail: StatementSync;
  readonly #byId: StatementSync;
  readonly #nicknameOwner: StatementSync;
  readonly #insertUser: StatementSync;
  readonly #updateNickname: StatementSync;
  readonly #putCode: StatementSync;
  readonly #getCode: StatementSync;
  readonly #bumpAttempts: StatementSync;
  readonly #deleteCode: StatementSync;
  readonly #logRequest: StatementSync;
  readonly #lastRequest: StatementSync;
  readonly #countRequests: StatementSync;
  readonly #insertSession: StatementSync;
  readonly #findSession: StatementSync;
  readonly #deleteSession: StatementSync;
  readonly #setGoal: StatementSync;
  readonly #setSettings: StatementSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
    this.#byEmail = db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE email = ?`);
    this.#byId = db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`);
    this.#nicknameOwner = db.prepare('SELECT id FROM users WHERE nickname_key = ?');
    this.#insertUser = db.prepare(
      'INSERT INTO users (email, nickname, nickname_key, created_at) VALUES (?, ?, ?, ?) RETURNING id',
    );
    this.#updateNickname = db.prepare(
      'UPDATE users SET nickname = ?, nickname_key = ? WHERE id = ?',
    );
    this.#putCode = db.prepare(
      `INSERT INTO login_codes (email, code_hash, expires_at, attempts) VALUES (?, ?, ?, 0)
       ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash,
         expires_at = excluded.expires_at, attempts = 0`,
    );
    this.#getCode = db.prepare(
      'SELECT code_hash, expires_at, attempts FROM login_codes WHERE email = ?',
    );
    this.#bumpAttempts = db.prepare(
      'UPDATE login_codes SET attempts = attempts + 1 WHERE email = ?',
    );
    this.#deleteCode = db.prepare('DELETE FROM login_codes WHERE email = ?');
    this.#logRequest = db.prepare('INSERT INTO login_requests (email, requested_at) VALUES (?, ?)');
    this.#lastRequest = db.prepare(
      'SELECT MAX(requested_at) AS at FROM login_requests WHERE email = ?',
    );
    this.#countRequests = db.prepare(
      'SELECT COUNT(*) AS n FROM login_requests WHERE email = ? AND requested_at > ?',
    );
    this.#insertSession = db.prepare(
      'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
    );
    this.#findSession = db.prepare(
      `SELECT u.id, u.email, u.nickname, u.daily_goal_min, u.settings
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    );
    this.#deleteSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
    this.#setGoal = db.prepare('UPDATE users SET daily_goal_min = ? WHERE id = ?');
    this.#setSettings = db.prepare('UPDATE users SET settings = ? WHERE id = ?');
  }

  findByEmail(email: string): User | undefined {
    return toUser(this.#byEmail.get(email));
  }

  findById(id: number): User | undefined {
    return toUser(this.#byId.get(id));
  }

  /** Id of the user holding this case-folded nickname, if any. */
  nicknameOwner(key: string): number | undefined {
    const id = this.#nicknameOwner.get(key)?.id;
    return typeof id === 'number' ? id : undefined;
  }

  createUser(email: string, nickname: string, nicknameKey: string, now: number): User {
    const id = this.#insertUser.get(email, nickname, nicknameKey, now)?.id;
    if (typeof id !== 'number') throw new Error('User insert returned no id');
    return { id, email, nickname, dailyGoalMin: null, settings: null };
  }

  setNickname(id: number, nickname: string, nicknameKey: string): void {
    this.#updateNickname.run(nickname, nicknameKey, id);
  }

  setDailyGoal(id: number, minutes: number | null): void {
    this.#setGoal.run(minutes, id);
  }

  setSettings(id: number, settings: UserSettings): void {
    this.#setSettings.run(JSON.stringify(settings), id);
  }

  /** Deletes the account and, through foreign keys, its sessions and study time. */
  deleteUser(id: number, email: string): void {
    this.#db.prepare('DELETE FROM users WHERE id = ?').run(id);
    this.#db.prepare('DELETE FROM login_codes WHERE email = ?').run(email);
    this.#db.prepare('DELETE FROM login_requests WHERE email = ?').run(email);
  }

  putCode(email: string, codeHash: string, expiresAt: number): void {
    this.#putCode.run(email, codeHash, expiresAt);
  }

  getCode(email: string): StoredCode | undefined {
    const row = this.#getCode.get(email);
    if (!row) return undefined;
    const { code_hash, expires_at, attempts } = row;
    if (
      typeof code_hash !== 'string' ||
      typeof expires_at !== 'number' ||
      typeof attempts !== 'number'
    ) {
      throw new Error('Corrupt login code row');
    }
    return { codeHash: code_hash, expiresAt: expires_at, attempts };
  }

  bumpAttempts(email: string): void {
    this.#bumpAttempts.run(email);
  }

  deleteCode(email: string): void {
    this.#deleteCode.run(email);
  }

  logRequest(email: string, now: number): void {
    this.#logRequest.run(email, now);
  }

  lastRequestAt(email: string): number | undefined {
    const at = this.#lastRequest.get(email)?.at;
    return typeof at === 'number' ? at : undefined;
  }

  countRequestsSince(email: string, since: number): number {
    const n = this.#countRequests.get(email, since)?.n;
    return typeof n === 'number' ? n : 0;
  }

  createSession(tokenHash: string, userId: number, expiresAt: number): void {
    this.#insertSession.run(tokenHash, userId, expiresAt);
  }

  findSession(tokenHash: string, now: number): User | undefined {
    return toUser(this.#findSession.get(tokenHash, now));
  }

  deleteSession(tokenHash: string): void {
    this.#deleteSession.run(tokenHash);
  }

  pruneExpired(now: number, requestRetentionMs: number): void {
    this.#db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
    this.#db.prepare('DELETE FROM login_codes WHERE expires_at <= ?').run(now);
    this.#db
      .prepare('DELETE FROM login_requests WHERE requested_at < ?')
      .run(now - requestRetentionMs);
  }
}
