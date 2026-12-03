import type { FriendEntry, FriendStatus } from '../shared/api.ts';
import { acceptFriend, fetchFriends, removeFriend, requestFriend } from './api.ts';

const keyOf = (nickname: string): string => nickname.normalize('NFKC').toLowerCase();

/** Your friends and open requests, shared by the leaderboard, the presence strip and the profile. */
export class FriendsModel {
  #entries: FriendEntry[] = [];
  readonly #listeners: (() => void)[] = [];

  get entries(): readonly FriendEntry[] {
    return this.#entries;
  }

  /** Null when there is no relationship yet. Nicknames are unique ignoring case. */
  statusOf(nickname: string): FriendStatus | null {
    const key = keyOf(nickname);
    return this.#entries.find((e) => keyOf(e.nickname) === key)?.status ?? null;
  }

  onChange(listener: () => void): void {
    this.#listeners.push(listener);
  }

  async load(): Promise<void> {
    this.#set((await fetchFriends()).friends);
  }

  clear(): void {
    this.#set([]);
  }

  async request(nickname: string): Promise<void> {
    await requestFriend(nickname);
    await this.load();
  }

  async accept(nickname: string): Promise<void> {
    await acceptFriend(nickname);
    await this.load();
  }

  async remove(nickname: string): Promise<void> {
    await removeFriend(nickname);
    await this.load();
  }

  #set(entries: FriendEntry[]): void {
    this.#entries = entries;
    this.#listeners.forEach((listener) => {
      listener();
    });
  }
}
