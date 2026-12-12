import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { addDoc, getDoc, undoDoc } from '../src/engine/design/actions';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { faces } from '../src/engine/design/pathBoolean';
import { booleanShapes, outlineOf } from '../src/engine/design/shapeBoolean';
import { applyBuilder, builderModel, faceAt } from '../src/engine/design/shapeBuilder';
import { builderSet } from '../src/engine/design/shapeBuilderSet';
import { useStore } from '../src/store/store';
import type { VectorLayer, VectorShape } from '../src/engine/types';

const base = { stroke: null, strokeWidth: 0, radius: 0 };
const rect = (id: string, x: number, y: number, w: number, h: number, fill: string) => ({ ...base, id, type: 'rect', x, y, w, h, fill }) as VectorShape;

function twoLayers(a: VectorShape[], b: VectorShape[]) {
  const sid = useStore.getState().activeSessionId;
  const l1 = { ...newVectorLayer('Low'), shapes: a } as VectorLayer, l2 = { ...newVectorLayer('High'), shapes: b } as VectorLayer;
  const doc = { ...createDoc('t', 400, 400), layers: [l1, l2], activeLayerId: l1.id };
  addDoc(sid, doc);
  const shapes = (i: number) => (getDoc(sid, doc.id)!.layers[i] as VectorLayer).shapes as VectorShape[];
  return { sid, doc, l1, l2, shapes };
}

describe('Shape Builder set and slivers', () => {
  it('nothing picked: the set is the active layer; picks across layers keep layer order', () => {
    const { doc, l1, l2 } = twoLayers([rect('a', 0, 0, 50, 50, '#f00'), rect('b', 20, 20, 50, 50, '#0f0')], [rect('c', 10, 10, 50, 50, '#00f')]);
    expect(builderSet(doc, [])!.ids).toEqual(['a', 'b']);
    const both = builderSet(doc, [{ layerId: l2.id, ids: ['c'] }, { layerId: l1.id, ids: ['a'] }])!;
    expect(both.ids).toEqual(['a', 'c']);
    expect(both.layerId).toBe(l2.id);
  });
  it('a merge across layers lands in the top-most layer in one undo step and takes the shapes out of the others', () => {
    const { sid, doc, shapes } = twoLayers([rect('a', 0, 0, 100, 100, '#f00')], [rect('c', 50, 0, 100, 100, '#00f')]);
    const set = builderSet(getDoc(sid, doc.id)!, [{ layerId: doc.layers[0].id, ids: ['a'] }, { layerId: doc.layers[1].id, ids: ['c'] }])!;
    const m = builderModel(set.shapes);
    expect(m.faces).toHaveLength(3);
    expect(applyBuilder(sid, doc.id, set.ids, [faceAt(m, [25, 50]), faceAt(m, [75, 50]), faceAt(m, [125, 50])], 'merge', faceAt(m, [75, 50]), 'bottom')).toBe(true);
    expect(shapes(0)).toHaveLength(0);
    expect(shapes(1)).toHaveLength(1);
    expect(shapes(1)[0].fill).toBe('#f00');
    undoDoc(sid, doc.id);
    expect(shapes(0).map((s) => s.id)).toEqual(['a']);
    expect(shapes(1).map((s) => s.id)).toEqual(['c']);
  });
  it('an open path cuts the faces it crosses', () => {
    const line = { ...base, id: 'ln', type: 'path', d: 'M50 -10 L50 110', x: 50, y: -10, w: 0, h: 120, stroke: '#000', strokeWidth: 1 } as unknown as VectorShape;
    const m = builderModel([rect('a', 0, 0, 100, 100, '#f00'), rect('b', 0, 0, 100, 100, '#0f0'), line]);
    expect(m.cutters).toHaveLength(1);
    expect(m.faces).toHaveLength(2);
  });
  it('two nearly coincident rectangles leave no sliver after Divide or a builder merge', () => {
    const a = rect('a', 0, 0, 200, 100, '#f00'), b = rect('b', 0.2, 0.1, 200, 100, '#00f');
    const out = booleanShapes('divide', [a, b]);
    expect(typeof out).not.toBe('string');
    expect((out as { shapes: VectorShape[] }).shapes).toHaveLength(1);
    const f = faces([a, b].map((s) => ({ segs: outlineOf(s) })))!;
    expect(f).toHaveLength(1);
    const { sid, doc, shapes } = twoLayers([a, b], []);
    const m = builderModel([a, b]);
    // Merging the only big face leaves both originals with slivers only: they disappear.
    applyBuilder(sid, doc.id, ['a', 'b'], [faceAt(m, [100, 50])], 'merge');
    expect(shapes(0)).toHaveLength(1);
  });
});
