import { describe, expect, it } from 'vitest';
import { SnapSession } from '../src/engine/design/snapSession';
import { clampGrid } from '../src/engine/design/snap';
import { drawGrid, GRID_SNAP_COLOR } from '../src/components/designer/drawGuides';

const doc = { width: 200, height: 100, layers: [], guides: undefined } as never;
const view = { x0: 0, y0: 0, x1: 200, y1: 100 };

describe('grid', () => {
  it('snap session gets grid lines inside the page', () => {
    const s = new SnapSession(doc, 'm', { on: true, page: false, layers: false, guides: false, grid: 50 }, 1, view);
    expect(s.targets().xs).toEqual([]); // not listed: found arithmetically near a point
    expect(s.targets({ x: 148, y: 30 })).toEqual({ xs: [150], ys: [50] });
    expect(s.targets({ x: 400, y: 30 }).xs).toEqual([]); // off the visible page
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
  it('grid snap works on the whole visible edge at zoom 4 with step 5 (no 200-line cap)', () => {
    const big = { width: 4000, height: 2000, layers: [], guides: undefined } as never;
    // 300 px wide stage at zoom 4, panned to the right edge of the page: x 3925..4000 visible; 1 px grid lines = 4 px apart
    const v = { x0: 3925, y0: 0, x1: 4000, y1: 75 };
    const s = new SnapSession(big, 'm', { on: true, page: false, layers: false, guides: false, grid: 5 }, 4, v);
    // the box's right edge is 0.6 px short of the page's right edge (4000) and closer than its other anchors
    const r = s.step({ x: 3902.5, y: 10, w: 96.9, h: 20 }, { x: 3999, y: 20 }, { x: 100, y: 100 }, 1000);
    expect(r.gx).toBe(4000);
    expect(r.dx).toBeCloseTo(0.6);
    expect(r.grid?.x).toBe(true);
    expect(r.viewGuides?.x).toBe(4000);
  });
  it('the right end of a wide view snaps too (the old 200-line cap left lines 201+ without a magnet)', () => {
    const big = { width: 4000, height: 2000, layers: [], guides: undefined } as never;
    const s = new SnapSession(big, 'm', { on: true, page: false, layers: false, guides: false, grid: 5 }, 1, { x0: 0, y0: 0, x1: 1200, y1: 700 });
    const r = s.step({ x: 1100.2, y: 10, w: 98.8, h: 20 }, { x: 1199, y: 20 }, { x: 100, y: 100 }, 1000);
    expect(r.gx).toBe(1200);
  });
  it('a grid line is told apart from a page line', () => {
    const mk = () => new SnapSession(doc, 'm', { on: true, page: true, layers: false, guides: false, grid: 50 }, 1, view);
    const g = mk().step({ x: 13, y: 10, w: 35, h: 20 }, { x: 24, y: 20 }, { x: 100, y: 100 }, 1000);
    expect([g.gx, g.grid]).toEqual([50, { x: true }]);
    const p = mk().step({ x: 61, y: 10, w: 37, h: 20 }, { x: 24, y: 20 }, { x: 100, y: 100 }, 1000);
    expect([p.gx, p.grid]).toEqual([100, undefined]); // the page centre wins the tie
    expect(GRID_SNAP_COLOR).not.toBe('#ff4fd8');
  });
  it('drawGrid draws only the lines on screen', () => {
    let n = 0;
    const ctx = { save() {}, restore() {}, beginPath() {}, stroke() {}, moveTo() { n++; }, lineTo() {} } as never;
    const page = { width: 20000, height: 20000 }, zoom = 4;
    drawGrid(ctx, page, 1, (v) => v * zoom - 40000, (v) => v * zoom - 40000, zoom);
    const before = n; n = 0;
    drawGrid(ctx, page, 1, (v) => v * zoom - 40000, (v) => v * zoom - 40000, zoom, { w: 1200, h: 800 });
    appendBench(`GRID drawn lines, page 20000x20000 step 1 zoom 4: before(all)=${before} after(visible)=${n}`);
    expect(n).toBeLessThanOrEqual(2 * 400 + 4);
    expect(before).toBeGreaterThan(30000);
  });
});

function appendBench(line: string): void {
  void import('node:fs').then((fs) => (fs as unknown as { appendFileSync(p: string, d: string): void }).appendFileSync(process.env.BENCH_OUT ?? '/dev/null', line + '\n'));
}
describe('doc.grid and the user snap toggle (round 3)', () => {
  const page = { width: 200, height: 200, layers: [], guides: undefined } as never;
  const v = { x0: 0, y0: 0, x1: 200, y1: 200 };
  const xs = (grid: object | undefined, on: number) => new SnapSession({ ...(page as object), ...(grid ? { grid } : {}) } as never, 'm', { on: true, page: false, layers: false, guides: false, grid: on }, 1, v).targets({ x: 33, y: 33 }).xs;
  it('doc.grid supplies the size while the toggle is on', () => {
    expect(xs({ size: 40, visible: true }, 10)).toEqual([40]);
  });
  it('visible:false hides the drawing but keeps the snap the user turned on', () => {
    expect(xs({ size: 40, visible: false }, 10)).toEqual([40]);
  });
  it('doc.grid never turns snap on when the user has it off', () => {
    expect(xs({ size: 40, visible: true }, 0)).toEqual([]);
  });
});
