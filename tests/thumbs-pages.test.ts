// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

/*
 * Round 3 A5: Library thumbnails and the Navigator of a document whose page 1 moved or that has more pages.
 * A canvas double records each call with the matrix in force; a shape is "in the picture" when its corner maps
 * inside the canvas.
 */
type Rec = { fn: string; args: unknown[]; m: number[] };
const recs: Rec[] = [];
function fakeCanvas(width: number, height: number) {
  let m = [1, 0, 0, 1, 0, 0];
  const saved: number[][] = [];
  const canvas = { width, height, getContext: () => ctx, classList: { contains: () => false } };
  const state: Record<string, unknown> = { globalAlpha: 1, globalCompositeOperation: 'source-over', filter: 'none' };
  const ctx: Record<string, unknown> = new Proxy(state, {
    get(t, k: string) {
      if (k in t) return t[k];
      if (k === 'canvas') return canvas;
      if (k === 'getTransform') return () => ({ a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] });
      if (k === 'setTransform') return (...a: number[]) => { m = a; };
      if (k === 'scale') return (x: number, y: number) => { m = [m[0] * x, m[1], m[2], m[3] * y, m[4], m[5]]; };
      if (k === 'translate') return (x: number, y: number) => { m = [m[0], m[1], m[2], m[3], m[4] + m[0] * x, m[5] + m[3] * y]; };
      if (k === 'save') return () => saved.push(m);
      if (k === 'restore') return () => { m = saved.pop() ?? m; };
      if (k === 'measureText') return () => ({ width: 1 });
      return (...args: unknown[]) => { recs.push({ fn: k, args, m: [...m] }); };
    },
    set(t, k: string, v) { t[k] = v; return true; },
  });
  return canvas;
}
vi.mock('../src/lib/media', async (orig) => ({ ...(await orig<object>()), createCanvas: (w: number, h: number) => fakeCanvas(Math.round(w), Math.round(h)), ctx2d: (c: { getContext: () => unknown }) => c.getContext() }));
vi.mock('../src/lib/idb', () => ({ blobDb: { get: async () => undefined }, stateDb: { get: async () => undefined, set: async () => undefined }, cacheDb: { get: async () => undefined } }));

import { renderDocThumb } from '../src/engine/design/docThumb';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { withPages, pagesOf } from '../src/engine/design/pages';
import { paintDocPreview } from '../src/components/designer/thumbSlices';
import { navigatorFrame } from '../src/components/designer/NavigatorModule';
import type { DesignDoc } from '../src/engine/types';

const rect = (x: number, y: number) => ({ id: `r${x}`, type: 'rect' as const, x, y, w: 40, h: 40, fill: '#f00', stroke: null, strokeWidth: 0, radius: 0 });
/** Where the shape at world (x, y) lands, in canvas pixels, for the calls that name it. */
const landed = (x: number, y: number) => recs.filter((r) => r.args[0] === x && r.args[1] === y).map((r) => [r.m[0] * x + r.m[4], r.m[3] * y + r.m[5]]);
const inside = (p: number[], w: number, h: number) => p[0] >= 0 && p[0] < w && p[1] >= 0 && p[1] < h;

function movedPage1(): DesignDoc {
  const base = createDoc('moved', 400, 300);
  const d = withPages(base, [{ ...pagesOf(base)[0], x: 500, y: 40 }]);
  return { ...d, id: `moved-${Math.random()}`, layers: [{ ...newVectorLayer('On page', [rect(510, 50)]), id: 'v' }] };
}

describe('thumbnails of a document with a moved page 1 (A5)', () => {
  it('the Library thumbnail shows the page content, not an empty tile', async () => {
    recs.length = 0;
    const doc = movedPage1();
    const c = await renderDocThumb(doc);
    const at = landed(510, 50);
    expect(at.length).toBeGreaterThan(0);
    expect(at.every((p) => inside(p, c.width, c.height))).toBe(true);
  });

  it('shows page 1, the first page, even when another page is active, as Inkscape does (R4)', async () => {
    recs.length = 0;
    const base = createDoc('two', 400, 300);
    const d = withPages(base, [...pagesOf(base), { id: 'p2', name: 'P2', x: 420, y: 0, width: 400, height: 300, background: null }], 'p2');
    const doc = { ...d, id: 'two-pages', layers: [{ ...newVectorLayer('Art', [rect(10, 10), rect(430, 10)]), id: 'v2' }] };
    const c = await renderDocThumb(doc);
    expect(landed(10, 10).some((p) => inside(p, c.width, c.height))).toBe(true);
    expect(landed(430, 10).some((p) => inside(p, c.width, c.height))).toBe(false);
  });
});

describe('Navigator of a document with pages (A5)', () => {
  it('draws the content in the same frame a click uses', () => {
    recs.length = 0;
    const doc = movedPage1();
    const frame = navigatorFrame(doc);
    expect(frame).toEqual({ x: 500, y: 40, w: 400, h: 300 });
    const cache = fakeCanvas(220, 165) as unknown as HTMLCanvasElement;
    const done = vi.fn();
    paintDocPreview(cache, doc, done, frame);
    expect(done).toHaveBeenCalled();
    const at = landed(510, 50);
    expect(at.length).toBeGreaterThan(0);
    // World (510, 50) is 10/400 and 10/300 into the frame.
    for (const p of at) { expect(p[0]).toBeCloseTo((10 / 400) * 220); expect(p[1]).toBeCloseTo((10 / 300) * 165); }
  });
});
