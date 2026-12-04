import { el } from './dom.ts';

/** Large light digits and nothing else. */
export class MinimalClock {
  readonly #container: HTMLElement;
  readonly #digits = el('div', 'minimal');
  #text = '';

  constructor(container: HTMLElement) {
    this.#container = container;
    container.replaceChildren(this.#digits);
  }

  set(text: string): void {
    if (text === this.#text) return;
    this.#text = text;
    this.#container.setAttribute('aria-label', text);
    this.#digits.textContent = text;
    this.#digits.classList.toggle('long', text.length > 5);
  }
}
