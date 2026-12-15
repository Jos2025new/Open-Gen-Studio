import { beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * Round 3 A1/A2: the stage path for documents with pages, and the retained tiles of the infinite path.
 * A recording canvas double counts the paint calls (fill/stroke/fillRect) and the tile blits; real pixels are a
 * browser matter. The "before" numbers are the same frame drawn without the tile cache (what every stage frame did).
 */
type Call = { canvas: number; fn: string; args: unknown[] };
const calls: Call[] = [];
let made = 0;
function recordingCanvas(width: number, height: number, stage = false) {
  const id = ++made;
  const canvas = { id, width, height, classList: { contains: (n: string) => stage && n === 'stage-canvas' }, getContext: () => ctx };
  let m = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const state: Record<string, unknown> = { filter: 'none', globalCompositeOperation: 'source-over', globalAlpha: 1 };
  const saved: Array<{ s: Record<string, unknown>; m: typeof m }> = [];
  const ctx: Record<string, unknown> = new Proxy(state, {
    get(target, key: string) {
      if (key in target) return target[key];
      if (key === 'canvas') return canvas;
      if (key === 'getTransform') return () => m;
      if (key === 'setTransform') return (a: number, b: number, c: number, d: number, e: number, f: number) => { m = { a, b, c, d, e, f }; };
      if (key === 'translate') return (x: number, y: number) => { m = { ...m, e: m.e + m.a * x, f: m.f + m.d * y }; };
      if (key === 'scale') return (x: number, y: number) => { m = { ...m, a: m.a * x, d: m.d * y }; };
      if (key === 'save') return () => saved.push({ s: { ...state }, m });
      if (key === 'restore') return () => { const p = saved.pop(); if (p) { Object.assign(state, p.s); m = p.m; } };
      if (key === 'measureText') return () => ({ width: 10 });
      if (key === 'createLinearGradient' || key === 'createRadialGradient' || key === 'createPattern') return () => ({ addColorStop: () => undefined });
      return (...args: unknown[]) => { calls.push({ canvas: id, fn: key, args }); };
    },
    set(target, key: string, value) { target[key] = value; return true; },
  });
  return canvas;
}
vi.mock('../src/lib/media', async (orig) => ({ ...(await orig<object>()), createCanvas: (w: number, h: number) => recordingCanvas(Math.round(w), Math.round(h)), ctx2d: (c: { getContext: () => unknown }) => c.getContext() }));
vi.mock('../src/lib/idb', () => ({ stateDb: { get: async () => undefined, set: async () => undefined }, cacheDb: { get: async () => undefined }, blobDb: { set: async () => undefined } }));

import { drawDoc } from '../src/engine/design/render';
import { clearInfiniteTiles } from '../src/engine/design/infiniteTiles';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { stageNeedsInfinite, clipToPagesPath, viewportWorldBox } from '../src/components/designer/stagePages';
import { withPages, pagesOf } from '../src/engine/design/pages';
import type { DesignDoc, Page } from '../src/engine/types';

const rect = (id: string, x: number, y: number) => ({ id, type: 'rect' as const, x, y, w: 40, h: 40, fill: '#f00', stroke: null, strokeWidth: 0, radius: 0 });
function tenPages(): DesignDoc {
  const pages: Page[] = Array.from({ length: 10 }, (_, i) => ({ id: i ? `p${i}` : 'page-1', name: `Page ${i + 1}`, x: i * 1020, y: 0, width: 1000, height: 800, background: '#fff' }));
  const base = withPages(createDoc('ten', 1000, 800, '#fff'), pages);
  const layers = pages.map((p, i) => ({ ...newVectorLayer(`L${i}`, Array.from({ length: 30 }, (_, k) => rect(`s${i}-${k}`, p.x + (k % 6) * 150, p.y + Math.floor(k / 6) * 150))), id: `l${i}` }));
  return { ...base, layers };
}
const paints = (from = 0) => calls.slice(from).filter((c) => c.fn === 'fill' || c.fn === 'fillRect' || c.fn === 'stroke').length;
/** One stage frame as stageCanvas draws it: view transform, optional page clip, drawDoc on the chosen path. */
function frame(doc: DesignDoc, view: { x: number; y: number; zoom: number }, opts: { stage?: boolean; clip?: boolean } = {}) {
  const size = { w: 1600, h: 900 };
  const c = recordingCanvas(size.w, size.h, opts.stage ?? true), ctx = c.getContext() as unknown as CanvasRenderingContext2D;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.save();
  ctx.translate(view.x, view.y);
  ctx.scale(view.zoom, view.zoom);
  if (opts.clip) clipToPagesPath(ctx, doc);
  const viewport = viewportWorldBox(view, size, 0);
  drawDoc(ctx, doc, stageNeedsInfinite(doc) ? { unclipped: true, viewport } : {});
  ctx.restore();
  return c.id;
}

beforeEach(() => { calls.length = 0; made = 0; clearInfiniteTiles(); });

describe('stage path for documents with pages (A1)', () => {
  it('takes the infinite path for several pages or a moved page 1, also with «Clip view to pages»', () => {
    const legacy = createDoc('legacy', 400, 300);
    expect(stageNeedsInfinite(legacy)).toBe(false);
    const two = withPages(legacy, [...pagesOf(legacy), { id: 'p2', name: 'Page 2', x: 420, y: 0, width: 400, height: 300, background: null }]);
    expect(stageNeedsInfinite(two)).toBe(true);
    const moved = withPages(legacy, [{ ...pagesOf(legacy)[0], x: 500, y: 40 }]);
    expect(stageNeedsInfinite(moved)).toBe(true);
  });

  it('draws the content of page 2 with the clip on (it used to be cut to 0,0,W×H)', () => {
    const base = createDoc('two', 400, 300);
    const doc = { ...withPages(base, [...pagesOf(base), { id: 'p2', name: 'Page 2', x: 420, y: 0, width: 400, height: 300, background: null }]), layers: [{ ...newVectorLayer('On page 2', [rect('a', 500, 100)]), id: 'v2' }] };
    const stage = frame(doc, { x: 0, y: 0, zoom: 1 }, { clip: true });
    // No 0,0,W×H page clip on the stage: the only clip rectangles are the two pages.
    const rects = calls.filter((c) => c.canvas === stage && c.fn === 'rect').map((c) => c.args);
    expect(rects).toEqual([[0, 0, 400, 300], [420, 0, 400, 300]]);
    expect(paints()).toBeGreaterThan(0);
  });

  it('memoizes the off-page check per layer list, not per frame', () => {
    const doc = createDoc('memo', 400, 300);
    const layers = [{ ...newVectorLayer('Off', [rect('o', 500, 10)]), id: 'off' }];
    const d = { ...doc, layers };
    expect(stageNeedsInfinite(d)).toBe(true);
    // Mutating the (immutable by contract) list in place is not seen: the answer is kept for this revision.
    layers.length = 0;
    expect(stageNeedsInfinite(d)).toBe(true);
    expect(stageNeedsInfinite({ ...d, layers: [] })).toBe(false);
  });
});

describe('retained tiles on the infinite path (A2 bench)', () => {
  it('pan and pointer move on a 10-page doc paint far less than before', () => {
    const doc = tenPages(), view = { x: -100, y: -50, zoom: 0.5 };
    // Before: every frame composes every visible layer.
    frame(doc, view, { stage: false });
    const before = paints();
    calls.length = 0;
    frame(doc, view, { stage: false });
    expect(paints()).toBe(before);

    // After: the first frame fills the tiles, an unchanged frame (pointer move) paints nothing,
    calls.length = 0;
    frame(doc, view);
    const first = paints();
    expect(first).toBeGreaterThan(0);
    calls.length = 0;
    const stage = frame(doc, view);
    expect(paints()).toBe(0);
    expect(calls.filter((c) => c.canvas === stage && c.fn === 'drawImage').length).toBeGreaterThan(0);
    // and a drag pan (20 frames of 50 px) composes only the tiles that come into view.
    calls.length = 0;
    for (let i = 1; i <= 20; i++) frame(doc, { ...view, x: view.x - 50 * i });
    const pan = paints();
    expect(pan).toBeLessThan((before * 20) / 4);
    (globalThis as unknown as { process: { stdout: { write(t: string): void } } }).process.stdout.write(`\n[bench] 10 pages, 300 shapes: before ${before} paints per frame; after first ${first}, move 0, 20-frame pan ${pan} (before ${before * 20})\n`);
  });

  it('an edit recomposes only the tiles its layer reaches', () => {
    const doc = tenPages(), view = { x: -100, y: -50, zoom: 0.5 };
    frame(doc, view);
    const layers = doc.layers.map((l, i) => (i === 0 ? { ...l, name: 'edited' } : l));
    calls.length = 0;
    frame({ ...doc, layers }, view);
    const after = paints();
    calls.length = 0;
    frame(doc, view, { stage: false });
    expect(after).toBeGreaterThan(0);
    expect(after).toBeLessThan(paints());
  });
});

describe('tiles keyed by a scale bucket and whole pixels (R4 fixes 2 and 3)', () => {
  const tileCanvases = () => new Set(calls.filter((c) => c.fn === 'clearRect').map((c) => c.canvas)).size;
  it('20 fractional pan steps reuse the tiles; a slow zoom composes a bounded number', () => {
    const doc = tenPages(), view = { x: -100.3, y: -50.7, zoom: 0.5 };
    frame(doc, view);
    calls.length = 0;
    // Trackpad / DPR 1.25 deltas: never a whole pixel, and the view stays inside the tiles already made.
    for (let i = 1; i <= 20; i++) frame(doc, { ...view, x: view.x - 0.37 * i, y: view.y + 0.21 * i });
    expect(paints()).toBe(0);
    calls.length = 0;
    // A slow zoom from 0.5 to 0.6 in 50 steps crosses one 2^(1/4) bucket: at most two tile sets, not fifty.
    let composed = 0;
    for (let i = 1; i <= 50; i++) { calls.length = 0; frame(doc, { ...view, zoom: 0.5 + i * 0.002 }); composed += tileCanvases(); }
    expect(composed).toBeLessThanOrEqual(12);
  });

  it('a layer with a blend mode draws directly over the paper, like the export', () => {
    const doc = tenPages();
    const blended = { ...doc, layers: doc.layers.map((l, i) => (i === 0 ? { ...l, blend: 'multiply' as const } : l)) };
    const stage = frame(blended, { x: -100, y: -50, zoom: 0.5 });
    // No tile blits: every visible layer is painted on the stage itself, after the paper.
    expect(calls.filter((c) => c.canvas === stage && c.fn === 'drawImage' && (c.args[0] as { width: number }).width === 512).length).toBe(0);
    expect(calls.filter((c) => c.canvas === stage && (c.fn === 'fill' || c.fn === 'fillRect')).length).toBeGreaterThan(0);
  });
});
