// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { addDoc, getDoc, undoDoc } from '../src/engine/design/actions';
import { clipDrawer, clipLookup, clipOf } from '../src/engine/design/clipGeometry';
import { applyClipMask } from '../src/engine/design/clipMask';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { clippedSvg } from '../src/engine/design/export';
import { setObjectPick, useObjectSelection } from '../src/engine/design/objectSelection';
import { useStore } from '../src/store/store';
import type { VectorLayer, VectorShape } from '../src/engine/types';

vi.stubGlobal('Path2D', class { constructor(public d?: string) {} });
afterEach(() => useObjectSelection.setState({ byDoc: {} }));
const rect = (id: string, x: number, y: number, w: number, h: number, fill: string) => ({ id, type: 'rect', x, y, w, h, fill, stroke: null, strokeWidth: 0, radius: 0 }) as VectorShape;

function setup(ids: string[]) {
  const sid = useStore.getState().activeSessionId, doc = createDoc('Clip', 400, 400);
  const layer = { ...newVectorLayer('Shapes'), shapes: [rect('mask', 0, 0, 100, 100, '#00f'), rect('a', 50, 50, 200, 200, '#f00'), rect('b', 20, 20, 30, 30, '#0f0')] } as VectorLayer;
  doc.layers = [layer]; doc.activeLayerId = layer.id;
  addDoc(sid, doc);
  setObjectPick(doc.id, { layerId: layer.id, ids });
  return { sid, doc, shapes: () => (getDoc(sid, doc.id)!.layers[0] as VectorLayer).shapes as VectorShape[] };
}

describe('clipping masks of vector shapes', () => {
  it('Clip with object below: the shape below clips the picked ones, one undo step, and release undoes it', () => {
    const { sid, doc, shapes } = setup(['a', 'b']);
    expect(applyClipMask(sid, doc.id, 'below')).toBeNull();
    expect(shapes().find((s) => s.id === 'mask')!.isClip).toBe(true);
    expect(shapes().filter((s) => s.clipBy === 'mask').map((s) => s.id)).toEqual(['a', 'b']);
    undoDoc(sid, doc.id);
    expect(shapes().some((s) => s.isClip || s.clipBy)).toBe(false);
    expect(applyClipMask(sid, doc.id, 'below')).toBeNull();
    setObjectPick(doc.id, { layerId: getDoc(sid, doc.id)!.layers[0].id, ids: ['a'] });
    expect(applyClipMask(sid, doc.id, 'release')).toBeNull();
    expect(shapes().some((s) => s.isClip || s.clipBy)).toBe(false);
  });

  it('Clip with top object: the top picked shape clips the others; needs two shapes', () => {
    const { sid, doc, shapes } = setup(['mask']);
    expect(applyClipMask(sid, doc.id, 'top')).toMatch(/two or more/);
    setObjectPick(doc.id, { layerId: getDoc(sid, doc.id)!.layers[0].id, ids: ['mask', 'a', 'b'] });
    expect(applyClipMask(sid, doc.id, 'top')).toBeNull();
    expect(shapes().find((s) => s.id === 'b')!.isClip).toBe(true);
    expect(shapes().filter((s) => s.clipBy === 'b').map((s) => s.id)).toEqual(['mask', 'a']);
  });

  it('refuses to clip with nothing below, and the renderer clips by the outline while the SVG gets a clipPath', () => {
    const { sid, doc, shapes } = setup(['mask']);
    expect(applyClipMask(sid, doc.id, 'below')).toMatch(/no shape below/);
    setObjectPick(doc.id, { layerId: getDoc(sid, doc.id)!.layers[0].id, ids: ['a'] });
    applyClipMask(sid, doc.id, 'below');
    const all = shapes(), by = clipLookup(all)!, a = all.find((s) => s.id === 'a')!;
    const clip = clipOf(by, a)!;
    expect(clip.id).toBe('mask');
    const ctx = { clip: vi.fn(), save: vi.fn(), restore: vi.fn() } as unknown as CanvasRenderingContext2D, painted: string[] = [];
    const draw = clipDrawer(all, (_c, s) => { painted.push(s.id); });
    all.forEach((s) => draw(ctx, s));
    expect(painted).toEqual(['a', 'b']); // the clip shape is not painted; a and b are
    expect((ctx.clip as unknown as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(1); // only a is clipped
    const svg = clippedSvg(all, (s) => `<rect id="${s.id}"/>`);
    expect(svg(clip)).toBe('');
    expect(svg(a)).toContain('<clipPath');
    expect(svg(a)).toContain('clip-path="url(#clip-mask-a)"');
    expect(svg(all.find((s) => s.id === 'b')!)).toBe('<rect id="b"/>');
  });
});
