import type { MeResponse, UserInfo } from '../shared/api.ts';
import { getMe } from './api.ts';

/** Who is signed in. Pages react to changes through `onChange`. */
export class Session {
  #state: MeResponse = { user: null, authEnabled: false };
  readonly #listeners: (() => void)[] = [];

  get user(): UserInfo | null {
    return this.#state.user;
  }

  get authEnabled(): boolean {
    return this.#state.authEnabled;
  }

  onChange(listener: () => void): void {
    this.#listeners.push(listener);
  }

  async refresh(): Promise<void> {
    try {
      this.#state = await getMe();
    } catch {
      this.#state = { user: null, authEnabled: false };
    }
    this.#emit();
  }

  set(user: UserInfo | null): void {
    this.#state = { ...this.#state, user };
    this.#emit();
  }

  #emit(): void {
    this.#listeners.forEach((listener) => {
      listener();
    });
  }
}
