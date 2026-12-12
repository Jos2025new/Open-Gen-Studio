import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { resetStore } from './library-kits-final-fixtures';
import { addDoc, addVectorLayer, getDoc, newBlankDoc, patchLayer, undoDoc } from '../src/engine/design/actions';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { applyPaletteToDocument, extractFromDocument, extractPalette, quantize } from '../src/engine/design/palettes';
import { applyBuilder, builderModel, faceAt } from '../src/engine/design/shapeBuilder';
import { builderSet } from '../src/engine/design/shapeBuilderSet';
import { useStore } from '../src/store/store';
import type { ShapeSpec } from '../src/engine/shapeSpec';
import type { VectorLayer, VectorShape } from '../src/engine/types';

const base = { stroke: null, strokeWidth: 0, radius: 0 };
const rect = (id: string, x: number, y: number, w: number, h: number, fill: string, extra: Partial<VectorShape> = {}) =>
  ({ ...base, id, type: 'rect', x, y, w, h, fill, ...extra }) as VectorShape;
const spec = (fill: string | null, stroke: string | null): ShapeSpec => ({ type: 'rect', x: 0, y: 0, w: 10, h: 10, fill, stroke, strokeWidth: 1, radius: 0 });

describe('adversarial: shape builder', () => {
  it('with no shapes at all the builder has no set and no faces', () => {
    const sid = useStore.getState().activeSessionId;
    const doc = { ...createDoc('Empty', 200, 200), layers: [{ ...newVectorLayer('S'), shapes: [] } as VectorLayer] };
    doc.activeLayerId = doc.layers[0].id;
    addDoc(sid, doc);
    expect(builderSet(getDoc(sid, doc.id)!, [])).toBeNull();
    expect(builderModel([]).faces ?? []).toHaveLength(0);
    expect(applyBuilder(sid, doc.id, [], [], 'merge')).toBe(false);
  });

  it('a single shape with nothing to merge with survives a merge attempt', () => {
    const sid = useStore.getState().activeSessionId;
    const doc = { ...createDoc('One', 200, 200), layers: [{ ...newVectorLayer('S'), shapes: [rect('only', 0, 0, 100, 100, '#f00')] } as VectorLayer] };
    doc.activeLayerId = doc.layers[0].id;
    addDoc(sid, doc);
    // One shape has no overlaps, so the builder has no faces to act on: any merge attempt must leave it intact.
    const m = builderModel([rect('only', 0, 0, 100, 100, '#f00')]);
    applyBuilder(sid, doc.id, ['only'], [faceAt(m, [50, 50])], 'merge');
    const shapes = (getDoc(sid, doc.id)!.layers[0] as VectorLayer).shapes;
    expect(shapes.map((s) => [s.id, s.fill])).toEqual([['only', '#f00']]);
  });

  it('a hidden active layer contributes no shapes when nothing is picked', () => {
    const sid = useStore.getState().activeSessionId;
    const hidden = { ...newVectorLayer('Hidden'), visible: false, shapes: [rect('h', 0, 0, 50, 50, '#f00')] } as VectorLayer;
    const doc = { ...createDoc('Hid', 200, 200), layers: [hidden], activeLayerId: hidden.id };
    addDoc(sid, doc);
    expect(builderSet(getDoc(sid, doc.id)!, [])).toBeNull();
  });

  it('a pick that points into a hidden layer is ignored, the visible pick still works', () => {
    const sid = useStore.getState().activeSessionId;
    const hidden = { ...newVectorLayer('Hidden'), visible: false, shapes: [rect('h', 0, 0, 50, 50, '#f00')] } as VectorLayer;
    const shown = { ...newVectorLayer('Shown'), shapes: [rect('v', 0, 0, 50, 50, '#0f0')] } as VectorLayer;
    const doc = { ...createDoc('Mix', 200, 200), layers: [hidden, shown], activeLayerId: shown.id };
    addDoc(sid, doc);
    const set = builderSet(getDoc(sid, doc.id)!, [{ layerId: hidden.id, ids: ['h'] }, { layerId: shown.id, ids: ['v'] }])!;
    expect(set.ids).toEqual(['v']);
    expect(builderSet(getDoc(sid, doc.id)!, [{ layerId: hidden.id, ids: ['h'] }])).toBeNull();
  });

  it('an open path alone makes no faces and the builder refuses to merge it', () => {
    const sid = useStore.getState().activeSessionId;
    const line = { ...base, id: 'ln', type: 'path', d: 'M0 0 L100 100', x: 0, y: 0, w: 100, h: 100, fill: 'none', stroke: '#000', strokeWidth: 2 } as unknown as VectorShape;
    const doc = { ...createDoc('Open', 200, 200), layers: [{ ...newVectorLayer('S'), shapes: [line] } as VectorLayer] };
    doc.activeLayerId = doc.layers[0].id;
    addDoc(sid, doc);
    expect(builderModel([line]).faces ?? []).toHaveLength(0);
    expect(applyBuilder(sid, doc.id, ['ln'], [0], 'merge')).toBe(false);
    expect((getDoc(sid, doc.id)!.layers[0] as VectorLayer).shapes.map((s) => s.id)).toEqual(['ln']);
  });
});

