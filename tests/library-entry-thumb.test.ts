import { describe, expect, it } from 'vitest';
import { swatchGrid, thumbChoice } from '../src/engine/libraryThumb';
import { thumbSize } from '../src/engine/design/docThumb';

const tok = (...v: string[]) => Object.fromEntries(v.map((c, i) => [`c${i + 1}`, { type: 'color' as const, value: c }]));

describe('Library tile image per kind', () => {
  it('a palette shows its colours', () => {
    expect(thumbChoice({ palette: true, tokens: tok('#ff8800', '#003366') })).toEqual({ kind: 'swatches', colors: ['#ff8800', '#003366'] });
  });
  it('a document template shows its own page, a guide template its guides', () => {
    expect(thumbChoice({ template: true })).toEqual({ kind: 'page' });
    expect(thumbChoice({ template: 'guides' })).toEqual({ kind: 'guides' });
  });
  it('anything else keeps its cover', () => {
    expect(thumbChoice({})).toEqual({ kind: 'cover' });
    expect(thumbChoice({ palette: true })).toEqual({ kind: 'cover' });
  });
  it('swatches fill the thumbnail: bands, then rows, then a square grid', () => {
    expect(swatchGrid(5)).toEqual({ cols: 5, rows: 1 });
    expect(swatchGrid(8)).toEqual({ cols: 4, rows: 2 });
    expect(swatchGrid(16)).toEqual({ cols: 4, rows: 4 });
  });
  it('a design thumbnail is small and keeps the page ratio', () => {
    expect(thumbSize({ width: 1920, height: 1080 })).toEqual({ w: 192, h: 108 });
    expect(thumbSize({ width: 1000, height: 2000 })).toEqual({ w: 96, h: 192 });
  });
});
