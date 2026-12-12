// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));
vi.stubGlobal('Path2D', class { constructor(public d?: string) {} });
HTMLCanvasElement.prototype.getContext = (() => ({ drawImage: () => undefined })) as never;
import { useStore } from '../src/store/store';
import { addDoc, getDoc } from '../src/engine/design/actions';
import { duplicateDoc } from '../src/engine/design/docPages';
import { createDoc, cloneLayer, newRasterLayer, newVectorLayer, freshShapeIds } from '../src/engine/design/doc';
import { getBuffer, setBuffer } from '../src/engine/design/raster';
import { clipShapes, tidyClips } from '../src/engine/design/clipGeometry';
import { restyle } from '../src/engine/design/shapeBoolean';
import { withoutObjects } from '../src/engine/design/objectOps';
import { applyClipMask } from '../src/engine/design/clipMask';
import { setObjectPick } from '../src/engine/design/objectSelection';
import { isHeldSvg } from '../src/engine/design/objectClipboard';
import type { VectorLayer, VectorShape } from '../src/engine/types';

const rect = (id: string, extra: Partial<VectorShape> = {}) => ({ id, type: 'rect', x: 0, y: 0, w: 10, h: 10, fill: '#f00', stroke: null, strokeWidth: 0, radius: 0, ...extra }) as VectorShape;

describe('designer menus B fixes', () => {
  let sid: string;
  beforeEach(() => { sid = useStore.getState().activeSessionId; });

  it('a duplicated document owns its paint base: deleting buffers of one leaves the other', async () => {
    const doc = createDoc('P', 20, 20);
    const layer = { ...newRasterLayer('R', { x: 0, y: 0, width: 20, height: 20 }, { width: 20, height: 20 }), paintBaseId: 'base1' };
    addDoc(sid, { ...doc, layers: [layer], activeLayerId: layer.id });
    setBuffer(layer.id, document.createElement('canvas')); setBuffer('base1', document.createElement('canvas'));
    const copy = (await duplicateDoc(sid, doc.id))!;
    const cl = copy.layers[0] as typeof layer;
    expect(cl.paintBaseId).toBeTruthy();
    expect(cl.paintBaseId).not.toBe('base1');
    expect(getBuffer(cl.paintBaseId!)).toBeTruthy();
    expect(getDoc(sid, doc.id)).toBeTruthy();
  });

  it('copies remap clipBy to the new shape ids', () => {
    const out = freshShapeIds([rect('m', { isClip: true }), rect('a', { clipBy: 'm' })]);
    expect(out[1].clipBy).toBe(out[0].id);
    const l = cloneLayer({ ...newVectorLayer('V'), shapes: [rect('m', { isClip: true }), rect('a', { clipBy: 'm' })] } as VectorLayer) as VectorLayer;
    expect(l.shapes[1].clipBy).toBe(l.shapes[0].id);
  });

  it('restyle drops the clip link on new pieces but keeps it for the piece that keeps the id', () => {
    const src = rect('a', { clipBy: 'm' }), clip = rect('m', { isClip: true });
    expect(restyle(src, [], 'new').clipBy).toBeUndefined();
    expect(restyle(clip, [], 'new').isClip).toBeUndefined();
    expect(restyle(src, [], 'a').clipBy).toBe('m');
  });

  it('deleting every clipped shape turns the clip back into a plain shape', () => {
    const layer = { ...newVectorLayer('V'), shapes: [rect('m', { isClip: true }), rect('a', { clipBy: 'm' })] } as VectorLayer;
    const next = withoutObjects(layer, ['a']) as VectorLayer;
    expect(next.shapes[0].isClip).toBeUndefined();
    expect(tidyClips(next.shapes)).toBe(next.shapes);
  });

  it('clipping puts the clip and its content in one group; releasing dissolves only it', () => {
    const doc = createDoc('C', 100, 100);
    const layer = { ...newVectorLayer('V'), shapes: [rect('m'), rect('a'), rect('b')] } as VectorLayer;
    addDoc(sid, { ...doc, layers: [layer], activeLayerId: layer.id });
    setObjectPick(doc.id, { layerId: layer.id, ids: ['a', 'b'] });
    expect(applyClipMask(sid, doc.id, 'below')).toBeNull();
    let l = getDoc(sid, doc.id)!.layers[0] as VectorLayer;
    const gid = l.shapes.find((s) => s.id === 'm')?.groupId;
    expect(gid).toBeTruthy();
    expect(l.shapes.every((s) => s.groupId === gid)).toBe(true);
    setObjectPick(doc.id, { layerId: layer.id, ids: ['a'] });
    expect(applyClipMask(sid, doc.id, 'release')).toBeNull();
    l = getDoc(sid, doc.id)!.layers[0] as VectorLayer;
    expect(l.shapes.some((s) => s.groupId)).toBe(false);
    expect(l.objectGroups).toBeUndefined();
  });

  it('clipShapes refuses an already clipped target; empty text is not the held svg', () => {
    const layer = { ...newVectorLayer('V'), shapes: [rect('m'), rect('n'), rect('a', { clipBy: 'm' })] } as VectorLayer;
    expect(typeof clipShapes(layer, ['a'], 'below')).toBe('string');
    expect(isHeldSvg('')).toBe(false);
  });
});
