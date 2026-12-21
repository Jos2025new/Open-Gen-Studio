// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const idbHooks = vi.hoisted(() => ({
  getAssetBlob: async (_id: string): Promise<Blob | undefined> => new Blob(['x'], { type: 'image/png' }),
  blobDbGet: async (_key: string): Promise<Blob | undefined> => undefined,
}));

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  blobDb: { get: (k: string) => idbHooks.blobDbGet(k), set: async () => undefined, del: async () => undefined },
  getAssetBlob: (id: string) => idbHooks.getAssetBlob(id),
  putAssetBlob: async () => undefined,
}));

function fakeCanvas(width = 100, height = 80): HTMLCanvasElement {
  const ctx: Record<string, unknown> = new Proxy({}, {
    get(_t, k: string) {
      if (k === 'canvas') return canvas;
      if (k === 'getTransform') return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      if (k === 'getImageData') return (_x: number, _y: number, w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(1, w * h) * 4) });
      if (k === 'createImageData') return (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
      if (k === 'measureText') return () => ({ width: 1 });
      return () => undefined;
    },
  });
  const canvas = { width, height, getContext: () => ctx, classList: { contains: () => false } } as unknown as HTMLCanvasElement;
  return canvas;
}

vi.mock('../src/lib/media', async (orig) => ({
  ...(await orig<object>()),
  blobToCanvas: async () => fakeCanvas(100, 80),
  createCanvas: (w: number, h: number) => fakeCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h))),
  ctx2d: (c: { getContext: () => unknown }) => c.getContext(),
}));

import { useStore } from '../src/store/store';
import { addDoc, addTextLayer, deleteDoc, deleteLayer, flattenLayers, getDoc, patchLayer, placeAboveLayer, undoDoc } from '../src/engine/design/actions';
import { createDoc, newRasterLayer, newVectorLayer } from '../src/engine/design/doc';
import { dropHistory, historyDepth } from '../src/engine/design/history';
import { replaceWithAsset } from '../src/engine/design/objectMenuActions';
import { editShape, setObjectPick, setShapeEdit, useObjectSelection, useShapeEdit } from '../src/engine/design/objectSelection';
import { replaceWithPieces, replaceWithSubpaths } from '../src/components/designer/pathPieces';
import { deleteBySelection } from '../src/components/designer/selectModeActions';
import { setDeleteSegments } from '../src/components/designer/PathNodes';
import { parseSegs } from '../src/engine/design/pathNodes';
import { buildObjectsExportDoc } from '../src/engine/design/pagesExport';
import { docToSvg } from '../src/engine/design/export';
import { sanitizePages } from '../src/engine/design/pages';
import type { Asset, DesignDoc, VectorLayer, VectorShape } from '../src/engine/types';

vi.stubGlobal('Path2D', class { constructor(public d?: string) {} });

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

const sq = (id: string, x: number, y: number, w: number, h: number, extra: Partial<VectorShape> = {}) =>
  ({ id, type: 'rect', x, y, w, h, fill: '#f00', stroke: null, strokeWidth: 0, radius: 0, ...extra }) as VectorShape;

const pathSq = (id: string, x: number, y: number, size: number, extra: Partial<VectorShape> = {}) =>
  ({
    id,
    type: 'path',
    d: `M ${x} ${y} L ${x + size} ${y} L ${x + size} ${y + size} L ${x} ${y + size} Z`,
    box0: { x, y, w: size, h: size },
    x,
    y,
    w: size,
    h: size,
    fill: '#000',
    stroke: null,
    strokeWidth: 0,
    radius: 0,
    ...extra,
  }) as VectorShape;

function seedDoc(doc: DesignDoc, assets: Record<string, Asset> = {}) {
  const sid = 'sess-d77';
  useStore.setState((st) => ({
    activeSessionId: sid,
    assets: { ...st.assets, ...assets },
    sessions: {
      ...st.sessions,
      [sid]: { id: sid, title: 'D77-D80', createdAt: 1, updatedAt: 1, messages: [], docs: [] } as never,
    },
  }));
  addDoc(sid, doc);
  return sid;
}

