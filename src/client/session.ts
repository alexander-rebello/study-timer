import type { MeResponse, UserInfo } from '../shared/api.ts';
import type { UserSettings } from '../shared/settings.ts';
import { getMe } from './api.ts';

/** Who is signed in. Pages react to changes through `onChange`. */
export class Session {
  #state: MeResponse = { user: null, authEnabled: false, settings: null, version: '' };
  readonly #listeners: (() => void)[] = [];

  get user(): UserInfo | null {
    return this.#state.user;
  }

  /** The account's saved settings, or null when signed out or none were saved yet. */
  get settings(): UserSettings | null {
    return this.#state.settings;
  }

  get authEnabled(): boolean {
    return this.#state.authEnabled;
  }

  /** The server's build as of the last refresh; empty when it could not be reached. */
  get version(): string {
    return this.#state.version;
  }

  onChange(listener: () => void): void {
    this.#listeners.push(listener);
  }

  async refresh(): Promise<void> {
    try {
      this.#state = await getMe();
    } catch {
      this.#state = { user: null, authEnabled: false, settings: null, version: '' };
    }
    this.#emit();
  }

  set(user: UserInfo | null): void {
    this.#state = { ...this.#state, user, settings: user === null ? null : this.#state.settings };
    this.#emit();
  }

  #emit(): void {
    this.#listeners.forEach((listener) => {
      listener();
    });
  }
}
