/** The subset of the Web Storage API the app uses, so logic can be tested without a browser. */
export interface KeyValueStore {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

/** Reads and writes never throw: storage can be blocked or full, and nothing here is critical. */
export function safeGet(store: KeyValueStore, key: string): string | null {
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
}

export function safeSet(store: KeyValueStore, key: string, value: string): void {
  try {
    store.setItem(key, value);
  } catch {
    // Intentionally ignored: preferences simply do not persist when storage is unavailable.
  }
}
