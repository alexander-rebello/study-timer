import { el, flushStyles } from './dom.ts';

/** Matches the flip animation length in styles.css. */
const FLIP_MS = 500;

interface Card {
  top: HTMLElement;
  bottom: HTMLElement;
  foldTop: HTMLElement;
  foldBottom: HTMLElement;
  root: HTMLElement;
  value: string;
  timer: number | null;
}

function face(className: string): { box: HTMLElement; text: HTMLElement } {
  const box = el('div', className);
  const text = el('span');
  box.append(text);
  return { box, text };
}

/** Split-flap digits: each digit that changes folds over like a card. */
export class FlipClock {
  readonly #container: HTMLElement;
  readonly #reduceMotion: MediaQueryList;
  #shape = '';
  #text = '';
  #cards: Card[] = [];

  constructor(container: HTMLElement) {
    this.#container = container;
    this.#reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  }

  set(text: string): void {
    if (text === this.#text) return;
    this.#text = text;
    this.#container.setAttribute('aria-label', text);
    const shape = text.replace(/\d/g, '0');
    if (shape !== this.#shape) this.#build(text, shape);
    else this.#update(text);
  }

  #build(text: string, shape: string): void {
    this.#shape = shape;
    this.#cards.forEach((card) => {
      if (card.timer !== null) window.clearTimeout(card.timer);
    });
    this.#cards = [];
    const root = el('div', shape.length > 5 ? 'flip long' : 'flip');
    for (let i = 0; i < text.length; i++) {
      const char = text.charAt(i);
      if (shape[i] === ':') {
        root.append(el('div', 'flip-colon'));
        continue;
      }
      const top = face('flip-half flip-top');
      const bottom = face('flip-half flip-bottom');
      const foldTop = face('flip-half flip-fold-top');
      const foldBottom = face('flip-half flip-fold-bottom');
      const cardRoot = el('div', 'flip-digit');
      cardRoot.append(top.box, bottom.box, foldTop.box, foldBottom.box);
      root.append(cardRoot);
      for (const half of [top, bottom, foldTop, foldBottom]) half.text.textContent = char;
      this.#cards.push({
        top: top.text,
        bottom: bottom.text,
        foldTop: foldTop.text,
        foldBottom: foldBottom.text,
        root: cardRoot,
        value: char,
        timer: null,
      });
    }
    this.#container.replaceChildren(root);
  }

  #update(text: string): void {
    const digits = text.replaceAll(':', '');
    this.#cards.forEach((card, i) => {
      const next = digits.charAt(i);
      if (next === card.value) return;
      this.#flip(card, next);
    });
  }

  #flip(card: Card, next: string): void {
    if (card.timer !== null) window.clearTimeout(card.timer);
    const previous = card.value;
    card.value = next;
    card.top.textContent = next;
    if (this.#reduceMotion.matches) {
      card.bottom.textContent = next;
      card.timer = null;
      return;
    }
    card.foldTop.textContent = previous;
    card.foldBottom.textContent = next;
    // Restart the animation if the previous flip is still running.
    card.root.classList.remove('flipping');
    flushStyles(card.root);
    card.root.classList.add('flipping');
    card.timer = window.setTimeout(() => {
      card.bottom.textContent = next;
      card.root.classList.remove('flipping');
      card.timer = null;
    }, FLIP_MS);
  }
}