const imgAsset = (id: string): Asset => ({
  id,
  kind: 'image',
  name: id,
  mime: 'image/png',
  width: 100,
  height: 80,
  sessionId: 'sess-d77',
  origin: 'upload',
  stored: true,
  favorite: false,
  createdAt: 1,
});

beforeEach(() => {
  idbHooks.getAssetBlob = async () => new Blob(['x'], { type: 'image/png' });
  idbHooks.blobDbGet = async () => undefined;
});

afterEach(() => {
  useObjectSelection.setState({ byDoc: {} });
  useShapeEdit.setState({ byDoc: {} });
  useStore.setState({ sessions: {}, activeSessionId: '', assets: {} });
});

describe('D77: async races in Designer actions', () => {
  it('replaceWithAsset does not hold openHistoryGroup across await and revalidates state after load', async () => {
    const asset = imgAsset('img-1');
    const layer = { ...newVectorLayer('V'), shapes: [sq('s1', 10, 10, 100, 80)] } as VectorLayer;
    const doc = { ...createDoc('RaceReplace', 400, 400), layers: [layer], activeLayerId: layer.id };
    const sid = seedDoc(doc, { [asset.id]: asset });
    dropHistory(doc.id);
    setObjectPick(doc.id, { layerId: layer.id, ids: ['s1'] });

    const gate = deferred<Blob | undefined>();
    idbHooks.getAssetBlob = () => gate.promise;

    const pending = replaceWithAsset(sid, doc.id, asset.id);
    await Promise.resolve();

    // Concurrent edit while assetCanvas is awaiting must keep its own undo step, and removing the target cancels replacement.
    const textId = addTextLayer(sid, doc.id, 'Concurrent', { x: 20, y: 20, width: 100 }, {});
    expect(textId).toBeTruthy();
    expect(historyDepth(doc.id).undo).toBe(1);

    patchLayer(sid, doc.id, layer.id, { locked: true });
    expect(historyDepth(doc.id).undo).toBe(2);

    gate.resolve(new Blob(['img'], { type: 'image/png' }));
    expect(await pending).toBeNull();
    // Concurrent edits were neither swallowed nor reverted by replaceWithAsset.
    expect(getDoc(sid, doc.id)!.layers.some((l) => l.id === textId)).toBe(true);
    expect(historyDepth(doc.id).undo).toBe(2);
  });

  it('replaceWithAsset keeps a single undo step for itself without merging concurrent pre-load edits', async () => {
    const asset = imgAsset('img-2');
    const layer = { ...newVectorLayer('V'), shapes: [sq('s1', 10, 10, 100, 80)] } as VectorLayer;
    const doc = { ...createDoc('RaceReplaceOk', 400, 400), layers: [layer], activeLayerId: layer.id };
    const sid = seedDoc(doc, { [asset.id]: asset });
    dropHistory(doc.id);
    setObjectPick(doc.id, { layerId: layer.id, ids: ['s1'] });

    const gate = deferred<Blob | undefined>();
    idbHooks.getAssetBlob = () => gate.promise;

    const pending = replaceWithAsset(sid, doc.id, asset.id);
    await Promise.resolve();

    const textId = addTextLayer(sid, doc.id, 'Concurrent', { x: 20, y: 20, width: 100 }, {});
    expect(historyDepth(doc.id).undo).toBe(1);

    gate.resolve(new Blob(['img'], { type: 'image/png' }));
    const placedId = await pending;
    expect(placedId).toBeTruthy();
    expect(historyDepth(doc.id).undo).toBe(2);

    undoDoc(sid, doc.id);
    expect(getDoc(sid, doc.id)!.layers.some((l) => l.id === placedId)).toBe(false);
    expect(getDoc(sid, doc.id)!.layers.some((l) => l.id === textId)).toBe(true);
  });

  it('flattenLayers aborts cleanly when a target layer is deleted or locked during ensureBuffers', async () => {
    const r1 = newRasterLayer('R1', { x: 0, y: 0, width: 100, height: 100 }, { width: 100, height: 100 });
    const r2 = newRasterLayer('R2', { x: 0, y: 0, width: 100, height: 100 }, { width: 100, height: 100 });
    const doc = { ...createDoc('RaceFlatten', 200, 200), layers: [r1, r2], activeLayerId: r1.id };
    const sid = seedDoc(doc);
    dropHistory(doc.id);

    const gate = deferred<Blob | undefined>();
    idbHooks.blobDbGet = () => gate.promise;

    const pending = flattenLayers(sid, doc.id, [r1.id, r2.id]);
    await Promise.resolve();

    deleteLayer(sid, doc.id, r2.id);
    gate.resolve(undefined);

    expect(await pending).toBeNull();
    expect(getDoc(sid, doc.id)!.layers.map((l) => l.id)).toEqual([r1.id]);

    // Also abort if locked while awaiting buffers.
    const r3 = newRasterLayer('R3', { x: 0, y: 0, width: 100, height: 100 }, { width: 100, height: 100 });
    patchLayer(sid, doc.id, r1.id, { locked: false });
    useStore.setState((st) => ({
      sessions: {
        ...st.sessions,
        [sid]: { ...st.sessions[sid], docs: st.sessions[sid].docs.map((d) => (d.id === doc.id ? { ...d, layers: [r1, r3] } : d)) },
      },
    }));
    const gate2 = deferred<Blob | undefined>();
    idbHooks.blobDbGet = () => gate2.promise;
    const pending2 = flattenLayers(sid, doc.id, [r1.id, r3.id]);
    await Promise.resolve();
    patchLayer(sid, doc.id, r3.id, { locked: true });
    gate2.resolve(undefined);
    expect(await pending2).toBeNull();
    expect(getDoc(sid, doc.id)!.layers.map((l) => l.id)).toEqual([r1.id, r3.id]);
  });

  it('placeAboveLayer returns null without crashing when doc or source layer vanishes during assetCanvas', async () => {
    const asset = imgAsset('img-3');
    const r1 = newRasterLayer('R1', { x: 0, y: 0, width: 100, height: 100 }, { width: 100, height: 100 });
    const doc = { ...createDoc('RacePlaceAbove', 200, 200), layers: [r1], activeLayerId: r1.id };
    const sid = seedDoc(doc, { [asset.id]: asset });

    const gate1 = deferred<Blob | undefined>();
    idbHooks.getAssetBlob = () => gate1.promise;
    const pendingMissingLayer = placeAboveLayer(sid, doc.id, r1.id, asset.id, 'Above');
    await Promise.resolve();
    deleteLayer(sid, doc.id, r1.id);
    gate1.resolve(new Blob(['img'], { type: 'image/png' }));
    expect(await pendingMissingLayer).toBeNull();
    expect(getDoc(sid, doc.id)!.layers).toHaveLength(0);

    const gate2 = deferred<Blob | undefined>();
    idbHooks.getAssetBlob = () => gate2.promise;
    const r2 = newRasterLayer('R2', { x: 0, y: 0, width: 100, height: 100 }, { width: 100, height: 100 });
    useStore.setState((st) => ({
      sessions: {
        ...st.sessions,
        [sid]: { ...st.sessions[sid], docs: st.sessions[sid].docs.map((d) => (d.id === doc.id ? { ...d, layers: [r2] } : d)) },
      },
    }));
    const pendingMissingDoc = placeAboveLayer(sid, doc.id, r2.id, asset.id, 'Above');
    await Promise.resolve();
    deleteDoc(sid, doc.id);
    gate2.resolve(new Blob(['img'], { type: 'image/png' }));
    expect(await pendingMissingDoc).toBeNull();
  });
});

