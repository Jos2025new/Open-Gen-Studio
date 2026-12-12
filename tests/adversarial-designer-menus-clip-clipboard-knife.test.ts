// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { addDoc, getDoc, sessionDocs, undoDoc } from '../src/engine/design/actions';
import { clipDrawer, clipOf, clipLookup } from '../src/engine/design/clipGeometry';
import { applyClipMask } from '../src/engine/design/clipMask';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { clearCopiedStyle, clearObjectClipboard, copyObjects, copyStyle, pasteObjects, pasteStyle } from '../src/engine/design/objectClipboard';
import { cutDocument, documentCutLine, knifeCut, knifeCutDocument } from '../src/engine/design/knifeCut';
import { setObjectPick, setObjectPicks, useObjectSelection } from '../src/engine/design/objectSelection';
import { useStore } from '../src/store/store';
import type { VectorLayer, VectorShape } from '../src/engine/types';

vi.stubGlobal('Path2D', class { constructor(public d?: string) {} });
afterEach(() => {
  useObjectSelection.setState({ byDoc: {} });
  clearObjectClipboard();
  clearCopiedStyle();
});

const base = { stroke: null, strokeWidth: 0, radius: 0 };
const rect = (id: string, x: number, y: number, w: number, h: number, fill: string, extra: Partial<VectorShape> = {}) =>
  ({ ...base, id, type: 'rect', x, y, w, h, fill, ...extra }) as VectorShape;

function setupLayers(layers: VectorLayer[], w = 400, h = 400, activeIdx = 0) {
  const sid = useStore.getState().activeSessionId;
  const doc = { ...createDoc('Adv', w, h), layers, activeLayerId: layers[activeIdx].id };
  addDoc(sid, doc);
  return { sid, doc, now: (i = 0) => (getDoc(sid, doc.id)!.layers[i] as VectorLayer).shapes as VectorShape[] };
}

