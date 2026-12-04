import { layoutDots } from './dots.ts';
import { svgEl } from './dom.ts';

/** Dot-matrix display. Unlit dots stay faintly visible, like the segment clock's ghosts. */
export class DotsClock {
  readonly #container: HTMLElement;
  #shape = '';
  #text = '';
  #circles: SVGCircleElement[] = [];

  constructor(container: HTMLElement) {
    this.#container = container;
  }

  set(text: string): void {
    if (text === this.#text) return;
    this.#text = text;
    this.#container.setAttribute('aria-label', text);
    const shape = text.replace(/\d/g, '0');
    if (shape !== this.#shape) this.#build(text, shape);
    else this.#light(text);
  }

  #build(text: string, shape: string): void {
    this.#shape = shape;
    const { cols, rows, dots } = layoutDots(text);
    const svg = svgEl('svg', {
      viewBox: `0 0 ${String(cols)} ${String(rows)}`,
      'aria-hidden': 'true',
      focusable: 'false',
      class: 'dots',
    });
    this.#circles = dots.map((dot) =>
      svgEl('circle', {
        cx: String(dot.col + 0.5),
        cy: String(dot.row + 0.5),
        r: '0.4',
      }),
    );
    svg.append(...this.#circles);
    this.#container.replaceChildren(svg);
    this.#light(text);
  }

  #light(text: string): void {
    layoutDots(text).dots.forEach((dot, i) => {
      this.#circles[i]?.classList.toggle('on', dot.on);
    });
  }
}
