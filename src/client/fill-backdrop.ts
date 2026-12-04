import { clamp01 } from './clock-math.ts';
import { el } from './dom.ts';

/**
 * A tinted layer behind the whole page that drains as the phase runs out. It is independent of the
 * watch face, so any watch can have it.
 */
export class FillBackdrop {
  readonly #backdrop = el('div', 'fill-backdrop');
  readonly #level = el('div', 'fill-level');
  #last = '';

  constructor() {
    this.#backdrop.setAttribute('aria-hidden', 'true');
    this.#backdrop.append(this.#level);
    document.body.prepend(this.#backdrop);
  }

  set(remaining: number, onBreak: boolean): void {
    const share = clamp01(remaining);
    const key = `${share.toFixed(3)}|${String(onBreak)}`;
    if (key === this.#last) return;
    this.#last = key;
    this.#level.style.setProperty('transform', `translateY(${String((1 - share) * 100)}%)`);
    this.#level.style.setProperty('background', onBreak ? 'var(--break)' : 'var(--accent)');
  }

  destroy(): void {
    this.#backdrop.remove();
  }
}