describe('D78: node editing cleans isClip and runs tidyClips', () => {
  it('replaceWithPieces clears isClip on derived pieces and keeps clip relationship intact', () => {
    const mask = pathSq('m', 0, 0, 100, { isClip: true, clipInverted: true });
    const target = sq('a', 10, 10, 50, 50, { clipBy: 'm' });
    const layer = { ...newVectorLayer('V'), shapes: [mask, target] } as VectorLayer;
    const doc = { ...createDoc('PiecesClip', 200, 200), layers: [layer], activeLayerId: layer.id };
    const sid = seedDoc(doc);

    const p1 = parseSegs('M 0 0 L 40 0 L 40 100 L 0 100 Z');
    const p2 = parseSegs('M 60 0 L 100 0 L 100 100 L 60 100 Z');
    const ids = replaceWithPieces(sid, doc.id, layer.id, layer.shapes, mask, [p1, p2], { edit: false });
    const shapes = (getDoc(sid, doc.id)!.layers[0] as VectorLayer).shapes;

    expect(ids).toHaveLength(2);
    expect(shapes.find((s) => s.id === 'm')!.isClip).toBe(true);
    const derived = shapes.find((s) => s.id === ids[1])!;
    expect(derived.isClip).toBeUndefined();
    expect(derived.clipInverted).toBeUndefined();
  });

  it('replaceWithSubpaths with empty pieces tidies orphan clipBy and unused isClip', () => {
    const mask = pathSq('m', 0, 0, 100, { isClip: true });
    const target = sq('a', 10, 10, 50, 50, { clipBy: 'm' });
    const layer = { ...newVectorLayer('V'), shapes: [mask, target] } as VectorLayer;
    const doc = { ...createDoc('SubpathsTidy', 200, 200), layers: [layer], activeLayerId: layer.id };
    const sid = seedDoc(doc);

    replaceWithSubpaths(sid, doc.id, layer.id, layer.shapes, mask, []);
    const shapes = (getDoc(sid, doc.id)!.layers[0] as VectorLayer).shapes;
    expect(shapes.map((s) => s.id)).toEqual(['a']);
    expect(shapes[0].clipBy).toBeUndefined();
  });

  it('deleteBySelection (face mode) removing a whole mask or last clipped shape runs tidyClips', () => {
    const mask = pathSq('m', 0, 0, 100, { isClip: true });
    const target = pathSq('a', 10, 10, 50, { clipBy: 'm' });
    const layer = { ...newVectorLayer('V'), shapes: [mask, target] } as VectorLayer;
    const doc = { ...createDoc('FaceDelTidy', 200, 200), layers: [layer], activeLayerId: layer.id };
    const sid = seedDoc(doc);

    // Delete the only face of the last clipped shape -> mask loses isClip.
    editShape(doc.id, layer.id, 'a');
    setShapeEdit(doc.id, { layerId: layer.id, shapeId: 'a', node: 0, nodes: [0, 1, 2, 3], faces: [0] });
    expect(deleteBySelection(sid, doc.id, layer.id, target, 'face', () => {})).toBe(true);
    let shapes = (getDoc(sid, doc.id)!.layers[0] as VectorLayer).shapes;
    expect(shapes.map((s) => s.id)).toEqual(['m']);
    expect(shapes[0].isClip).toBeUndefined();

    // Delete the only face of the mask itself -> clipped shape loses clipBy.
    const doc2 = { ...createDoc('FaceDelMask', 200, 200), layers: [{ ...newVectorLayer('V2'), shapes: [mask, target] } as VectorLayer] };
    doc2.activeLayerId = doc2.layers[0].id;
    addDoc(sid, doc2);
    editShape(doc2.id, doc2.layers[0].id, 'm');
    setShapeEdit(doc2.id, { layerId: doc2.layers[0].id, shapeId: 'm', node: 0, nodes: [0, 1, 2, 3], faces: [0] });
    expect(deleteBySelection(sid, doc2.id, doc2.layers[0].id, mask, 'face', () => {})).toBe(true);
    shapes = (getDoc(sid, doc2.id)!.layers[0] as VectorLayer).shapes;
    expect(shapes.map((s) => s.id)).toEqual(['a']);
    expect(shapes[0].clipBy).toBeUndefined();
  });

  it('setDeleteSegments removing all segments of a mask runs tidyClips', () => {
    const mask = pathSq('m', 0, 0, 100, { isClip: true });
    const target = sq('a', 10, 10, 50, 50, { clipBy: 'm' });
    const layer = { ...newVectorLayer('V'), shapes: [mask, target] } as VectorLayer;
    const doc = { ...createDoc('SegDelMask', 200, 200), layers: [layer], activeLayerId: layer.id };
    const sid = seedDoc(doc);

    editShape(doc.id, layer.id, 'm');
    setDeleteSegments(sid, doc.id, layer.id, mask, [0, 1, 2, 3], [0, 1, 2, 3]);
    const shapes = (getDoc(sid, doc.id)!.layers[0] as VectorLayer).shapes;
    expect(shapes.map((s) => s.id)).toEqual(['a']);
    expect(shapes[0].clipBy).toBeUndefined();
  });
});

