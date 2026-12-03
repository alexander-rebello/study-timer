import { DatabaseSync, type StatementSync } from 'node:sqlite';
import type { RoomStatus } from '../shared/room.ts';
import type { Room } from './room.ts';

const STATUSES: ReadonlySet<string> = new Set<RoomStatus>(['idle', 'running', 'paused']);

function toRoom(row: Record<string, unknown>): Room {
  const { slug, status, duration_ms, end_timestamp, remaining_ms, updated_at } = row;
  if (
    typeof slug !== 'string' ||
    typeof status !== 'string' ||
    !STATUSES.has(status) ||
    typeof duration_ms !== 'number' ||
    (end_timestamp !== null && typeof end_timestamp !== 'number') ||
    typeof remaining_ms !== 'number' ||
    typeof updated_at !== 'number'
  ) {
    throw new Error(`Corrupt room row: ${JSON.stringify(row)}`);
  }
  return {
    slug,
    status: status as RoomStatus,
    durationMs: duration_ms,
    endTimestamp: end_timestamp,
    remainingMs: remaining_ms,
    updatedAt: updated_at,
  };
}

/** SQLite persistence for rooms. Pass ':memory:' for an ephemeral store. */
export class RoomStore {
  readonly #db: DatabaseSync;
  readonly #select: StatementSync;
  readonly #upsert: StatementSync;
  readonly #prune: StatementSync;

  constructor(file: string) {
    this.#db = new DatabaseSync(file);
    this.#db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS rooms (
        slug TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        duration_ms INTEGER NOT NULL,
        end_timestamp INTEGER,
        remaining_ms INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
    this.#select = this.#db.prepare('SELECT * FROM rooms WHERE slug = ?');
    this.#upsert = this.#db.prepare(`
      INSERT INTO rooms (slug, status, duration_ms, end_timestamp, remaining_ms, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(slug) DO UPDATE SET
        status = excluded.status,
        duration_ms = excluded.duration_ms,
        end_timestamp = excluded.end_timestamp,
        remaining_ms = excluded.remaining_ms,
        updated_at = excluded.updated_at
    `);
    this.#prune = this.#db.prepare('DELETE FROM rooms WHERE updated_at < ?');
  }

  load(slug: string): Room | undefined {
    const row = this.#select.get(slug);
    return row ? toRoom(row) : undefined;
  }

  save(room: Room): void {
    this.#upsert.run(
      room.slug,
      room.status,
      room.durationMs,
      room.endTimestamp,
      room.remainingMs,
      room.updatedAt,
    );
  }

  pruneOlderThan(timestamp: number): void {
    this.#prune.run(timestamp);
  }

  close(): void {
    this.#db.close();
  }
}
