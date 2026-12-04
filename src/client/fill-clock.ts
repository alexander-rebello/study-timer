import { clamp01 } from './clock-math.ts';
import { svgEl } from './dom.ts';

const WIDTH = 240;
const HEIGHT = 130;
const RADIUS = 18;

/** A tank that drains as time runs out, with the time over it. */
export class FillClock {
  readonly #container: HTMLElement;
  readonly #level: SVGRectElement;
  readonly #text: SVGTextElement;
  #last = '';

  constructor(container: HTMLElement) {
    this.#container = container;
    const svg = svgEl('svg', {
      viewBox: `0 0 ${String(WIDTH)} ${String(HEIGHT)}`,
      'aria-hidden': 'true',
      focusable: 'false',
      class: 'tank',
    });
    const shape = {
      x: '2',
      y: '2',
      width: String(WIDTH - 4),
      height: String(HEIGHT - 4),
      rx: String(RADIUS),
    };
    const clip = svgEl('clipPath', { id: 'tankClip' });
    clip.append(svgEl('rect', shape));
    this.#level = svgEl('rect', {
      class: 'tank-level',
      x: '0',
      y: '0',
      width: String(WIDTH),
      height: String(HEIGHT),
    });
    const levelClip = svgEl('g', { 'clip-path': 'url(#tankClip)' });
    levelClip.append(this.#level);
    this.#text = svgEl('text', {
      class: 'tank-text',
      x: String(WIDTH / 2),
      y: String(HEIGHT / 2),
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
    });
    svg.append(
      svgEl('defs'),
      svgEl('rect', { class: 'tank-wall', ...shape }),
      levelClip,
      this.#text,
    );
    svg.querySelector('defs')?.append(clip);
    container.replaceChildren(svg);
  }

  set(text: string, remaining: number): void {
    const share = clamp01(remaining);
    const key = `${text}|${share.toFixed(3)}`;
    if (key === this.#last) return;
    this.#last = key;
    this.#container.setAttribute('aria-label', text);
    this.#text.textContent = text;
    this.#text.setAttribute('font-size', text.length > 5 ? '44' : '60');
    this.#level.style.setProperty('transform', `translateY(${String((1 - share) * HEIGHT)}px)`);
  }
}
