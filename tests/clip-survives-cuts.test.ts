// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { addDoc, getDoc, undoDoc } from '../src/engine/design/actions';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { knifeCut } from '../src/engine/design/knifeCut';
import { setObjectPicks } from '../src/engine/design/objectSelection';
import { applyBoolean, applyBuilder, builderModel, faceAt } from '../src/engine/design/shapeBuilder';
import { builderSetOf, MASK_FREED, MASKS_LEFT_OUT, MIXED_CLIPS } from '../src/engine/design/shapeBuilderSet';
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

  it('boolean: shapes of one mask combine and stay clipped; a picked mask is left out with the reason', () => {
    const { sid, doc, now, pick } = setup([mask(), rect('a', 0, 0, 100, 100, '#f00', { clipBy: 'm' }), rect('b', 50, 50, 100, 100, '#0f0', { clipBy: 'm' })]);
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

  it('boolean: clipped + unclipped, or two different masks, is refused and nothing changes', () => {
    for (const bClip of [undefined, 'm2']) {
      const { sid, doc, now, pick } = setup([mask(), rect('m2', 0, 0, 300, 300, '#000', { isClip: true }), rect('a', 0, 0, 100, 100, '#f00', { clipBy: 'm' }), rect('b', 50, 50, 100, 100, '#0f0', bClip ? { clipBy: bClip } : {})]);
      const before = now();
      pick(['a', 'b']);
      expect(applyBoolean(sid, doc.id, 'union')).toBe(MIXED_CLIPS);
      expect(now()).toBe(before);
    }
  });

  it('Shape Builder: shapes of one mask merge and stay clipped; the mask is never a target', () => {
    const { sid, doc, now } = setup([mask(), rect('b', 0, 0, 100, 100, '#0f0', { clipBy: 'm' }), rect('a', 50, 50, 100, 100, '#f00', { clipBy: 'm' })]);
    const set = builderSetOf(getDoc(sid, doc.id)!, ['m', 'a', 'b'])!;
    expect(set.ids).toEqual(['b', 'a']);
    const model = builderModel(set.shapes), f = faceAt(model, [75, 75]);
    expect(f).toBeGreaterThanOrEqual(0);
    expect(applyBuilder(sid, doc.id, set.ids, [f], 'merge', f, 'top')).toBe(true);
    const out = now();
    expect(out.find((s) => s.id === 'm')).toMatchObject({ isClip: true, w: 300 });
    expect(out.filter((s) => s.id !== 'm')).toHaveLength(3);
    expect(out.filter((s) => s.id !== 'm').every((s) => s.clipBy === 'm')).toBe(true);
  });

  it('Shape Builder: clipped + unclipped is refused with the reason', () => {
    const { sid, doc, now } = setup([mask(), rect('b', 0, 0, 100, 100, '#0f0'), rect('a', 50, 50, 100, 100, '#f00', { clipBy: 'm' })]);
    const before = now(), set = builderSetOf(getDoc(sid, doc.id)!, ['a', 'b'])!, f = faceAt(builderModel(set.shapes), [75, 75]);
    const report: { why?: string } = {};
    expect(applyBuilder(sid, doc.id, set.ids, [f], 'merge', f, 'top', report)).toBe(false);
    expect(report.why).toBe(MIXED_CLIPS);
    expect(now()).toBe(before);
  });

  it('Shape Builder across layers: a clipped shape and a shape of another layer are refused; no mask is lost', () => {
    const sidL = useStore.getState().activeSessionId;
    const l1 = { ...newVectorLayer('L1'), shapes: [mask(), rect('a', 0, 0, 100, 100, '#f00', { clipBy: 'm' })] } as VectorLayer;
    const l2 = { ...newVectorLayer('L2'), shapes: [rect('b', 50, 50, 100, 100, '#0f0')] } as VectorLayer;
    const d = { ...createDoc('t', 400, 400), layers: [l1, l2], activeLayerId: l1.id };
    addDoc(sidL, d);
    const set = builderSetOf(getDoc(sidL, d.id)!, ['a', 'b'])!, f = faceAt(builderModel(set.shapes), [75, 75]);
    const report: { why?: string } = {};
    expect(applyBuilder(sidL, d.id, set.ids, [f], 'merge', f, 'top', report)).toBe(false);
    expect(report.why).toBe(MIXED_CLIPS);
    expect((getDoc(sidL, d.id)!.layers[0] as VectorLayer).shapes.find((s) => s.id === 'm')!.isClip).toBe(true);
  });

  it('Shape Builder delete that empties a mask: the mask is a normal shape again (undoable) and the count comes back', () => {
    const { sid, doc, now } = setup([mask(), rect('b', 0, 0, 100, 100, '#0f0', { clipBy: 'm' }), rect('a', 50, 50, 100, 100, '#f00', { clipBy: 'm' })]);
    const set = builderSetOf(getDoc(sid, doc.id)!, ['a', 'b'])!, model = builderModel(set.shapes);
    const report: { why?: string; freed?: number } = {};
    expect(applyBuilder(sid, doc.id, set.ids, model.faces!.map((_, i) => i), 'delete', -1, 'top', report)).toBe(true);
    expect(now().map((s) => s.id)).toEqual(['m']);
    expect(now()[0].isClip).toBeUndefined();
    expect(report.freed).toBe(1);
    expect(MASK_FREED).toBe('The clipping mask has no shapes left: it is a normal shape again.');
    undoDoc(sid, doc.id);
    expect(now().find((s) => s.id === 'm')!.isClip).toBe(true);
  });
});

