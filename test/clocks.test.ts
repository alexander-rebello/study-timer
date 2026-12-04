import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { clamp01 } from '../src/client/clock-math.ts';
import { DOT_COLS, DOT_ROWS, layoutDots } from '../src/client/dots.ts';

describe('layoutDots', () => {
  it('lays digits on a 5x7 grid with one blank column between glyphs', () => {
    const one = layoutDots('8');
    assert.equal(one.cols, DOT_COLS);
    assert.equal(one.rows, DOT_ROWS);
    assert.equal(one.dots.length, DOT_COLS * DOT_ROWS);
    // "04:05" is four digits, a one-column colon and four gaps.
    assert.equal(layoutDots('04:05').cols, 4 * DOT_COLS + 1 + 4);
  });

  it('fills the spacing between glyphs with dots that never light', () => {
    const { dots } = layoutDots('1:2');
    // Glyph columns 0-4, gap 5, colon 6, gap 7, glyph 8-12.
    const gaps = dots.filter((d) => d.col === 5 || d.col === 7);
    assert.equal(gaps.length, 2 * DOT_ROWS);
    assert.ok(gaps.every((d) => !d.on));
    assert.equal(dots.length, 13 * DOT_ROWS);
  });

  it('lights the expected dots for a digit', () => {
    const lit = layoutDots('1').dots.filter((d) => d.on);
    assert.equal(lit.length, 10);
    assert.ok(lit.every((d) => d.col >= 0 && d.col < DOT_COLS && d.row >= 0 && d.row < DOT_ROWS));
  });

  it('keeps the shape of a time stable while digits change', () => {
    const shape = (text: string): string =>
      layoutDots(text)
        .dots.map((d) => `${String(d.col)},${String(d.row)}`)
        .join('|');
    assert.equal(shape('12:34'), shape('98:76'));
    assert.notEqual(shape('12:34'), shape('1:12:34'));
  });

  it('skips characters it has no glyph for', () => {
    assert.equal(layoutDots('?').dots.length, 0);
  });
});

describe('clamp01', () => {
  it('limits progress to 0..1 and treats non-numbers as empty', () => {
    assert.equal(clamp01(-1), 0);
    assert.equal(clamp01(0.4), 0.4);
    assert.equal(clamp01(7), 1);
    assert.equal(clamp01(Number.NaN), 0);
  });
});
