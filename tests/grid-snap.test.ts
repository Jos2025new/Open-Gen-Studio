import { describe, expect, it } from 'vitest';
import { SnapSession } from '../src/engine/design/snapSession';
import { clampGrid } from '../src/engine/design/snap';
import { drawGrid } from '../src/components/designer/drawGuides';

const doc = { width: 200, height: 100, layers: [], guides: undefined } as never;
const view = { x0: 0, y0: 0, x1: 200, y1: 100 };

describe('grid', () => {
  it('snap session gets grid lines inside the page', () => {
    const t = new SnapSession(doc, 'm', { on: true, page: false, layers: false, guides: false, grid: 50 }, 1, view).targets();
    expect(t.xs).toEqual([0, 50, 100, 150, 200]);
    expect(t.ys).toEqual([0, 50, 100]);
  });
  it('no grid lines when off or too dense on screen', () => {
    expect(new SnapSession(doc, 'm', { on: true, page: false, layers: false, grid: 0 }, 1, view).targets().xs).toEqual([]);
    expect(new SnapSession(doc, 'm', { on: true, page: false, layers: false, grid: 10 }, 0.2, view).targets().xs).toEqual([]);
  });
  it('clampGrid bounds the spacing', () => {
    expect([clampGrid(0), clampGrid(5000), clampGrid(12.4), clampGrid(NaN)]).toEqual([1, 2000, 12, 50]);
  });
  it('drawGrid skips lines under 4 px apart', () => {
    let n = 0;
    const ctx = { save() {}, restore() {}, beginPath() {}, stroke() {}, moveTo() { n++; }, lineTo() {} } as never;
    drawGrid(ctx, { width: 100, height: 100 }, 10, (v) => v, (v) => v, 0.3);
    expect(n).toBe(0);
    drawGrid(ctx, { width: 100, height: 100 }, 10, (v) => v, (v) => v, 1);
    expect(n).toBe(18);
  });
});
