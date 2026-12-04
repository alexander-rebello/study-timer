/** 5x7 dot-matrix glyphs; '#' is a lit dot. */
export const DOT_COLS = 5;
export const DOT_ROWS = 7;

const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '3': ['.###.', '#...#', '....#', '..##.', '....#', '#...#', '.###.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
  '-': ['.....', '.....', '.....', '#####', '.....', '.....', '.....'],
  ':': ['.', '.', '#', '.', '#', '.', '.'],
};

export interface Dot {
  col: number;
  row: number;
  on: boolean;
}

export interface DotLayout {
  cols: number;
  rows: number;
  dots: Dot[];
}

/**
 * Dots for a time such as "04:05". Between glyphs sits a column of dots that never light, so the
 * matrix is unbroken like a real display. Unknown characters are skipped.
 */
export function layoutDots(text: string): DotLayout {
  const dots: Dot[] = [];
  let col = 0;
  const glyphs: (readonly string[])[] = [];
  for (let i = 0; i < text.length; i++) {
    const glyph = GLYPHS[text.charAt(i)];
    if (glyph) glyphs.push(glyph);
  }
  glyphs.forEach((glyph, index) => {
    const width = glyph[0]?.length ?? 0;
    glyph.forEach((line, row) => {
      for (let c = 0; c < width; c++) dots.push({ col: col + c, row, on: line[c] === '#' });
    });
    col += width;
    if (index < glyphs.length - 1) {
      for (let row = 0; row < DOT_ROWS; row++) dots.push({ col, row, on: false });
      col += 1;
    }
  });
  return { cols: col, rows: DOT_ROWS, dots };
}
