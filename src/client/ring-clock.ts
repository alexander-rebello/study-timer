import { clamp01 } from './clock-math.ts';
import { svgEl } from './dom.ts';

const RADIUS = 86;

/** A progress ring that empties as time runs out, with the time in the middle. */
export class RingClock {
  readonly #container: HTMLElement;
  readonly #arc: SVGCircleElement;
  readonly #text: SVGTextElement;
  #last = '';

  constructor(container: HTMLElement) {
    this.#container = container;
    const svg = svgEl('svg', {
      viewBox: '0 0 200 200',
      'aria-hidden': 'true',
      focusable: 'false',
      class: 'ring',
    });
    const geometry = { cx: '100', cy: '100', r: String(RADIUS) };
    svg.append(svgEl('circle', { class: 'ring-track', ...geometry }));
    this.#arc = svgEl('circle', {
      class: 'ring-arc',
      ...geometry,
      pathLength: '100',
      'stroke-dasharray': '100',
      transform: 'rotate(-90 100 100)',
    });
    this.#text = svgEl('text', {
      class: 'ring-text',
      x: '100',
      y: '100',
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
    });
    svg.append(this.#arc, this.#text);
    container.replaceChildren(svg);
  }

  set(text: string, remaining: number): void {
    const share = clamp01(remaining);
    const key = `${text}|${share.toFixed(3)}`;
    if (key === this.#last) return;
    this.#last = key;
    this.#container.setAttribute('aria-label', text);
    this.#text.textContent = text;
    // Hours need a smaller size to stay inside the ring.
    this.#text.setAttribute('font-size', text.length > 5 ? '30' : '42');
    this.#arc.style.setProperty('stroke-dashoffset', String(100 - share * 100));
    // A zero-length dash with round caps would still draw a dot.
    this.#arc.style.setProperty('opacity', share > 0 ? '1' : '0');
  }
}
