// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * Round 3 A3: new raster layers are born on the page they belong to (the active page, the page clicked, or the
 * page of the selection), and a pixel selection works on a page other than 1. Real store and engine; only the
 * canvas is a double (every pixel read returns "selected / opaque", which is enough to place the layers).
 */
vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  blobDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));
const draws: Array<{ w: number; h: number; args: unknown[]; m: number[] }> = [];
function fakeCanvas(width: number, height: number): HTMLCanvasElement {
  let m = [1, 0, 0, 1, 0, 0];
  const saved: number[][] = [];
  const canvas = { width, height, getContext: () => ctx, classList: { contains: () => false } } as unknown as HTMLCanvasElement;
  const state: Record<string, unknown> = { globalAlpha: 1, globalCompositeOperation: 'source-over', filter: 'none', fillStyle: '#000' };
  const full = (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(1, w * h) * 4).fill(255) });
  const ctx: Record<string, unknown> = new Proxy(state, {
    get(t, k: string) {
      if (k in t) return t[k];
      if (k === 'canvas') return canvas;
      if (k === 'getTransform') return () => ({ a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] });
      if (k === 'setTransform') return (...a: number[]) => { m = a.length ? a : [1, 0, 0, 1, 0, 0]; };
      if (k === 'translate') return (x: number, y: number) => { m = [m[0], m[1], m[2], m[3], m[4] + m[0] * x, m[5] + m[3] * y]; };
      if (k === 'scale') return (x: number, y: number) => { m = [m[0] * x, m[1], m[2], m[3] * y, m[4], m[5]]; };
      if (k === 'save') return () => saved.push(m);
      if (k === 'restore') return () => { m = saved.pop() ?? m; };
      if (k === 'getImageData') return (_x: number, _y: number, w: number, h: number) => full(w, h);
      if (k === 'createImageData') return (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop: () => undefined });
      if (k === 'measureText') return () => ({ width: 1 });
      if (k === 'drawImage') return (...args: unknown[]) => { draws.push({ w: width, h: height, args, m: [...m] }); };
      return () => undefined;
    },
    set(t, k: string, v) { t[k] = v; return true; },
  });
  return canvas;
}
vi.mock('../src/lib/media', async (orig) => ({ ...(await orig<object>()), createCanvas: (w: number, h: number) => fakeCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h))), ctx2d: (c: { getContext: () => unknown }) => c.getContext() }));

import { useStore } from '../src/store/store';
import { addDoc, flattenLayers, getDoc } from '../src/engine/design/actions';
import { createDoc } from '../src/engine/design/doc';
import { pagesOf, withPages } from '../src/engine/design/pages';
import { fillRegion } from '../src/engine/design/fill';
import { applyGradient, GRADIENT_DEFAULT } from '../src/engine/design/gradient';
import { applyDrawingChoice } from '../src/engine/design/drawingChoice';
import { fillSelection, getSelection, maskAt, selectAll, selectionBox, setSelection, wandSelection } from '../src/engine/design/pixelSelection';
import { pointInSelection } from '../src/engine/design/selectionMove';
import { exportPreview } from '../src/engine/design/exportJob';
import { DEFAULT_EXPORT } from '../src/engine/design/exportSettings';
import { setBuffer } from '../src/engine/design/raster';
import type { DesignDoc, RasterLayer } from '../src/engine/types';

const P2 = { id: 'p2', name: 'Page 2', x: 500, y: 100, width: 300, height: 200, background: null };
let sid = '', docId = '';
function setup(active?: string): DesignDoc {
  sid = useStore.getState().activeSessionId;
  const base = createDoc('Pages', 400, 300);
  const doc = { ...withPages(base, [...pagesOf(base), P2], active), id: `doc-${Math.random()}` };
  addDoc(sid, doc);
  docId = doc.id;
  return getDoc(sid, docId)!;
}
const newest = (): RasterLayer => {
  const d = getDoc(sid, docId)!;
  return d.layers.filter((l): l is RasterLayer => l.type === 'raster').at(-1)!;
};
const at = (l: RasterLayer) => [l.x, l.y, l.width, l.height];

beforeEach(() => { draws.length = 0; });

