import type { DatabaseSync, StatementSync } from 'node:sqlite';
import type { Segment } from './stats.ts';

export interface SubjectSegment extends Segment {
  subjectId: number | null;
}

export interface SegmentSink {
  open: (userId: number, roomKey: string, startMs: number, subjectId: number | null) => number;
  extend: (id: number, endMs: number) => void;
  close: (id: number, endMs: number) => void;
}

export interface LeaderboardRow {
  userId: number;
  nickname: string;
  ms: number;
}

/** Persistence for studied time, stored as intervals so any period can be aggregated later. */
export class StudyStore implements SegmentSink {
  readonly #insert: StatementSync;
  readonly #update: StatementSync;
  readonly #deleteEmpty: StatementSync;
  readonly #since: StatementSync;
  readonly #leaderboard: StatementSync;

  constructor(db: DatabaseSync) {
    this.#insert = db.prepare(
      'INSERT INTO study_segments (user_id, room_key, start_ms, end_ms, subject_id) VALUES (?, ?, ?, ?, ?) RETURNING id',
    );
    this.#update = db.prepare('UPDATE study_segments SET end_ms = ? WHERE id = ?');
    this.#deleteEmpty = db.prepare(
      'DELETE FROM study_segments WHERE id = ? AND end_ms <= start_ms',
    );
    this.#since = db.prepare(
      `SELECT start_ms, end_ms, subject_id FROM study_segments
       WHERE user_id = ? AND end_ms > ? ORDER BY start_ms`,
    );
    // Members are people who have studied in the room at least once; each is ranked by
    // everything they studied in the period, in any room.
    this.#leaderboard = db.prepare(
      `SELECT u.id AS user_id, u.nickname AS nickname, SUM(s.end_ms - MAX(s.start_ms, ?)) AS ms
       FROM study_segments s JOIN users u ON u.id = s.user_id
       WHERE s.end_ms > ?
         AND s.user_id IN (SELECT user_id FROM study_segments WHERE room_key = ?)
       GROUP BY u.id
       HAVING ms > 0
       ORDER BY ms DESC, u.nickname
       LIMIT ?`,
    );
  }

  open(userId: number, roomKey: string, startMs: number, subjectId: number | null): number {
    const id = this.#insert.get(userId, roomKey, startMs, startMs, subjectId)?.id;
    if (typeof id !== 'number') throw new Error('Segment insert returned no id');
    return id;
  }

  extend(id: number, endMs: number): void {
    this.#update.run(endMs, id);
  }

  close(id: number, endMs: number): void {
    this.#update.run(endMs, id);
    this.#deleteEmpty.run(id);
  }

  segmentsSince(userId: number, sinceMs: number): SubjectSegment[] {
    return this.#since.all(userId, sinceMs).map((row) => {
      const { start_ms, end_ms, subject_id } = row;
      if (
        typeof start_ms !== 'number' ||
        typeof end_ms !== 'number' ||
        (subject_id !== null && typeof subject_id !== 'number')
      ) {
        throw new Error('Corrupt segment row');
      }
      return { startMs: start_ms, endMs: end_ms, subjectId: subject_id };
    });
  }

  leaderboard(roomKey: string, sinceMs: number, limit: number): LeaderboardRow[] {
    return this.#leaderboard.all(sinceMs, sinceMs, roomKey, limit).map((row) => {
      const { user_id, nickname, ms } = row;
      if (typeof user_id !== 'number' || typeof nickname !== 'string' || typeof ms !== 'number') {
        throw new Error('Corrupt leaderboard row');
      }
      return { userId: user_id, nickname, ms };
    });
  }
}