describe('D79: buildObjectsExportDoc preserves clip masks for picked shapes', () => {
  it('includes direct clipBy mask without inflating or shifting selection box', async () => {
    const m2 = sq('m2', -50, -50, 600, 600, { isClip: true });
    const m1 = sq('m1', 0, 0, 500, 500, { isClip: true, clipBy: 'm2', stroke: '#000', strokeWidth: 20, blur: 10 });
    const clipped = sq('a', 20, 20, 200, 200, { clipBy: 'm1' });
    const unpicked = sq('other', 300, 300, 40, 40);
    const layer = { ...newVectorLayer('V'), shapes: [m2, m1, clipped, unpicked] } as VectorLayer;
    const doc = { ...createDoc('ExportClip', 400, 400), layers: [layer], activeLayerId: layer.id };

    const built = buildObjectsExportDoc(doc, [{ layerId: layer.id, ids: ['a'] }], null);
    expect(built).not.toBeNull();
    const outShapes = (built!.doc.layers[0] as VectorLayer).shapes;
    expect(outShapes.map((s) => s.id)).toEqual(['m1', 'a']);
    expect(built!.box).toEqual({ x: 20, y: 20, w: 200, h: 200 });
    expect([built!.doc.width, built!.doc.height]).toEqual([200, 200]);

    const svg = await docToSvg(built!.doc, {
      rasterHref: async () => null,
      layout: () => ({ lines: [], width: 0, lineHeightPx: 16 }),
      ascent: () => 12,
    });
    expect(svg).toContain('<clipPath id="clip-m1-a"');
    expect(svg).not.toContain('id="other"');
    expect(svg).not.toContain('m2');
  });
});

describe('D80: sanitizePages repairs corrupt doc.width and doc.height', () => {
  it('sanitizes NaN, Infinity, <= 0, and > MAX_PAGE_PX on doc.width / doc.height while keeping sound docs identical', () => {
    const sound = createDoc('Sound', 800, 600);
    expect(sanitizePages(sound)).toBe(sound);

    let count = 0;
    const nanDoc = { ...sound, width: Number.NaN, height: Number.POSITIVE_INFINITY };
    const repairedNan = sanitizePages(nanDoc, (n) => { count = n; });
    expect(repairedNan).not.toBe(nanDoc);
    expect([repairedNan.width, repairedNan.height]).toEqual([1080, 1080]);
    expect(count).toBe(1);

    const boundsDoc = { ...sound, width: -5, height: 2_500_000 };
    const repairedBounds = sanitizePages(boundsDoc);
    expect([repairedBounds.width, repairedBounds.height]).toEqual([1, 1_000_000]);
  });
});
