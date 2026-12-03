interface Window {
  count: number;
  resetAt: number;
}

/** Fixed-window in-memory limiter. Resets on restart, which is acceptable for abuse throttling. */
export class RateLimiter {
  readonly #windows = new Map<string, Window>();
  readonly #limit: number;
  readonly #windowMs: number;

  constructor(limit: number, windowMs: number) {
    this.#limit = limit;
    this.#windowMs = windowMs;
  }

  /** Records a hit; returns false when the key is over its limit. */
  hit(key: string, now: number): boolean {
    this.#prune(now);
    const current = this.#windows.get(key);
    if (!current || current.resetAt <= now) {
      this.#windows.set(key, { count: 1, resetAt: now + this.#windowMs });
      return true;
    }
    current.count += 1;
    return current.count <= this.#limit;
  }

  #prune(now: number): void {
    if (this.#windows.size < 1000) return;
    for (const [key, w] of this.#windows) {
      if (w.resetAt <= now) this.#windows.delete(key);
    }
  }
}
