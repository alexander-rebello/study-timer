import {
  COLON_WIDTH,
  DIGIT_HEIGHT,
  layoutClock,
  litSegments,
  SEGMENT_IDS,
  segmentPoints,
  SLANT_DEG,
  SLANT_PADDING,
  type SegmentId,
} from './segments.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgNode<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  return node;
}

interface DigitNodes {
  segments: Map<SegmentId, SVGPolygonElement>;
}

/** Seven-segment readout. Unlit segments stay faintly visible, like a real LED display. */
export class SegmentClock {
  readonly #container: HTMLElement;
  readonly #slant: number;
  #shape = '';
  #text = '';
  #digits: DigitNodes[] = [];

  /** `slanted` gives the italic LED look; unslanted is the flat LCD look. */
  constructor(container: HTMLElement, slanted: boolean) {
    this.#container = container;
    this.#slant = slanted ? SLANT_DEG : 0;
  }

  set(text: string): void {
    if (text === this.#text) return;
    this.#text = text;
    this.#container.setAttribute('aria-label', text);
    const shape = text.replace(/[\d-]/g, '0');
    if (shape !== this.#shape) this.#build(text, shape);
    else this.#light(text);
  }

  #build(text: string, shape: string): void {
    this.#shape = shape;
    const layout = layoutClock(text);
    const svg = svgNode('svg', {
      viewBox: `0 0 ${String(layout.width)} ${String(layout.height)}`,
      'aria-hidden': 'true',
      focusable: 'false',
    });
    const group = svgNode('g', {
      transform: `translate(${String(SLANT_PADDING)} 0) skewX(${String(-this.#slant)})`,
    });
    this.#digits = [];
    for (const glyph of layout.glyphs) {
      if (glyph.colon) {
        const cx = glyph.x + COLON_WIDTH / 2;
        for (const cy of [DIGIT_HEIGHT * 0.32, DIGIT_HEIGHT * 0.68]) {
          group.append(
            svgNode('rect', {
              class: 'dot',
              x: String(cx - 5),
              y: String(cy - 5),
              width: '10',
              height: '10',
            }),
          );
        }
        continue;
      }
      const digit = svgNode('g', { transform: `translate(${String(glyph.x)} 0)` });
      const segments = new Map<SegmentId, SVGPolygonElement>();
      for (const id of SEGMENT_IDS) {
        const polygon = svgNode('polygon', { class: 'seg', points: segmentPoints(id) });
        segments.set(id, polygon);
        digit.append(polygon);
      }
      group.append(digit);
      this.#digits.push({ segments });
    }
    svg.append(group);
    this.#container.replaceChildren(svg);
    this.#light(text);
  }

  #light(text: string): void {
    const chars = text.split('').filter((c) => c !== ':');
    this.#digits.forEach((digit, i) => {
      const lit = litSegments(chars[i] ?? '');
      for (const [id, polygon] of digit.segments) polygon.classList.toggle('on', lit.includes(id));
    });
  }
}
