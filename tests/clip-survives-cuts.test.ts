// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { addDoc, getDoc } from '../src/engine/design/actions';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { knifeCut } from '../src/engine/design/knifeCut';
import { setObjectPicks } from '../src/engine/design/objectSelection';
import { applyBoolean, applyBuilder, builderModel, faceAt } from '../src/engine/design/shapeBuilder';
import { builderSetOf, MASKS_LEFT_OUT } from '../src/engine/design/shapeBuilderSet';
import { useStore } from '../src/store/store';
import type { VectorLayer, VectorShape } from '../src/engine/types';

/* The clip survives the knife, the Shape Builder and the booleans: pieces of a clipped shape stay clipped, masks are never cut or consumed, no orphan mask is left. */
const base = { stroke: null, strokeWidth: 0, radius: 0 };
const rect = (id: string, x: number, y: number, w: number, h: number, fill: string, extra: Partial<VectorShape> = {}) => ({ ...base, id, type: 'rect', x, y, w, h, fill, ...extra }) as VectorShape;
const mask = () => rect('m', 0, 0, 300, 300, '#000', { isClip: true });

function setup(shapes: VectorShape[]) {
  const sid = useStore.getState().activeSessionId, layer = { ...newVectorLayer('S'), shapes } as VectorLayer;
  const doc = { ...createDoc('t', 400, 400), layers: [layer], activeLayerId: layer.id };
  addDoc(sid, doc);
  const now = () => (getDoc(sid, doc.id)!.layers[0] as VectorLayer).shapes as VectorShape[];
  return { sid, doc, layer, now, pick: (ids: string[]) => setObjectPicks(doc.id, [{ layerId: layer.id, ids }]) };
}

describe('clipping survives cuts and combines', () => {
  it('knife on a clipped shape: every piece stays clipped by the mask', () => {
    const { sid, doc, now, pick } = setup([mask(), rect('a', 0, 0, 100, 100, '#f00', { clipBy: 'm' })]);
    pick(['a']);
    expect(knifeCut(sid, doc.id, [[50, -10], [50, 110]])).toBe(1);
    const pieces = now().filter((s) => s.id !== 'm');
    expect(pieces).toHaveLength(2);
    expect(pieces.every((s) => s.clipBy === 'm')).toBe(true);
    expect(now().find((s) => s.id === 'm')!.isClip).toBe(true);
  });

  it('a picked mask is not cut: nothing changes and the reason comes back', () => {
    const { sid, doc, now, pick } = setup([mask(), rect('a', 0, 0, 100, 100, '#f00', { clipBy: 'm' })]);
    const before = now();
    pick(['m']);
    const report: { skipped?: string } = {};
    expect(knifeCut(sid, doc.id, [[50, -10], [50, 310]], report)).toBe(0);
    expect(report.skipped).toBe(MASKS_LEFT_OUT);
    expect(now()).toBe(before);
  });

  it('boolean with a clipped shape: the result keeps the clip; a picked mask is left out with the reason', () => {
    const { sid, doc, now, pick } = setup([mask(), rect('a', 0, 0, 100, 100, '#f00', { clipBy: 'm' }), rect('b', 50, 50, 100, 100, '#0f0')]);
    pick(['m', 'a', 'b']);
    expect(applyBoolean(sid, doc.id, 'union')).toBeNull();
    const out = now();
    expect(out).toHaveLength(2);
    expect(out.find((s) => s.id === 'm')).toMatchObject({ isClip: true, x: 0, w: 300 });
    expect(out.find((s) => s.id !== 'm')!.clipBy).toBe('m');
    // Only the mask and one shape picked: refused with the reason.
    const { sid: s2, doc: d2, now: n2, pick: p2 } = setup([mask(), rect('a', 0, 0, 100, 100, '#f00', { clipBy: 'm' })]);
    const before = n2();
    p2(['m', 'a']);
    expect(applyBoolean(s2, d2.id, 'union')).toBe(MASKS_LEFT_OUT);
    expect(n2()).toBe(before);
  });

  it('a mask whose clipped shapes disappear becomes a plain shape (no orphan)', () => {
    const { sid, doc, now, pick } = setup([mask(), rect('b', 50, 50, 100, 100, '#0f0'), rect('a', 0, 0, 100, 100, '#f00', { clipBy: 'm' })]);
    pick(['b', 'a']);
    expect(applyBoolean(sid, doc.id, 'union')).toBeNull(); // the result takes b's look (bottom): a is consumed
    const out = now();
    expect(out.some((s) => s.clipBy)).toBe(false);
    expect(out.find((s) => s.id === 'm')!.isClip).toBeUndefined();
  });

  it('Shape Builder with a clipped shape: the merged piece and the remains stay clipped; the mask is never a target', () => {
    const { sid, doc, now } = setup([mask(), rect('b', 0, 0, 100, 100, '#0f0'), rect('a', 50, 50, 100, 100, '#f00', { clipBy: 'm' })]);
    const set = builderSetOf(getDoc(sid, doc.id)!, ['m', 'a', 'b'])!;
    expect(set.ids).toEqual(['b', 'a']);
    const model = builderModel(set.shapes), f = faceAt(model, [75, 75]);
    expect(f).toBeGreaterThanOrEqual(0);
    expect(applyBuilder(sid, doc.id, set.ids, [f], 'merge', f, 'top')).toBe(true);
    const out = now();
    expect(out.find((s) => s.id === 'm')).toMatchObject({ isClip: true, w: 300 });
    const fromA = out.filter((s) => s.id !== 'm' && s.id !== 'b');
    expect(fromA).toHaveLength(2); // a's remains and the merged overlap (top = a)
    expect(fromA.every((s) => s.clipBy === 'm')).toBe(true);
  });
});
