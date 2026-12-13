import { describe, expect, it } from 'vitest';
import { pickUi, restoreSnapGrid, sanitizeUi } from '../src/store/persistUi';
import { snapOptsFor } from '../src/engine/design/snap';

const load = (saved: unknown) => restoreSnapGrid(sanitizeUi(JSON.parse(JSON.stringify(saved))));

describe('Snap to grid survives a reload', () => {
  it('written by pickUi, read back: the grid snap is on again in Design with the saved spacing', () => {
    const saved = pickUi({ snapGrid: { design: true }, gridSize: 20, showGrid: true } as never);
    expect(saved.snapGrid).toEqual({ design: true });
    const ui = load(saved);
    const opts = snapOptsFor({ paintMode: 'design', layers: [] } as never, ui.snapByMode);
    expect([opts.on, opts.grid]).toEqual([true, 20]);
  });
  it('switched off or never set: no grid snap', () => {
    for (const saved of [{ snapGrid: { design: false }, gridSize: 20 }, {}]) {
      expect(snapOptsFor({ paintMode: 'design', layers: [] } as never, load(saved).snapByMode).grid).toBeUndefined();
    }
  });
  it('a damaged value is dropped, not trusted', () => {
    const ui = load({ snapGrid: 'yes', gridSize: 'big' });
    expect([ui.snapGrid, ui.gridSize, ui.snapByMode]).toEqual([undefined, undefined, undefined]);
    expect(load({ snapGrid: { design: true }, gridSize: 99999 }).snapByMode?.design?.grid).toBe(2000);
  });
  it('each mode is saved and restored on its own', () => {
    const ui = load(pickUi({ snapGrid: { drawing: true, design: false }, gridSize: 10 } as never));
    expect(snapOptsFor({ paintMode: 'drawing', layers: [] } as never, ui.snapByMode)).toMatchObject({ on: true, grid: 10 });
    expect(snapOptsFor({ paintMode: 'design', layers: [] } as never, ui.snapByMode).grid).toBeUndefined();
    const both = load({ snapGrid: { drawing: true, design: true }, gridSize: 8 });
    expect([both.snapByMode?.drawing?.grid, both.snapByMode?.design?.grid]).toEqual([8, 8]);
  });
  it('the old boolean form means Design only; junk inside the record is dropped', () => {
    const old = load({ snapGrid: true, gridSize: 12 });
    expect(old.snapGrid).toEqual({ design: true });
    expect([old.snapByMode?.design?.grid, old.snapByMode?.drawing]).toEqual([12, undefined]);
    expect(load({ snapGrid: { drawing: 'x', design: true, other: true } }).snapGrid).toEqual({ design: true });
  });
});
