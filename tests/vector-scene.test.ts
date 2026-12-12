// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { planFrame, stepSig, type FrameMemo } from '../src/engine/design/retainedPage';
import { shapePaintMargin, shapesIn, vectorShapesChange } from '../src/engine/design/vectorScene';
import { redrawWhenReleased } from '../src/components/designer/pointerGesture';
import type { VectorLayer, VectorShape } from '../src/engine/types';

/* Large vector scenes (087): per-shape change area, per-shape reach, culling, sub-pixel phase and deferred previews. */

const shape = (id: string, x: number, y: number, extra: Partial<VectorShape> = {}): VectorShape =>
  ({ id, type: 'rect', x, y, w: 10, h: 10, fill: '#fff', stroke: '#000', strokeWidth: 1, radius: 0, ...extra }) as VectorShape;
const layer = (shapes: VectorShape[], extra: Partial<VectorLayer> = {}): VectorLayer =>
  ({ id: 'L', type: 'vector', name: 'L', visible: true, locked: false, opacity: 1, blend: 'normal', shapes, ...extra }) as VectorLayer;

describe('vectorShapesChange', () => {
  const a = shape('a', 0, 0), b = shape('b', 100, 100), c = shape('c', 200, 0);
  const L = layer([a, b, c]);
  it('one moved shape dirties its old and new paint boxes only', () => {
    const moved = { ...b, x: 120 };
    const box = vectorShapesChange(L, { ...L, shapes: [a, moved, c] })!;
    expect(box.x).toBeLessThanOrEqual(100 - shapePaintMargin(b));
    expect(box.x + box.w).toBeGreaterThanOrEqual(130 + shapePaintMargin(moved));
    expect(box.x).toBeGreaterThan(20); // shape a is not in it
  });
  it('the same shapes in a new layer object: nothing changed', () => {
    expect(vectorShapesChange(L, { ...L, shapes: [a, b, c] })).toBeNull();
  });
  it('removed and added shapes dirty only their own boxes; kept order is required', () => {
    const d = shape('d', 300, 300);
    const box = vectorShapesChange(L, { ...L, shapes: [a, c, d] })!;
    expect(box.x).toBeGreaterThan(20);
    expect(vectorShapesChange(L, { ...L, shapes: [c, a] })).toBeUndefined(); // a and c swapped: not a local change
  });
  it('any other layer field (look, mask, depth order, a future field) falls back to the whole box', () => {
    for (const extra of [{ opacity: 0.5 }, { blend: 'multiply' }, { depthOrder: 'list' }, { someFutureField: 1 }] as Partial<VectorLayer>[])
      expect(vectorShapesChange(L, { ...L, ...extra })).toBeUndefined();
    expect(vectorShapesChange(L, { ...L, id: 'other' })).toBeUndefined();
  });
});

describe('shapePaintMargin covers the paint of one shape', () => {
  it('miter joins, outside strokes, scaled strokes, turned shapes, markers and blur reach further', () => {
    const base = shape('s', 0, 0, { strokeWidth: 20 });
    expect(shapePaintMargin({ ...base, join: 'miter', miter: 10 })).toBeGreaterThanOrEqual(10 * 20 / 2);
    expect(shapePaintMargin({ ...base, join: 'miter', miter: 10, strokeAlign: 'outside' } as VectorShape)).toBeGreaterThanOrEqual(10 * 20);
    const path = { ...base, type: 'path', d: 'M0 0L10 10', box0: { x: 0, y: 0, w: 10, h: 10 }, w: 50, h: 50, scaleStroke: true } as VectorShape;
    expect(shapePaintMargin(path)).toBeGreaterThanOrEqual(5 * 20 / 2);
    expect(shapePaintMargin({ ...base, rot: [3, 0, 0, 1] } as VectorShape)).toBeGreaterThan(shapePaintMargin(base) * 2);
    expect(shapePaintMargin({ ...base, markerEnd: 'triangle' } as VectorShape)).toBeGreaterThanOrEqual(4 * 20);
    expect(shapePaintMargin({ ...base, blur: 10 })).toBeGreaterThanOrEqual(shapePaintMargin(base) + 2.4 * 10);
  });
  it('culling keeps a shape whose stroke alone reaches into the area, in order', () => {
    const near = shape('n', -40, 0, { strokeWidth: 20, join: 'miter', miter: 10 });
    const far = shape('f', -400, 0);
    expect(shapesIn([far, near], { x: 0, y: 0, w: 100, h: 100 })).toEqual([near]);
    expect(shapesIn([far, near], null)).toEqual([far, near]);
  });
});

describe('planner: per-shape area and sub-pixel phase', () => {
  const memo = (l: VectorLayer, phase = '0,0'): FrameMemo => ({
    W: 1000, H: 1000, scale: 1, background: null, fontEpoch: 0, base: null, phase,
    diff: vectorShapesChange,
    steps: [stepSig({ t: 'draw', layer: l }, 1, () => ({ x0: 0, y0: 0, x1: 1000, y1: 1000 }), () => [])],
  });
  const many = Array.from({ length: 50 }, (_, i) => shape(`s${i}`, (i % 10) * 90, Math.floor(i / 10) * 90));
  const L = layer(many);
  const moved = { ...L, shapes: many.map((s, i) => (i === 7 ? { ...s, x: s.x + 5 } : s)) };
  it('moving one shape among many is a small region, not the layer box', () => {
    const plan = planFrame(memo(L), memo(moved));
    expect(plan.kind).toBe('region');
    if (plan.kind === 'region') expect((plan.rect.x1 - plan.rect.x0) * (plan.rect.y1 - plan.rect.y0)).toBeLessThan(100 * 100);
  });
  it('a sub-pixel phase grows the region by one pixel; a new phase is a full frame', () => {
    const at0 = planFrame(memo(L), memo(moved)), at5 = planFrame(memo(L, '0.5,0.5'), memo(moved, '0.5,0.5'));
    expect(at0.kind === 'region' && at5.kind === 'region').toBe(true);
    if (at0.kind === 'region' && at5.kind === 'region') { expect(at5.rect.x0).toBe(at0.rect.x0 - 1); expect(at5.rect.x1).toBe(at0.rect.x1 + 1); }
    expect(planFrame(memo(L, '0,0'), memo(L, '0.5,0'))).toEqual({ kind: 'full', why: 'page' });
  });
});

describe('previews wait for the pointer release', () => {
  it('runs at once with no pointer held, once at release otherwise, and recovers a lost pointerup', () => {
    const key = {}, runs: number[] = [];
    redrawWhenReleased(key, () => runs.push(1));
    expect(runs).toEqual([1]);
    window.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerId: 7 }));
    redrawWhenReleased(key, () => runs.push(2));
    redrawWhenReleased(key, () => runs.push(3));
    expect(runs).toEqual([1]);
    window.dispatchEvent(Object.assign(new Event('pointerup'), { pointerId: 7 }));
    expect(runs).toEqual([1, 3]);
    window.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerId: 9 }));
    redrawWhenReleased(key, () => runs.push(4));
    window.dispatchEvent(Object.assign(new Event('pointermove'), { pointerId: 9, buttons: 0 }));
    expect(runs).toEqual([1, 3, 4]);
  });
});
