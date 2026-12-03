import type { DatabaseSync, StatementSync } from 'node:sqlite';
import { SUBJECT_MAX_LENGTH, SUBJECT_PATTERN, type Subject } from '../shared/api.ts';
import { HttpError } from './http.ts';

function toSubject(row: Record<string, unknown>): Subject {
  const { id, name } = row;
  if (typeof id !== 'number' || typeof name !== 'string') throw new Error('Corrupt subject row');
  return { id, name };
}

/** Per-user study subjects ("Maths", "Chemistry") that tag recorded study time. */
export class SubjectStore {
  readonly #list: StatementSync;
  readonly #insert: StatementSync;
  readonly #byKey: StatementSync;
  readonly #get: StatementSync;
  readonly #delete: StatementSync;

  constructor(db: DatabaseSync) {
    this.#list = db.prepare('SELECT id, name FROM subjects WHERE user_id = ? ORDER BY name_key');
    this.#insert = db.prepare(
      'INSERT INTO subjects (user_id, name, name_key, created_at) VALUES (?, ?, ?, ?) RETURNING id, name',
    );
    this.#byKey = db.prepare('SELECT id FROM subjects WHERE user_id = ? AND name_key = ?');
    this.#get = db.prepare('SELECT id, name FROM subjects WHERE user_id = ? AND id = ?');
    this.#delete = db.prepare('DELETE FROM subjects WHERE user_id = ? AND id = ?');
  }

  list(userId: number): Subject[] {
    return this.#list.all(userId).map(toSubject);
  }

  get(userId: number, id: number): Subject | undefined {
    const row = this.#get.get(userId, id);
    return row ? toSubject(row) : undefined;
  }

  exists(userId: number, nameKey: string): boolean {
    return this.#byKey.get(userId, nameKey) !== undefined;
  }

  create(userId: number, name: string, nameKey: string, now: number): Subject {
    const row = this.#insert.get(userId, name, nameKey, now);
    if (!row) throw new Error('Subject insert returned no row');
    return toSubject(row);
  }

  /** Study time keeps its place in history, falling back to "no subject". */
  delete(userId: number, id: number): boolean {
    return Number(this.#delete.run(userId, id).changes) > 0;
  }
}

export interface ParsedSubjectName {
  name: string;
  key: string;
}

export function parseSubjectName(raw: unknown): ParsedSubjectName {
  const name = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  if (name === '' || name.length > SUBJECT_MAX_LENGTH || !SUBJECT_PATTERN.test(name)) {
    throw new HttpError(
      400,
      `Subject names are 1-${String(SUBJECT_MAX_LENGTH)} characters: letters, numbers, spaces and . _ & + # / ( ) -`,
    );
  }
  return { name, key: name.normalize('NFKC').toLowerCase() };
}
