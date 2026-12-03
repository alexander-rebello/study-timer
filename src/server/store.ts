import type { DatabaseSync, StatementSync } from 'node:sqlite';
import type { PomodoroPhase, RoomMode, RoomStatus } from '../shared/room.ts';
import type { Room } from './room.ts';

const STATUSES: ReadonlySet<string> = new Set<RoomStatus>(['idle', 'running', 'paused']);
const MODES: ReadonlySet<string> = new Set<RoomMode>(['timer', 'pomodoro']);
const PHASES: ReadonlySet<string> = new Set<PomodoroPhase>(['focus', 'break']);

function toRoom(row: Record<string, unknown>): Room {
  const { slug, status, duration_ms, end_timestamp, remaining_ms, updated_at } = row;
  const { mode, phase, focus_ms, break_ms, cycle } = row;
  if (
    typeof slug !== 'string' ||
    typeof status !== 'string' ||
    !STATUSES.has(status) ||
    typeof duration_ms !== 'number' ||
    (end_timestamp !== null && typeof end_timestamp !== 'number') ||
    typeof remaining_ms !== 'number' ||
    typeof updated_at !== 'number' ||
    typeof mode !== 'string' ||
    !MODES.has(mode) ||
    typeof phase !== 'string' ||
    !PHASES.has(phase) ||
    typeof focus_ms !== 'number' ||
    typeof break_ms !== 'number' ||
    typeof cycle !== 'number'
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
    mode: mode as RoomMode,
    phase: phase as PomodoroPhase,
    focusMs: focus_ms,
    breakMs: break_ms,
    cycle,
  };
}

/** SQLite persistence for rooms, keyed by room key (a public slug or a private room key). */
export class RoomStore {
  readonly #select: StatementSync;
  readonly #upsert: StatementSync;
  readonly #prune: StatementSync;
  readonly #delete: StatementSync;

  constructor(db: DatabaseSync) {
    this.#select = db.prepare('SELECT * FROM rooms WHERE slug = ?');
    this.#upsert = db.prepare(`
      INSERT INTO rooms (slug, status, duration_ms, end_timestamp, remaining_ms, updated_at,
                         mode, phase, focus_ms, break_ms, cycle)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(slug) DO UPDATE SET
        status = excluded.status,
        duration_ms = excluded.duration_ms,
        end_timestamp = excluded.end_timestamp,
        remaining_ms = excluded.remaining_ms,
        updated_at = excluded.updated_at,
        mode = excluded.mode,
        phase = excluded.phase,
        focus_ms = excluded.focus_ms,
        break_ms = excluded.break_ms,
        cycle = excluded.cycle
    `);
    this.#delete = db.prepare('DELETE FROM rooms WHERE slug = ?');
    this.#prune = db.prepare('DELETE FROM rooms WHERE updated_at < ?');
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
      room.mode,
      room.phase,
      room.focusMs,
      room.breakMs,
      room.cycle,
    );
  }

  delete(slug: string): void {
    this.#delete.run(slug);
  }

  pruneOlderThan(timestamp: number): void {
    this.#prune.run(timestamp);
  }
}
