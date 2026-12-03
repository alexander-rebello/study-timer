const CHIME_FREQUENCIES = [523.25, 659.25, 783.99];
const CHIME_REPEAT_MS = 2200;

/** Repeating chime alarm. Browsers only allow audio after a user gesture, hence `unlock()`. */
export class Alarm {
  #ctx: AudioContext | null = null;
  #interval: number | null = null;

  get unlocked(): boolean {
    return this.#ctx?.state === 'running';
  }

  unlock(): void {
    this.#ctx ??= new AudioContext();
    if (this.#ctx.state === 'suspended') void this.#ctx.resume();
  }

  start(): void {
    if (this.#interval !== null) return;
    this.#chime();
    this.#interval = window.setInterval(() => {
      this.#chime();
    }, CHIME_REPEAT_MS);
  }

  stop(): void {
    if (this.#interval === null) return;
    window.clearInterval(this.#interval);
    this.#interval = null;
  }

  #chime(): void {
    const ctx = this.#ctx;
    if (ctx?.state !== 'running') return;
    const now = ctx.currentTime;
    CHIME_FREQUENCIES.forEach((freq, i) => {
      const t = now + i * 0.14;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.exponentialRampToValueAtTime(0.18, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.95);
    });
  }
}
