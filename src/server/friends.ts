import type { DatabaseSync, StatementSync } from 'node:sqlite';
import type { FriendEntry, FriendStatus } from '../shared/api.ts';

export interface Friendship {
  requesterId: number;
  addresseeId: number;
  accepted: boolean;
}

const STATUS_ORDER: Record<FriendStatus, number> = { incoming: 0, friend: 1, outgoing: 2 };

/** Friend requests and friendships. A row is a request until the addressee accepts it. */
export class FriendStore {
  readonly #between: StatementSync;
  readonly #list: StatementSync;
  readonly #insert: StatementSync;
  readonly #accept: StatementSync;
  readonly #remove: StatementSync;
  readonly #pendingOut: StatementSync;
  readonly #sharedRoom: StatementSync;

  constructor(db: DatabaseSync) {
    this.#between = db.prepare(
      `SELECT requester_id, addressee_id, status FROM friendships
       WHERE (requester_id = ?1 AND addressee_id = ?2) OR (requester_id = ?2 AND addressee_id = ?1)`,
    );
    this.#list = db.prepare(
      `SELECT u.nickname AS nickname, f.status AS status, f.requester_id = ?1 AS mine
       FROM friendships f
       JOIN users u ON u.id = CASE WHEN f.requester_id = ?1 THEN f.addressee_id ELSE f.requester_id END
       WHERE f.requester_id = ?1 OR f.addressee_id = ?1`,
    );
    this.#insert = db.prepare(
      "INSERT INTO friendships (requester_id, addressee_id, status, created_at) VALUES (?, ?, 'pending', ?)",
    );
    this.#accept = db.prepare(
      "UPDATE friendships SET status = 'accepted' WHERE requester_id = ? AND addressee_id = ? AND status = 'pending'",
    );
    this.#remove = db.prepare(
      'DELETE FROM friendships WHERE (requester_id = ?1 AND addressee_id = ?2) OR (requester_id = ?2 AND addressee_id = ?1)',
    );
    this.#pendingOut = db.prepare(
      "SELECT COUNT(*) AS n FROM friendships WHERE requester_id = ? AND status = 'pending'",
    );
    // Shared rooms only: personal rooms use keys starting with "~".
    this.#sharedRoom = db.prepare(
      `SELECT 1 AS yes FROM study_segments x JOIN study_segments y ON x.room_key = y.room_key
       WHERE x.user_id = ? AND y.user_id = ? AND x.room_key NOT LIKE '~%' LIMIT 1`,
    );
  }

  between(a: number, b: number): Friendship | undefined {
    const row = this.#between.get(a, b);
    if (!row) return undefined;
    const { requester_id, addressee_id, status } = row;
    if (typeof requester_id !== 'number' || typeof addressee_id !== 'number') {
      throw new Error('Corrupt friendship row');
    }
    return {
      requesterId: requester_id,
      addresseeId: addressee_id,
      accepted: status === 'accepted',
    };
  }

  /** Friends and open requests, requests that need your answer first. */
  list(userId: number): FriendEntry[] {
    const entries = this.#list.all(userId).map((row): FriendEntry => {
      const { nickname, status, mine } = row;
      if (typeof nickname !== 'string') throw new Error('Corrupt friendship row');
      const kind: FriendStatus =
        status === 'accepted' ? 'friend' : Number(mine) === 1 ? 'outgoing' : 'incoming';
      return { nickname, status: kind };
    });
    return entries.sort(
      (a, b) =>
        STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.nickname.localeCompare(b.nickname),
    );
  }

  request(from: number, to: number, now: number): void {
    this.#insert.run(from, to, now);
  }

  accept(requester: number, addressee: number): boolean {
    return Number(this.#accept.run(requester, addressee).changes) > 0;
  }

  /** Ends a friendship or withdraws or declines a request, whichever exists between the two. */
  remove(a: number, b: number): boolean {
    return Number(this.#remove.run(a, b).changes) > 0;
  }

  outgoingCount(userId: number): number {
    const n = this.#pendingOut.get(userId)?.n;
    return typeof n === 'number' ? n : 0;
  }

  /** True when both people have studied in at least one common shared room. */
  sharedStudyRoom(a: number, b: number): boolean {
    return this.#sharedRoom.get(a, b) !== undefined;
  }
}