describe('adversarial: clipping masks', () => {
  it('clipping a shape that is already clipped must not silently drop its first clip', () => {
    const layer = { ...newVectorLayer('S'), shapes: [rect('m1', 0, 0, 300, 300, '#00f'), rect('a', 10, 10, 50, 50, '#f00'), rect('m2', 0, 0, 100, 100, '#0f0')] } as VectorLayer;
    const { sid, doc, now } = setupLayers([layer]);
    setObjectPick(doc.id, { layerId: layer.id, ids: ['a'] });
    expect(applyClipMask(sid, doc.id, 'below')).toBeNull();          // a is clipped by m1
    expect(now().find((s) => s.id === 'a')!.clipBy).toBe('m1');
    // Now try to clip a again with m2 (top clips the rest).
    setObjectPick(doc.id, { layerId: layer.id, ids: ['a', 'm2'] });
    const why = applyClipMask(sid, doc.id, 'top');
    // FINDING: clipShapes() (clipGeometry.ts) only refuses when the CLIP shape is already clipped; a target that already
    // has clipBy is re-pointed to m2 and its m1 clip is lost without a message. Expected: a refusal, or m1 kept.
    expect(why === null ? now().find((s) => s.id === 'a')!.clipBy : 'refused').toBe('refused');
  });

  it('deleting the clip shape leaves the clipped shapes unclipped and still painted', () => {
    const layer = { ...newVectorLayer('S'), shapes: [rect('mask', 0, 0, 100, 100, '#00f'), rect('a', 50, 50, 200, 200, '#f00')] } as VectorLayer;
    const { sid, doc, now } = setupLayers([layer]);
    setObjectPick(doc.id, { layerId: layer.id, ids: ['a'] });
    expect(applyClipMask(sid, doc.id, 'below')).toBeNull();
    // Simulate deleting the mask shape from the layer (what a Delete of the clip would leave behind).
    const afterDelete = now().filter((s) => s.id !== 'mask');
    expect(clipOf(clipLookup(afterDelete)!, afterDelete.find((s) => s.id === 'a')!)).toBeUndefined();
    const ctx = { clip: vi.fn(), save: vi.fn(), restore: vi.fn() } as unknown as CanvasRenderingContext2D;
    const painted: string[] = [];
    const draw = clipDrawer(afterDelete, (_c, s) => { painted.push(s.id); });
    afterDelete.forEach((s) => draw(ctx, s));
    expect(painted).toEqual(['a']);
    expect(ctx.clip as unknown as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
  });

  it('a clip across two layers is refused with a message and nothing changes', () => {
    const l1 = { ...newVectorLayer('L1'), shapes: [rect('m', 0, 0, 100, 100, '#00f'), rect('a', 5, 5, 20, 20, '#f00')] } as VectorLayer;
    const l2 = { ...newVectorLayer('L2'), shapes: [rect('b', 5, 5, 20, 20, '#0f0')] } as VectorLayer;
    const { sid, doc, now } = setupLayers([l1, l2]);
    setObjectPicks(doc.id, [{ layerId: l1.id, ids: ['a'] }, { layerId: l2.id, ids: ['b'] }]);
    expect(applyClipMask(sid, doc.id, 'below')).toMatch(/single layer/);
    expect(now(0).some((s) => s.isClip || s.clipBy)).toBe(false);
    expect(now(1).some((s) => s.isClip || s.clipBy)).toBe(false);
  });

  it('release with nothing clipped says so and adds no undo step', () => {
    const layer = { ...newVectorLayer('S'), shapes: [rect('m', 0, 0, 100, 100, '#00f'), rect('a', 5, 5, 20, 20, '#f00'), rect('b', 0, 0, 10, 10, '#0f0')] } as VectorLayer;
    const { sid, doc, now } = setupLayers([layer]);
    setObjectPick(doc.id, { layerId: layer.id, ids: ['a'] });
    expect(applyClipMask(sid, doc.id, 'below')).toBeNull();
    setObjectPick(doc.id, { layerId: layer.id, ids: ['b'] });
    expect(applyClipMask(sid, doc.id, 'release')).toMatch(/Nothing picked is clipped/);
    // The one undo step belongs to the clip; undoing it must remove the clip entirely.
    undoDoc(sid, doc.id);
    expect(now().some((s) => s.isClip || s.clipBy)).toBe(false);
  });

  it('a locked layer refuses clipping and the shapes stay as they were', () => {
    const layer = { ...newVectorLayer('S'), locked: true, shapes: [rect('m', 0, 0, 100, 100, '#00f'), rect('a', 5, 5, 20, 20, '#f00')] } as VectorLayer;
    const { sid, doc, now } = setupLayers([layer]);
    setObjectPick(doc.id, { layerId: layer.id, ids: ['a'] });
    expect(applyClipMask(sid, doc.id, 'below')).toMatch(/locked/);
    expect(now().some((s) => s.isClip || s.clipBy)).toBe(false);
  });
});

describe('adversarial: object clipboard', () => {
  it('pasting with an empty clipboard does nothing and returns null', () => {
    const layer = { ...newVectorLayer('S'), shapes: [rect('a', 0, 0, 10, 10, '#f00')] } as VectorLayer;
    const { sid, doc, now } = setupLayers([layer]);
    expect(pasteObjects(sid, doc.id)).toBeNull();
    expect(now()).toHaveLength(1);
  });

  it('pasting into a locked active layer goes to a new layer and leaves the locked one alone', () => {
    const locked = { ...newVectorLayer('Locked'), locked: true, shapes: [rect('a', 0, 0, 10, 10, '#f00')] } as VectorLayer;
    const { sid, doc, now } = setupLayers([locked]);
    setObjectPick(doc.id, { layerId: locked.id, ids: ['a'] });
    copyObjects(sid, doc.id);
    const ids = pasteObjects(sid, doc.id)!;
    expect(ids).toHaveLength(1);
    const d = getDoc(sid, doc.id)!;
    expect(d.layers).toHaveLength(2);
    expect(now(0).map((s) => s.id)).toEqual(['a']);
    expect(d.layers[1].type === 'vector' && d.layers[1].shapes.map((s) => s.id)).toEqual(ids);
  });

  it('copying again resets the paste offset to the first step', () => {
    const layer = { ...newVectorLayer('S'), shapes: [rect('a', 0, 0, 10, 10, '#f00')] } as VectorLayer;
    const { sid, doc, now } = setupLayers([layer]);
    setObjectPick(doc.id, { layerId: layer.id, ids: ['a'] });
    copyObjects(sid, doc.id);
    pasteObjects(sid, doc.id);
    pasteObjects(sid, doc.id);
    setObjectPick(doc.id, { layerId: layer.id, ids: ['a'] });   // copy the original, not the pasted copies
    copyObjects(sid, doc.id);
    const again = pasteObjects(sid, doc.id)!;
    expect(now().find((s) => s.id === again[0])!.x).toBe(12);
    const ids = now().map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('paste properties with nothing picked changes nothing and keeps the copied look for later', () => {
    const layer = { ...newVectorLayer('S'), shapes: [rect('a', 0, 0, 10, 10, '#f00', { stroke: '#000', strokeWidth: 2 }), rect('b', 20, 20, 10, 10, '#0f0')] } as VectorLayer;
    const { sid, doc, now } = setupLayers([layer]);
    setObjectPick(doc.id, { layerId: layer.id, ids: ['a'] });
    expect(copyStyle(sid, doc.id)).toBe(true);
    setObjectPicks(doc.id, null);
    expect(pasteStyle(sid, doc.id)).toBe(0);
    expect(now().find((s) => s.id === 'b')!.fill).toBe('#0f0');
    setObjectPick(doc.id, { layerId: layer.id, ids: ['b'] });
    expect(pasteStyle(sid, doc.id)).toBe(1);
    expect(now().find((s) => s.id === 'b')!.stroke).toBe('#000');
  });

  it('pasting a gradient look onto a line does not give the line a fill', () => {
    const grad = { type: 'linear', stops: [{ offset: 0, color: '#f00' }, { offset: 1, color: '#00f' }], angle: 0 } as unknown as VectorShape['fillGradient'];
    const layer = {
      ...newVectorLayer('S'),
      shapes: [
        rect('g', 0, 0, 50, 50, '#f00', { fillGradient: grad }),
        { ...base, id: 'ln', type: 'line', x: 0, y: 0, w: 80, h: 0, fill: 'none', stroke: '#000', strokeWidth: 2 } as VectorShape,
      ],
    } as VectorLayer;
    const { sid, doc, now } = setupLayers([layer]);
    setObjectPick(doc.id, { layerId: layer.id, ids: ['g'] });
    expect(copyStyle(sid, doc.id)).toBe(true);
    setObjectPick(doc.id, { layerId: layer.id, ids: ['ln'] });
    pasteStyle(sid, doc.id);
    // FINDING: withStyle() copies fillGradient onto the line; the comment in objectClipboard.ts says lines keep their own
    // fill-less look, but the code does not implement that. A line should not gain a gradient fill.
    expect(now().find((s) => s.id === 'ln')!.fillGradient).toBeUndefined();
  });
});

describe('adversarial: knife', () => {
  const setup = (shapes: VectorShape[], locked = false) => {
    const layer = { ...newVectorLayer('S'), shapes, locked } as VectorLayer;
    return setupLayers([layer], 400, 200);
  };

  it('a line that misses everything cuts nothing and leaves every shape object as it was', () => {
    const { sid, doc, now } = setup([rect('a', 0, 0, 100, 100, '#f00'), rect('b', 200, 0, 50, 50, '#0f0')]);
    const before = now();
    expect(knifeCut(sid, doc.id, [[500, -10], [500, 300]])).toBe(0);
    expect(now()).toBe(before);
  });

  it('a degenerate line (two identical points) cuts nothing and does not throw', () => {
    const { sid, doc, now } = setup([rect('a', 0, 0, 100, 100, '#f00')]);
    expect(() => knifeCut(sid, doc.id, [[50, 50], [50, 50]])).not.toThrow();
    expect(now().map((s) => s.id)).toEqual(['a']);
  });

  it('a line across a locked layer does not cut its shapes', () => {
    const { sid, doc, now } = setup([rect('a', 0, 0, 100, 100, '#f00')], true);
    expect(knifeCut(sid, doc.id, [[50, -10], [50, 110]])).toBe(0);
    expect(now().map((s) => s.id)).toEqual(['a']);
  });

  it('a diagonal line is not a document cut: it is refused with a reason and no page is split', () => {
    const { sid, doc } = setup([rect('a', 0, 0, 100, 100, '#f00')]);
    const before = sessionDocs(sid).length;
    expect(typeof documentCutLine([[0, 0], [100, 100]])).toBe('string');
    expect(knifeCutDocument(sid, doc.id, [[0, 0], [100, 100]])).toBe(false);
    expect(sessionDocs(sid)).toHaveLength(before);
  });

  it('a 1px-wide document cannot be split and the original is untouched', () => {
    const sid = useStore.getState().activeSessionId;
    const doc = createDoc('Thin', 1, 200);
    addDoc(sid, doc);
    expect(cutDocument(sid, doc.id, 'x', 0.5)).toMatch(/cross/);
    expect(cutDocument(sid, doc.id, 'x', 1)).toMatch(/cross/);
    expect(getDoc(sid, doc.id)!.width).toBe(1);
  });
});
