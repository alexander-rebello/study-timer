import type {
  FriendStatus,
  FriendsResponse,
  GoalResponse,
  Granularity,
  HistoryResponse,
  LeaderboardPeriod,
  LeaderboardResponse,
  LeaderboardScope,
  MeResponse,
  UserInfo,
} from '../shared/api.ts';
import type { UserSettings } from '../shared/settings.ts';
import type { PresenceInfo, RoomAction, RoomSnapshot } from '../shared/room.ts';

/** A room slug for a shared room, or null for the visitor's personal room. */
export type RoomTarget = string | null;

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const payload = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok) throw new Error(payload?.error ?? `Request failed (${String(res.status)})`);
  return payload as T;
}

export const timeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

export async function sendAction(target: RoomTarget, action: RoomAction): Promise<void> {
  const path = target === null ? '/api/private/room' : `/api/room/${encodeURIComponent(target)}`;
  await request('POST', path, action);
}

export const getMe = (): Promise<MeResponse> => request('GET', '/api/me');

export async function requestLoginCode(email: string): Promise<void> {
  await request('POST', '/api/auth/request', { email });
}

export async function verifyLoginCode(email: string, code: string): Promise<UserInfo> {
  return (await request<{ user: UserInfo }>('POST', '/api/auth/verify', { email, code })).user;
}

export async function logout(): Promise<void> {
  await request('POST', '/api/auth/logout', {});
}

export async function updateProfile(patch: {
  nickname?: string;
  dailyGoalMinutes?: number | null;
}): Promise<UserInfo> {
  return (await request<{ user: UserInfo }>('PATCH', '/api/me', patch)).user;
}

export async function deleteAccount(email: string): Promise<void> {
  await request('DELETE', '/api/me', { email });
}

export function fetchHistory(granularity: Granularity): Promise<HistoryResponse> {
  const query = new URLSearchParams({ granularity, tz: timeZone() });
  return request('GET', `/api/history?${query.toString()}`);
}

export async function saveSettings(settings: UserSettings): Promise<void> {
  await request('PUT', '/api/settings', settings);
}

export const fetchGoal = (): Promise<GoalResponse> =>
  request('GET', `/api/goal?${new URLSearchParams({ tz: timeZone() }).toString()}`);

export const fetchFriends = (): Promise<FriendsResponse> => request('GET', '/api/friends');

export async function requestFriend(nickname: string): Promise<FriendStatus | 'none'> {
  return (
    await request<{ status: FriendStatus | 'none' }>('POST', '/api/friends/request', { nickname })
  ).status;
}

export async function acceptFriend(nickname: string): Promise<void> {
  await request('POST', '/api/friends/accept', { nickname });
}

/** Ends a friendship, or withdraws or declines a request. */
export async function removeFriend(nickname: string): Promise<void> {
  await request('DELETE', '/api/friends', { nickname });
}

export function fetchLeaderboard(
  slug: string,
  period: LeaderboardPeriod,
  scope: LeaderboardScope,
): Promise<LeaderboardResponse> {
  const query = new URLSearchParams({ period, scope, tz: timeZone() });
  return request('GET', `/api/leaderboard/${encodeURIComponent(slug)}?${query.toString()}`);
}

export async function newRoomSlug(): Promise<string> {
  return (await request<{ slug: string }>('GET', '/api/new-room')).slug;
}

export interface RoomStreamHandlers {
  onSnapshot: (snapshot: RoomSnapshot) => void;
  onPresence: (presence: PresenceInfo) => void;
  onConnectionChange: (connected: boolean) => void;
}

/** Live room updates. EventSource reconnects by itself after network drops. */
export class RoomStream {
  readonly #target: RoomTarget;
  readonly #handlers: RoomStreamHandlers;
  #source: EventSource | null = null;

  constructor(target: RoomTarget, handlers: RoomStreamHandlers) {
    this.#target = target;
    this.#handlers = handlers;
  }

  connect(): void {
    this.close();
    const path =
      this.#target === null
        ? '/api/private/events'
        : `/api/events/${encodeURIComponent(this.#target)}`;
    const source = new EventSource(path);
    source.onopen = (): void => {
      this.#handlers.onConnectionChange(true);
    };
    source.onerror = (): void => {
      this.#handlers.onConnectionChange(false);
    };
    source.onmessage = (e: MessageEvent<string>): void => {
      this.#handlers.onSnapshot(JSON.parse(e.data) as RoomSnapshot);
    };
    source.addEventListener('presence', (e) => {
      this.#handlers.onPresence(JSON.parse((e as MessageEvent<string>).data) as PresenceInfo);
    });
    this.#source = source;
  }

  /** Reopens the stream so the server re-evaluates who this connection belongs to. */
  reconnect(): void {
    this.connect();
  }

  close(): void {
    this.#source?.close();
    this.#source = null;
  }
}
