import { describe, expect, it } from 'vitest';
import { nextMenuIndex } from '../src/lib/menuNav';

/* Keyboard moves in the canvas menus (ContextMenuShell, MenuSub): the pure next/previous index. */
describe('menu keyboard index', () => {
  const d = [false, true, false, false];
  it('down skips disabled items and wraps', () => {
    expect(nextMenuIndex(d, 0, 1)).toBe(2);
    expect(nextMenuIndex(d, 3, 1)).toBe(0);
  });
  it('up skips disabled items and wraps', () => {
    expect(nextMenuIndex(d, 2, -1)).toBe(0);
    expect(nextMenuIndex(d, 0, -1)).toBe(3);
  });
  it('nothing focused: first going down, last going up', () => {
    expect(nextMenuIndex(d, -1, 1)).toBe(0);
    expect(nextMenuIndex(d, -1, -1)).toBe(3);
    expect(nextMenuIndex([true, false], -1, 1)).toBe(1);
  });
  it('no enabled item: -1', () => {
    expect(nextMenuIndex([], 0, 1)).toBe(-1);
    expect(nextMenuIndex([true, true], -1, 1)).toBe(-1);
  });
});
