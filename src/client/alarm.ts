export const ALARM_MAX_MS = 15_000;
export const ALARM_REPEAT_MS = 2_200;

/**
 * Repeats `play` until `stop()` is called or `maxMs` elapses, whichever comes first.
 * The cap stops a forgotten tab from chiming indefinitely.
 */
export class RepeatingAlarm {
  readonly #play: () => void;
  readonly #repeatMs: number;
  readonly #maxMs: number;
  #interval: ReturnType<typeof setInterval> | null = null;
  #limit: ReturnType<typeof setTimeout> | null = null;

  constructor(play: () => void, repeatMs = ALARM_REPEAT_MS, maxMs = ALARM_MAX_MS) {
    this.#play = play;
    this.#repeatMs = repeatMs;
    this.#maxMs = maxMs;
  }

  get active(): boolean {
    return this.#interval !== null;
  }

  start(): void {
    if (this.#interval !== null) return;
    this.#play();
    this.#interval = setInterval(this.#play, this.#repeatMs);
    this.#limit = setTimeout(() => {
      this.stop();
    }, this.#maxMs);
  }

  stop(): void {
    if (this.#interval !== null) clearInterval(this.#interval);
    if (this.#limit !== null) clearTimeout(this.#limit);
    this.#interval = null;
    this.#limit = null;
  }
}
