import { clamp01 } from './clock-math.ts';
import { el } from './dom.ts';

/**
 * The whole page background is the tank: a tinted layer behind everything that drains as time
 * runs out, with large digits in the clock area.
 */
export class FillClock {
  readonly #container: HTMLElement;
  readonly #digits = el('div', 'minimal');
  readonly #backdrop = el('div', 'fill-backdrop');
  readonly #level = el('div', 'fill-level');
  #last = '';
  #tint = '';

  constructor(container: HTMLElement) {
    this.#container = container;
    this.#backdrop.setAttribute('aria-hidden', 'true');
    this.#backdrop.append(this.#level);
    document.body.prepend(this.#backdrop);
    container.replaceChildren(this.#digits);
  }

  set(text: string, remaining: number): void {
    const share = clamp01(remaining);
    const tint = this.#container.classList.contains('break') ? 'var(--break)' : 'var(--accent)';
    const key = `${text}|${share.toFixed(3)}|${tint}`;
    if (key === this.#last) return;
    this.#last = key;
    this.#container.setAttribute('aria-label', text);
    this.#digits.textContent = text;
    this.#digits.classList.toggle('long', text.length > 5);
    this.#level.style.setProperty('transform', `translateY(${String((1 - share) * 100)}%)`);
    if (tint !== this.#tint) {
      this.#tint = tint;
      this.#level.style.setProperty('background', tint);
    }
  }

  destroy(): void {
    this.#backdrop.remove();
  }
}