describe('new raster layers on page 2 (A3)', () => {
  it('Fill (bucket) clicked on page 2 makes a page-2-sized layer there', () => {
    const doc = setup();
    fillRegion(sid, doc, 600, 150, '#ff0000', 1);
    expect(at(newest())).toEqual([500, 100, 300, 200]);
  });

  it('Gradient with page 2 active lands on page 2', () => {
    const doc = setup('p2');
    applyGradient(sid, doc, { ...GRADIENT_DEFAULT, color: '#ff0000' }, 510, 110, 700, 250);
    expect(at(newest())).toEqual([500, 100, 300, 200]);
  });

  it('«New layer» of the drawing choice is born on the active page', () => {
    const doc = setup('p2');
    const ink = { id: 'ink', type: 'raster', name: 'Ink', visible: true, locked: false, opacity: 1, blend: 'normal', x: 500, y: 100, width: 300, height: 200, pxWidth: 300, pxHeight: 200, rev: 0 } as RasterLayer;
    setBuffer(ink.id, fakeCanvas(300, 200), false);
    useStore.setState((st) => ({ sessions: { ...st.sessions, [sid]: { ...st.sessions[sid], docs: st.sessions[sid].docs.map((d) => (d.id === doc.id ? { ...d, layers: [ink] } : d)) } } }));
    applyDrawingChoice(sid, docId, 'ink', 'newLayer');
    expect(at(newest())).toEqual([500, 100, 300, 200]);
  });

  it('Flatten of layers on page 2 gives a layer on page 2', async () => {
    const doc = setup();
    const mk = (id: string) => ({ id, type: 'raster', name: id, visible: true, locked: false, opacity: 1, blend: 'normal', x: 520, y: 120, width: 50, height: 50, pxWidth: 50, pxHeight: 50, rev: 0 } as RasterLayer);
    const a = mk('fa'), b = mk('fb');
    for (const l of [a, b]) setBuffer(l.id, fakeCanvas(50, 50), false);
    useStore.setState((st) => ({ sessions: { ...st.sessions, [sid]: { ...st.sessions[sid], docs: st.sessions[sid].docs.map((d) => (d.id === doc.id ? { ...d, layers: [a, b] } : d)) } } }));
    const id = await flattenLayers(sid, docId, ['fa', 'fb']);
    const out = getDoc(sid, docId)!.layers.find((l) => l.id === id) as RasterLayer;
    expect(at(out)).toEqual([500, 100, 300, 200]);
  });
});

describe('pixel selection on page 2 (A3)', () => {
  it('Select all takes the active page; Fill selection lands there', () => {
    const doc = setup('p2');
    selectAll(doc);
    const sel = getSelection(doc.id)!;
    expect(selectionBox(doc, sel)).toEqual({ x: 500, y: 100, w: 300, h: 200 });
    expect(pointInSelection(doc, sel, 600, 150)).toBe(true);
    fillSelection(sid, doc, '#00ff00', 1);
    const l = newest();
    // The mask frame covers every page; the layer sits at that frame and the mask is drawn at its origin.
    expect([l.x, l.y]).toEqual([maskAt(doc, sel).x, maskAt(doc, sel).y]);
    expect(l.x <= 500 && l.y <= 100 && l.x + l.width >= 800 && l.y + l.height >= 300).toBe(true);
    setSelection(doc.id, null);
  });

  it('the magic wand on page 2 gives a mask placed on page 2', () => {
    const doc = setup();
    const sel = wandSelection(doc, 600, 150, {});
    expect(sel && typeof sel === 'object').toBe(true);
    const s = sel as Exclude<typeof sel, string | null>;
    expect(s.at).toEqual({ x: 500, y: 100 });
    expect(s.box).toEqual({ x: 500, y: 100, w: 300, h: 200 });
    expect(pointInSelection(doc, s, 600, 150)).toBe(true);
    expect(pointInSelection(doc, s, 100, 100)).toBe(false);
  });

  it('exporting a magic-wand selection on page 2 keeps its pixels where they are (R4 fix 1)', () => {
    const doc = setup();
    const s = wandSelection(doc, 600, 150, {}) as Exclude<ReturnType<typeof wandSelection>, string | null>;
    draws.length = 0;
    exportPreview(doc, { ...DEFAULT_EXPORT, area: 'selection', size: 1 }, { selection: s });
    const mask = draws.find((d) => d.args[0] === s.mask);
    // The mask is placed at its own world origin (page 2), not stretched over page 1 at (0,0).
    expect(mask?.args.slice(1)).toEqual([500, 100, s.mask!.width, s.mask!.height]);
  });
});
