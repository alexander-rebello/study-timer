import { parseSettings, type UserSettings } from '../shared/settings.ts';
import { safeGet, safeSet, type KeyValueStore } from './storage.ts';

/** The local copy: the source for visitors, and a cache that lets signed-in users paint without a request. */
export const SETTINGS_KEY = 'study_timer_settings';

/**
 * Appearance, alarm and suggestion settings. Stored in the browser; once signed in, the account's
 * copy is authoritative and every change is saved to it as well.
 */
export class Preferences {
  readonly #store: KeyValueStore;
  readonly #save: (settings: UserSettings) => Promise<void>;
  readonly #onError: (message: string) => void;
  readonly #listeners: ((settings: UserSettings) => void)[] = [];
  #value: UserSettings;
  #signedIn = false;

  constructor(
    store: KeyValueStore,
    save: (settings: UserSettings) => Promise<void>,
    onError: (message: string) => void,
  ) {
    this.#store = store;
    this.#save = save;
    this.#onError = onError;
    this.#value = readLocal(store);
  }

  get value(): UserSettings {
    return this.#value;
  }

  onChange(listener: (settings: UserSettings) => void): void {
    this.#listeners.push(listener);
  }

  update(change: (current: UserSettings) => UserSettings): void {
    this.#set(change(this.#value));
    this.#push();
  }

  /**
   * Follows the session. On sign-in the account's settings replace the local ones; an account
   * that never saved any receives this device's instead, so nothing customised is lost.
   */
  adopt(signedIn: boolean, remote: UserSettings | null): void {
    if (signedIn === this.#signedIn) return;
    this.#signedIn = signedIn;
    if (!signedIn) return;
    if (remote === null) this.#push();
    else this.#set(remote);
  }

  #set(next: UserSettings): void {
    this.#value = next;
    safeSet(this.#store, SETTINGS_KEY, JSON.stringify(next));
    this.#listeners.forEach((listener) => {
      listener(next);
    });
  }

  #push(): void {
    if (!this.#signedIn) return;
    this.#save(this.#value).catch((err: unknown) => {
      this.#onError(err instanceof Error ? err.message : String(err));
    });
  }
}

export function readLocal(store: KeyValueStore): UserSettings {
  try {
    return parseSettings(JSON.parse(safeGet(store, SETTINGS_KEY) ?? 'null'));
  } catch {
    return parseSettings(null);
  }
}
