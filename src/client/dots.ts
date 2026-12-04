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

/** Dots for a time such as "04:05", one blank column between glyphs. Unknown characters are skipped. */
export function layoutDots(text: string): DotLayout {
  const dots: Dot[] = [];
  let col = 0;
  for (const char of text) {
    const glyph = GLYPHS[char];
    if (!glyph) continue;
    const width = glyph[0]?.length ?? 0;
    glyph.forEach((line, row) => {
      for (let c = 0; c < width; c++) dots.push({ col: col + c, row, on: line[c] === '#' });
    });
    col += width + 1;
  }
  return { cols: Math.max(0, col - 1), rows: DOT_ROWS, dots };
}
