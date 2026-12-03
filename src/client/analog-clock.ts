import { handAngles, type HandAngles } from './hands.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';
const CENTER = 100;

function node<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) n.setAttribute(name, value);
  return n;
}

/** An analog watch face that shows the remaining time as hours, minutes and seconds hands. */
export class AnalogClock {
  readonly #container: HTMLElement;
  readonly #hands: Record<keyof HandAngles, SVGElement>;
  readonly #readout: SVGTextElement;
  #text = '';

  constructor(container: HTMLElement) {
    this.#container = container;
    const svg = node('svg', {
      viewBox: '0 0 200 200',
      'aria-hidden': 'true',
      focusable: 'false',
      class: 'analog',
    });
    svg.append(node('circle', { class: 'face', cx: '100', cy: '100', r: '96' }));
    for (let i = 0; i < 60; i++) {
      const major = i % 5 === 0;
      const outer = 90;
      const inner = major ? 78 : 84;
      const rad = (i * 6 * Math.PI) / 180;
      svg.append(
        node('line', {
          class: major ? 'tick major' : 'tick',
          x1: (CENTER + Math.sin(rad) * inner).toFixed(2),
          y1: (CENTER - Math.cos(rad) * inner).toFixed(2),
          x2: (CENTER + Math.sin(rad) * outer).toFixed(2),
          y2: (CENTER - Math.cos(rad) * outer).toFixed(2),
        }),
      );
    }
    this.#readout = node('text', { class: 'readout', x: '100', y: '138', 'text-anchor': 'middle' });
    svg.append(this.#readout);
    const hand = (cls: string, length: number, tail: number): SVGElement => {
      const line = node('line', {
        class: cls,
        x1: '100',
        y1: String(CENTER + tail),
        x2: '100',
        y2: String(CENTER - length),
      });
      svg.append(line);
      return line;
    };
    this.#hands = {
      hour: hand('hand hour', 48, 8),
      minute: hand('hand minute', 70, 10),
      second: hand('hand second', 80, 16),
    };
    svg.append(node('circle', { class: 'hub', cx: '100', cy: '100', r: '4' }));
    container.replaceChildren(svg);
  }

  set(text: string): void {
    if (text === this.#text) return;
    this.#text = text;
    this.#container.setAttribute('aria-label', text);
    this.#readout.textContent = text;
    const angles = handAngles(text);
    for (const key of ['hour', 'minute', 'second'] as const) {
      this.#hands[key].setAttribute('transform', `rotate(${String(angles[key])} 100 100)`);
    }
  }
}