describe('adversarial: palettes', () => {
  let sid: string;
  beforeEach(() => { sid = resetStore().id; });

  it('extracting a palette from an empty document gives no colors', () => {
    const doc = newBlankDoc(sid, { label: 'Empty', width: 50, height: 50 });
    expect(extractFromDocument(sid, doc.id, 8)).toEqual([]);
  });

  it('an empty palette changes nothing and reports zero', () => {
    const doc = newBlankDoc(sid, { label: 'P', width: 50, height: 50 });
    addVectorLayer(sid, doc.id, [spec('#fe1010', '#101010')]);
    expect(applyPaletteToDocument(sid, doc.id, [])).toBe(0);
    const v = getDoc(sid, doc.id)!.layers.find((l) => l.type === 'vector') as VectorLayer;
    expect([v.shapes[0].fill, v.shapes[0].stroke]).toEqual(['#fe1010', '#101010']);
  });

  it('a one-color palette paints every fill and stroke that color', () => {
    const doc = newBlankDoc(sid, { label: 'One', width: 50, height: 50 });
    addVectorLayer(sid, doc.id, [spec('#fe1010', null), spec('#1020f0', '#101010')]);
    expect(applyPaletteToDocument(sid, doc.id, ['#123456'])).toBeGreaterThan(0);
    const v = getDoc(sid, doc.id)!.layers.find((l) => l.type === 'vector') as VectorLayer;
    expect(v.shapes.map((s) => s.fill)).toEqual(['#123456', '#123456']);
    expect(v.shapes[1].stroke).toBe('#123456');
  });

  it('a locked layer keeps its colors while an unlocked one takes the palette', () => {
    const doc = newBlankDoc(sid, { label: 'Lock', width: 50, height: 50 });
    addVectorLayer(sid, doc.id, [spec('#fe1010', null)]);
    addVectorLayer(sid, doc.id, [spec('#1020f0', null)]);
    const [first, second] = getDoc(sid, doc.id)!.layers.filter((l): l is VectorLayer => l.type === 'vector');
    patchLayer(sid, doc.id, first.id, { locked: true });
    applyPaletteToDocument(sid, doc.id, ['#ff0000']);
    const after = getDoc(sid, doc.id)!.layers.filter((l): l is VectorLayer => l.type === 'vector');
    expect(after.find((l) => l.id === first.id)!.shapes[0].fill).toBe('#fe1010');
    expect(after.find((l) => l.id === second.id)!.shapes[0].fill).toBe('#ff0000');
  });

  it('applying a palette that is already applied changes nothing and adds no undo step', () => {
    const doc = newBlankDoc(sid, { label: 'Twice', width: 50, height: 50 });
    addVectorLayer(sid, doc.id, [spec('#fe1010', null)]);
    expect(applyPaletteToDocument(sid, doc.id, ['#ff0000', '#0000ff'])).toBeGreaterThan(0);
    // FINDING: mapLayerColors() (palettes.ts:108) returns a new layer object for every vector layer, so applyPaletteToDocument
    // counts a change (palettes.ts ~line 166 `if (next !== l) changed++`) and pushes an undo step even when no color moves.
    expect(applyPaletteToDocument(sid, doc.id, ['#ff0000', '#0000ff'])).toBe(0);
    undoDoc(sid, doc.id);
    const v = getDoc(sid, doc.id)!.layers.find((l) => l.type === 'vector') as VectorLayer;
    expect(v.shapes[0].fill).toBe('#fe1010');
  });

  it('a single-color image yields exactly that one color and count 1 gives one color', () => {
    const px = new Uint8ClampedArray(4 * 10);
    for (let i = 0; i < 10; i++) px.set([12, 34, 56, 255], i * 4);
    expect(extractPalette(px, 8)).toEqual(['#0c2238']);
    expect(quantize([[255, 0, 0, 10], [0, 0, 255, 1]], 1)).toHaveLength(1);
  });
});
