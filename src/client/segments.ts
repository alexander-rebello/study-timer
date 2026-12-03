export const SEGMENT_IDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g'] as const;
export type SegmentId = (typeof SEGMENT_IDS)[number];

const GLYPHS: Readonly<Record<string, string>> = {
  '0': 'abcdef',
  '1': 'bc',
  '2': 'abdeg',
  '3': 'abcdg',
  '4': 'bcfg',
  '5': 'acdfg',
  '6': 'acdefg',
  '7': 'abc',
  '8': 'abcdefg',
  '9': 'abcdfg',
  '-': 'g',
};

export const DIGIT_WIDTH = 56;
export const DIGIT_HEIGHT = 96;
const THICKNESS = 12;
const HALF = THICKNESS / 2;
const GAP = 2;
const DIGIT_SPACING = 10;
export const COLON_WIDTH = 16;
/** Horizontal room the italic slant needs at the bottom of the glyphs. */
export const SLANT_PADDING = 10;
export const SLANT_DEG = 6;

export function litSegments(char: string): readonly SegmentId[] {
  const lit = GLYPHS[char] ?? '';
  return SEGMENT_IDS.filter((id) => lit.includes(id));
}

export interface ClockLayout {
  width: number;
  height: number;
  glyphs: { x: number; char: string; colon: boolean }[];
}

/** Positions each character of a time such as "12:34" or "1:02:03". */
export function layoutClock(text: string): ClockLayout {
  let x = 0;
  const glyphs: ClockLayout['glyphs'] = [];
  for (const char of text) {
    const colon = char === ':';
    glyphs.push({ x, char, colon });
    x += (colon ? COLON_WIDTH : DIGIT_WIDTH) + DIGIT_SPACING;
  }
  return { width: Math.max(0, x - DIGIT_SPACING) + SLANT_PADDING, height: DIGIT_HEIGHT, glyphs };
}

function horizontal(y: number, from: number, to: number): string {
  return `${String(from)},${String(y)} ${String(from + HALF)},${String(y - HALF)} ${String(to - HALF)},${String(y - HALF)} ${String(to)},${String(y)} ${String(to - HALF)},${String(y + HALF)} ${String(from + HALF)},${String(y + HALF)}`;
}

function vertical(x: number, from: number, to: number): string {
  return `${String(x)},${String(from)} ${String(x + HALF)},${String(from + HALF)} ${String(x + HALF)},${String(to - HALF)} ${String(x)},${String(to)} ${String(x - HALF)},${String(to - HALF)} ${String(x - HALF)},${String(from + HALF)}`;
}

/** SVG polygon points for one segment inside a digit box. */
export function segmentPoints(id: SegmentId): string {
  const mid = DIGIT_HEIGHT / 2;
  const left = HALF;
  const right = DIGIT_WIDTH - HALF;
  const across: [number, number] = [HALF + GAP, DIGIT_WIDTH - HALF - GAP];
  switch (id) {
    case 'a':
      return horizontal(HALF, ...across);
    case 'g':
      return horizontal(mid, ...across);
    case 'd':
      return horizontal(DIGIT_HEIGHT - HALF, ...across);
    case 'f':
      return vertical(left, HALF + GAP, mid - GAP);
    case 'b':
      return vertical(right, HALF + GAP, mid - GAP);
    case 'e':
      return vertical(left, mid + GAP, DIGIT_HEIGHT - HALF - GAP);
    case 'c':
      return vertical(right, mid + GAP, DIGIT_HEIGHT - HALF - GAP);
  }
}
