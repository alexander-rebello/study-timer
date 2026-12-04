import type { DatabaseSync, StatementSync } from 'node:sqlite';
import type { Segment } from './stats.ts';

export interface SegmentSink {
  open: (userId: number, roomKey: string, startMs: number) => number;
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
  readonly #friendsBoard: StatementSync;
  readonly #first: StatementSync;

  constructor(db: DatabaseSync) {
    this.#insert = db.prepare(
      'INSERT INTO study_segments (user_id, room_key, start_ms, end_ms) VALUES (?, ?, ?, ?) RETURNING id',
    );
    this.#update = db.prepare('UPDATE study_segments SET end_ms = ? WHERE id = ?');
    this.#first = db.prepare('SELECT MIN(start_ms) AS first FROM study_segments WHERE user_id = ?');
    this.#deleteEmpty = db.prepare(
      'DELETE FROM study_segments WHERE id = ? AND end_ms <= start_ms',
    );
    this.#since = db.prepare(
      `SELECT start_ms, end_ms FROM study_segments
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
    // You and your accepted friends, ranked by everything studied in the period. Unlike the room
    // board, people with no time stay listed (as zero) so the board always shows who is on it.
    this.#friendsBoard = db.prepare(
      `SELECT u.id AS user_id, u.nickname AS nickname,
              COALESCE(SUM(s.end_ms - MAX(s.start_ms, ?)), 0) AS ms
       FROM users u
       LEFT JOIN study_segments s ON s.user_id = u.id AND s.end_ms > ?
       WHERE u.id = ?
         OR u.id IN (
           SELECT addressee_id FROM friendships WHERE requester_id = ? AND status = 'accepted'
           UNION
           SELECT requester_id FROM friendships WHERE addressee_id = ? AND status = 'accepted')
       GROUP BY u.id
       ORDER BY ms DESC, u.nickname
       LIMIT ?`,
    );
  }

  open(userId: number, roomKey: string, startMs: number): number {
    const id = this.#insert.get(userId, roomKey, startMs, startMs)?.id;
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

  segmentsSince(userId: number, sinceMs: number): Segment[] {
    return this.#since.all(userId, sinceMs).map((row) => {
      const { start_ms, end_ms } = row;
      if (typeof start_ms !== 'number' || typeof end_ms !== 'number') {
        throw new Error('Corrupt segment row');
      }
      return { startMs: start_ms, endMs: end_ms };
    });
  }

  /** When the user first studied, or null if they never have. */
  firstStartMs(userId: number): number | null {
    const first = this.#first.get(userId)?.first;
    return typeof first === 'number' ? first : null;
  }

  leaderboard(roomKey: string, sinceMs: number, limit: number): LeaderboardRow[] {
    return this.#leaderboard.all(sinceMs, sinceMs, roomKey, limit).map(toLeaderboardRow);
  }

  friendsLeaderboard(userId: number, sinceMs: number, limit: number): LeaderboardRow[] {
    return this.#friendsBoard
      .all(sinceMs, sinceMs, userId, userId, userId, limit)
      .map(toLeaderboardRow);
  }
}

function toLeaderboardRow(row: Record<string, unknown>): LeaderboardRow {
  const { user_id, nickname, ms } = row;
  if (typeof user_id !== 'number' || typeof nickname !== 'string' || typeof ms !== 'number') {
    throw new Error('Corrupt leaderboard row');
  }
  return { userId: user_id, nickname, ms };
}
