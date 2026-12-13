import { describe, expect, it } from 'vitest';
import { pickUi, restoreSnapGrid, sanitizeUi } from '../src/store/persistUi';
import { snapOptsFor } from '../src/engine/design/snap';

const load = (saved: unknown) => restoreSnapGrid(sanitizeUi(JSON.parse(JSON.stringify(saved))));

describe('Snap to grid survives a reload', () => {
  it('written by pickUi, read back: the grid snap is on again in Design with the saved spacing', () => {
    const saved = pickUi({ snapGrid: true, gridSize: 20, showGrid: true } as never);
    expect(saved.snapGrid).toBe(true);
    const ui = load(saved);
    const opts = snapOptsFor({ paintMode: 'design', layers: [] } as never, ui.snapByMode);
    expect([opts.on, opts.grid]).toEqual([true, 20]);
  });
  it('switched off or never set: no grid snap', () => {
    for (const saved of [{ snapGrid: false, gridSize: 20 }, {}]) {
      expect(snapOptsFor({ paintMode: 'design', layers: [] } as never, load(saved).snapByMode).grid).toBeUndefined();
    }
  });
  it('a damaged value is dropped, not trusted', () => {
    const ui = load({ snapGrid: 'yes', gridSize: 'big' });
    expect([ui.snapGrid, ui.gridSize, ui.snapByMode]).toEqual([undefined, undefined, undefined]);
    expect(load({ snapGrid: true, gridSize: 99999 }).snapByMode?.design?.grid).toBe(2000);
  });
});
