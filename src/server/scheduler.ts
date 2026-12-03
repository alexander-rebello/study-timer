/** Schedules at most one pending callback per key. Injectable so tests can fire timers by hand. */
export interface Scheduler {
  schedule: (key: string, delayMs: number, run: () => void) => void;
  cancel: (key: string) => void;
}

export function createTimeoutScheduler(): Scheduler {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  return {
    schedule(key: string, delayMs: number, run: () => void): void {
      this.cancel(key);
      const timer = setTimeout(() => {
        timers.delete(key);
        run();
      }, delayMs);
      timer.unref();
      timers.set(key, timer);
    },
    cancel(key: string): void {
      const timer = timers.get(key);
      if (timer !== undefined) clearTimeout(timer);
      timers.delete(key);
    },
  };
}
