import type { Room } from './room.ts';
import type { SegmentSink } from './study-store.ts';

interface OpenSegment {
  id: number;
  /** When the room's countdown ends; the segment never extends past this. */
  until: number;
}

/**
 * Credits study time to signed-in users who are connected to a room while its timer runs.
 * A person who joins mid-session is credited from the moment they connect.
 *
 * Open segments are written to the database immediately and extended by `heartbeat`, so a
 * crash loses at most one heartbeat interval of time.
 */
export class StudyTracker {
  readonly #sink: SegmentSink;
  /** roomKey -> userId -> number of open connections (tabs, devices). */
  readonly #presence = new Map<string, Map<number, number>>();
  /** roomKey -> end of the currently running countdown. Absent when the room is not running. */
  readonly #until = new Map<string, number>();
  readonly #open = new Map<string, Map<number, OpenSegment>>();
  /** userId -> subject that new study time is tagged with. */
  readonly #subjects = new Map<number, number | null>();

  constructor(sink: SegmentSink) {
    this.#sink = sink;
  }

  connect(
    roomKey: string,
    userId: number,
    subjectId: number | null,
    room: Room,
    now: number,
  ): void {
    this.#subjects.set(userId, subjectId);
    this.#trackRoom(roomKey, room, now);
    const users = this.#presence.get(roomKey) ?? new Map<number, number>();
    users.set(userId, (users.get(userId) ?? 0) + 1);
    this.#presence.set(roomKey, users);
    this.#sync(roomKey, now);
  }

  disconnect(roomKey: string, userId: number, now: number): void {
    const users = this.#presence.get(roomKey);
    const remaining = (users?.get(userId) ?? 0) - 1;
    if (!users || remaining > 0) {
      if (users && remaining > 0) users.set(userId, remaining);
      return;
    }
    users.delete(userId);
    const segment = this.#open.get(roomKey)?.get(userId);
    if (segment) this.#finish(roomKey, userId, segment, now);
    if (users.size === 0) {
      this.#presence.delete(roomKey);
      this.#until.delete(roomKey);
      this.#open.delete(roomKey);
    }
  }

  roomChanged(roomKey: string, room: Room, now: number): void {
    this.#trackRoom(roomKey, room, now);
    this.#sync(roomKey, now);
  }

  /** Re-tags a person's ongoing study: time so far keeps the old subject, the rest gets the new one. */
  setSubject(userId: number, subjectId: number | null, now: number): void {
    if (this.#subjects.get(userId) === subjectId) return;
    this.#subjects.set(userId, subjectId);
    for (const [roomKey, segments] of [...this.#open]) {
      const segment = segments.get(userId);
      if (segment) {
        this.#finish(roomKey, userId, segment, now);
        this.#sync(roomKey, now);
      }
    }
  }

  /** Users currently being credited in a room. */
  studying(roomKey: string, now: number): Set<number> {
    this.#sync(roomKey, now);
    return new Set(this.#open.get(roomKey)?.keys());
  }

  /** Forgets a deleted account; returns the rooms it was present in. */
  removeUser(userId: number, now: number): string[] {
    const rooms: string[] = [];
    for (const [roomKey, users] of [...this.#presence]) {
      if (!users.has(userId)) continue;
      rooms.push(roomKey);
      const segment = this.#open.get(roomKey)?.get(userId);
      if (segment) this.#finish(roomKey, userId, segment, now);
      users.delete(userId);
    }
    this.#subjects.delete(userId);
    return rooms;
  }

  /** Persists progress of open segments and closes those whose countdown has ended. */
  heartbeat(now: number): void {
    for (const roomKey of [...this.#open.keys()]) this.#sync(roomKey, now);
    for (const segments of this.#open.values()) {
      for (const segment of segments.values()) this.#sink.extend(segment.id, now);
    }
  }

  closeAll(now: number): void {
    for (const [roomKey, segments] of this.#open) {
      for (const [userId, segment] of segments) this.#finish(roomKey, userId, segment, now);
    }
    this.#open.clear();
    this.#presence.clear();
    this.#until.clear();
  }

  #trackRoom(roomKey: string, room: Room, now: number): void {
    // Breaks do not count as studying.
    if (
      room.status === 'running' &&
      room.phase === 'focus' &&
      room.endTimestamp !== null &&
      room.endTimestamp > now
    ) {
      this.#until.set(roomKey, room.endTimestamp);
    } else {
      this.#until.delete(roomKey);
    }
  }

  #sync(roomKey: string, now: number): void {
    const until = this.#until.get(roomKey);
    const live = until !== undefined && until > now ? until : undefined;
    const segments = this.#open.get(roomKey) ?? new Map<number, OpenSegment>();

    for (const [userId, segment] of segments) {
      if (segment.until <= now || live === undefined) {
        this.#finish(roomKey, userId, segment, now);
      } else {
        segment.until = live;
      }
    }

    if (live !== undefined) {
      for (const userId of this.#presence.get(roomKey)?.keys() ?? []) {
        if (!segments.has(userId)) {
          segments.set(userId, {
            id: this.#sink.open(userId, roomKey, now, this.#subjects.get(userId) ?? null),
            until: live,
          });
        }
      }
    }
    if (segments.size > 0) this.#open.set(roomKey, segments);
    else this.#open.delete(roomKey);
  }

  #finish(roomKey: string, userId: number, segment: OpenSegment, now: number): void {
    this.#sink.close(segment.id, Math.min(now, segment.until));
    this.#open.get(roomKey)?.delete(userId);
  }
}
