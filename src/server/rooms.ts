import type { ServerResponse } from 'node:http';
import {
  PRESENCE_MEMBER_LIMIT,
  type PresenceInfo,
  type RoomAction,
  type RoomSnapshot,
} from '../shared/room.ts';
import { HttpError } from './http.ts';
import { SseHub, writeFrame } from './hub.ts';
import { applyAction, createRoom, settle, type Room } from './room.ts';
import type { Scheduler } from './scheduler.ts';
import type { RoomStore } from './store.ts';
import type { StudyTracker } from './study.ts';
import type { User, UserStore } from './users.ts';

/** Identifies the room a request addresses: a shared slug, or a personal room key. */
export interface RoomTarget {
  key: string;
  isPrivate: boolean;
}

export function targetFor(key: string): RoomTarget {
  // Personal keys start with "~", which no public slug can contain.
  return { key, isPrivate: key.startsWith('~') };
}

export interface RoomRuntimeDeps {
  store: RoomStore;
  users: UserStore;
  hub: SseHub;
  tracker: StudyTracker;
  scheduler: Scheduler;
  clock: () => number;
  roomTtlMs: number;
  /** Build fingerprint of the static files being served. */
  version: string;
}

/**
 * Live room behaviour: loading state, serving SSE streams, applying actions, rolling Pomodoro
 * phases at their boundaries and telling people who else is in the room.
 */
export class RoomRuntime {
  readonly #d: RoomRuntimeDeps;

  constructor(deps: RoomRuntimeDeps) {
    this.#d = deps;
  }

  load(key: string, now: number): Room {
    const stored = this.#d.store.load(key);
    return stored && now - stored.updatedAt <= this.#d.roomTtlMs
      ? settle(stored, now)
      : createRoom(key, now);
  }

  snapshot(room: Room, target: RoomTarget, now: number): RoomSnapshot {
    return {
      // The private key embeds an account or browser id, so it is never sent to clients.
      slug: target.isPrivate ? 'private' : room.slug,
      status: room.status,
      durationMs: room.durationMs,
      endTimestamp: room.endTimestamp,
      remainingMs: room.remainingMs,
      serverNow: now,
      mode: room.mode,
      phase: room.phase,
      focusMs: room.focusMs,
      breakMs: room.breakMs,
      cycle: room.cycle,
      version: this.#d.version,
    };
  }

  open(res: ServerResponse, target: RoomTarget, user: User | undefined, now: number): void {
    const { hub, tracker, scheduler, clock } = this.#d;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      // Disables response buffering in nginx so events are delivered immediately.
      'X-Accel-Buffering': 'no',
    });
    const room = this.load(target.key, now);
    writeFrame(res, null, this.snapshot(room, target, now));
    hub.subscribe(target.key, res, user?.id ?? null);
    if (user) tracker.connect(target.key, user.id, room, now);
    this.#arm(target, room, now);
    this.publishPresence(target, now);

    res.on('close', () => {
      const closedAt = clock();
      if (user) tracker.disconnect(target.key, user.id, closedAt);
      if (hub.count(target.key) === 0) scheduler.cancel(target.key);
      this.publishPresence(target, closedAt);
    });
  }

  apply(target: RoomTarget, action: RoomAction, now: number): void {
    const result = applyAction(this.load(target.key, now), action, now);
    if (!result.ok) throw new HttpError(400, result.error);
    this.#commit(target, result.room, now);
  }

  /** Tells everyone in a shared room who is here and who is studying. */
  publishPresence(target: RoomTarget, now: number): void {
    if (target.isPrivate) return;
    this.#d.hub.publishEvent(target.key, 'presence', this.#presence(target.key, now));
  }

  #commit(target: RoomTarget, room: Room, now: number): void {
    const { store, tracker, hub } = this.#d;
    store.save(room);
    tracker.roomChanged(target.key, room, now);
    hub.publish(target.key, this.snapshot(room, target, now));
    this.#arm(target, room, now);
    this.publishPresence(target, now);
  }

  /** Pomodoro phases change on the server clock, so a timer wakes the room at each boundary. */
  #arm(target: RoomTarget, room: Room, now: number): void {
    const { scheduler, hub } = this.#d;
    scheduler.cancel(target.key);
    if (
      room.mode !== 'pomodoro' ||
      room.status !== 'running' ||
      room.endTimestamp === null ||
      hub.count(target.key) === 0
    ) {
      return;
    }
    scheduler.schedule(target.key, Math.max(0, room.endTimestamp - now), () => {
      this.#onPhaseEnd(target);
    });
  }

  #onPhaseEnd(target: RoomTarget): void {
    const { store, hub, clock } = this.#d;
    const now = clock();
    const stored = store.load(target.key);
    if (!stored || hub.count(target.key) === 0) return;
    const settled = settle(stored, now);
    // A timer that fires a millisecond early finds nothing to roll over and simply re-arms.
    if (settled === stored) this.#arm(target, stored, now);
    else this.#commit(target, { ...settled, updatedAt: now }, now);
  }

  #presence(key: string, now: number): PresenceInfo {
    const { hub, tracker, users } = this.#d;
    const { userIds, anonymous } = hub.members(key);
    const studying = tracker.studying(key, now);
    const members = [...new Set(userIds)].flatMap((id) => {
      const user = users.findById(id);
      return user ? [{ nickname: user.nickname, studying: studying.has(id) }] : [];
    });
    members.sort(
      (a, b) => Number(b.studying) - Number(a.studying) || a.nickname.localeCompare(b.nickname),
    );
    return {
      members: members.slice(0, PRESENCE_MEMBER_LIMIT),
      anonymous,
      more: Math.max(0, members.length - PRESENCE_MEMBER_LIMIT),
    };
  }
}
