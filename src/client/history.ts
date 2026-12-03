import { safeGet, safeSet, type KeyValueStore } from './storage.ts';

const HISTORY_KEY = 'study_timer_custom_history';
const HISTORY_LIMIT = 5;

/** Recently used custom durations (in minutes), most recent first. Stored per browser. */
export class CustomHistory {
  readonly #store: KeyValueStore;

  constructor(store: KeyValueStore) {
    this.#store = store;
  }

  list(): number[] {
    try {
      const parsed: unknown = JSON.parse(safeGet(this.#store, HISTORY_KEY) ?? '[]');
      return Array.isArray(parsed)
        ? parsed.filter((m): m is number => Number.isInteger(m) && m > 0).slice(0, HISTORY_LIMIT)
        : [];
    } catch {
      return [];
    }
  }

  add(mins: number): void {
    this.#write([mins, ...this.list().filter((m) => m !== mins)].slice(0, HISTORY_LIMIT));
  }

  remove(mins: number): void {
    this.#write(this.list().filter((m) => m !== mins));
  }

  #write(values: number[]): void {
    safeSet(this.#store, HISTORY_KEY, JSON.stringify(values));
  }
}
