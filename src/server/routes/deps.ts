import type { SseHub } from '../hub.ts';
import type { AuthService } from '../auth.ts';
import type { RateLimiter } from '../ratelimit.ts';
import type { RoomRuntime } from '../rooms.ts';
import type { Sessions } from '../sessions.ts';
import type { StaticFile } from '../static.ts';
import type { RoomStore } from '../store.ts';
import type { StudyTracker } from '../study.ts';
import type { StudyStore } from '../study-store.ts';
import type { SubjectStore } from '../subjects.ts';
import type { UserStore } from '../users.ts';

/** Everything route handlers need, assembled once in createApp. */
export interface RouteDeps {
  clock: () => number;
  store: RoomStore;
  users: UserStore;
  subjects: SubjectStore;
  study: StudyStore;
  /** Null when no mail transport is configured; accounts are then disabled. */
  auth: AuthService | null;
  sessions: Sessions;
  tracker: StudyTracker;
  hub: SseHub;
  rooms: RoomRuntime;
  index: StaticFile;
  requestLimiter: RateLimiter;
  verifyLimiter: RateLimiter;
  trustProxy: boolean;
  requireAuth: () => AuthService;
  /** Persists in-flight study time before reads, at most every few seconds. */
  flushIfStale: (now: number) => void;
}
