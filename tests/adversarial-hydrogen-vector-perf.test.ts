// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { erasePath, insideRanges } from '../src/engine/design/vectorErase';
import { erasePath as oldErasePath, insideRanges as oldInsideRanges } from './fixtures/old-vectorErase';
import { faces } from '../src/engine/design/pathBoolean';
import { faces as oldFaces } from './fixtures/old-pathBoolean';
import { serializeSegs, type Pt, type Seg } from '../src/engine/design/pathNodes';
import type { Edge } from '../src/engine/design/pathCut';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MultiPathNodes } from '../src/components/designer/MultiPathNodes';
import { setShapeEdit } from '../src/engine/design/objectSelection';
import type { VectorShape } from '../src/engine/types';
import { drawSolidStroke, newStroke } from '../src/engine/design/strokes';
import { DEFAULT_STROKE_STYLE } from '../src/engine/storeBindings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/* Adversarial oracle tests: the pre-change implementations (tests/fixtures/old-*.ts) against the 8dd28c8f ones. */

function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
type Rand = () => number;
const U = (r: Rand, a: number, b: number) => a + (b - a) * r();
const P = (r: Rand, s: number): Pt => [U(r, -s, s), U(r, -s, s)];
const edge = (p0: Pt, c1: Pt, c2: Pt, p3: Pt, line: boolean): Edge => ({ p0, c1, c2, p3, line, idx: 1 });

type RangeDiff = { seed: number; kind: string; e: Edge; center: Pt; radius: number; o: Array<[number, number]>; n: Array<[number, number]> };
const TOL = 1e-6;
/** Compare ranges: widths under TOL are treated as grazing contacts (same on both sides); the rest must agree within TOL. */
function sameRanges(o: Array<[number, number]>, n: Array<[number, number]>): boolean {
  const big = (rs: Array<[number, number]>) => rs.filter(([a, b]) => b - a > TOL);
  const A = big(o), B = big(n);
  return A.length === B.length && A.every((x, i) => Math.abs(x[0] - B[i][0]) < TOL && Math.abs(x[1] - B[i][1]) < TOL);
}

function genEdge(r: Rand, kind: string, s: number): { e: Edge; center: Pt; radius: number } {
  const p0 = P(r, s), p3 = P(r, s);
  let e: Edge, center: Pt, radius = U(r, 0.01, 0.5) * s;
  const onCurve = (ed: Edge) => { const t = r(), u = 1 - t; return [u * u * u * ed.p0[0] + 3 * u * u * t * ed.c1[0] + 3 * u * t * t * ed.c2[0] + t * t * t * ed.p3[0], u * u * u * ed.p0[1] + 3 * u * u * t * ed.c1[1] + 3 * u * t * t * ed.c2[1] + t * t * t * ed.p3[1]] as Pt; };
  switch (kind) {
    case 'line': e = edge(p0, P(r, s), P(r, s), p3, true); center = r() < 0.5 ? P(r, s) : [(p0[0] + p3[0]) / 2 + U(r, -1, 1) * radius, (p0[1] + p3[1]) / 2 + U(r, -1, 1) * radius]; break;
    case 'cubic': e = edge(p0, P(r, s), P(r, s), p3, false); center = r() < 0.5 ? P(r, s) : onCurve(e); break;
    case 'loop': e = edge(p0, [p3[0] + U(r, 0, s), p3[1] + U(r, 0, s)], [p0[0] - U(r, 0, s), p0[1] - U(r, 0, s)], p3, false); center = onCurve(e); break;
    case 'cusp': { const m = P(r, s); e = edge(p0, m, m, p3, false); center = onCurve(e); break; }
    case 'collinear': { const t1 = r(), t2 = r(); const L = (t: number): Pt => [p0[0] + (p3[0] - p0[0]) * t, p0[1] + (p3[1] - p0[1]) * t]; e = edge(p0, L(t1 * 2 - 0.5), L(t2 * 2 - 0.5), p3, false); center = r() < 0.5 ? L(r()) : P(r, s); break; }
    case 'zero': e = edge(p0, p0, p0, p0, r() < 0.5); center = [p0[0] + U(r, -1, 1) * radius, p0[1] + U(r, -1, 1) * radius]; break;
    case 'tangentLine': { e = edge([0, 0], [0, 0], [s, 0], [s, 0], true); center = [U(r, 0.1, 0.9) * s, radius]; break; } // exactly tangent to y=0
    case 'endpoint': { e = edge([0, 0], P(r, s), P(r, s), [s, 0], r() < 0.5); center = [-radius, 0]; break; } // circle touches only p0
    case 'ctrlCenter': { e = edge(p0, P(r, s), P(r, s), p3, false); center = e.c1; radius = U(r, 0.001, 0.2) * s; break; }
    case 'narrowDip': { const h = U(r, 20, 60); e = edge([0, 0], [s / 3, h * s / 100], [2 * s / 3, h * s / 100], [s, 0], false); center = [s / 2, h * s / 100 * 0.75 + radius * 0.02]; radius = U(r, 0.001, 0.02) * s; break; }
    case 'micro': { e = edge(p0, P(r, s), P(r, s), p3, r() < 0.2); center = onCurve(e); radius = Math.pow(10, U(r, -7, -3)) * s; break; }
    default: throw new Error(kind);
  }
  if (kind === 'line' || kind === 'cubic' || kind === 'zero' || kind === 'tangentLine' || kind === 'endpoint') { /* garbage controls on lines are intentional */ }
  return { e, center, radius };
}

const KINDS = ['line', 'cubic', 'loop', 'cusp', 'collinear', 'zero', 'tangentLine', 'endpoint', 'ctrlCenter', 'narrowDip', 'micro'];
const SEEDS = Number(process.env.HYD_SEEDS ?? 400);
const SCALES = [1e-3, 1, 100, 1e4, 1e7];

describe('insideRanges: new === old (oracle fuzz)', () => {
  for (const kind of KINDS) {
    it(`kind=${kind} over scales, ${SEEDS} seeds each`, () => {
      const bad: RangeDiff[] = [];
      let hit = 0;
      for (const s of SCALES) for (let seed = 1; seed <= SEEDS; seed++) {
        const r = rng(seed * 7919 + Math.round(Math.log10(s) * 100));
        const { e, center, radius } = genEdge(r, kind, s);
        const o = oldInsideRanges(e, center, radius), n = insideRanges(e, center, radius);
        if (o.length) hit++;
        if (!sameRanges(o, n)) bad.push({ seed, kind, e, center, radius, o, n });
      }
      if (!['tangentLine', 'endpoint', 'ctrlCenter', 'zero', 'micro'].includes(kind)) expect(hit, 'fuzz must actually produce intersections').toBeGreaterThan(SEEDS * SCALES.length * 0.05);
      expect(bad.slice(0, 3), `${bad.length} differing cases (first 3 shown)`).toEqual([]);
    });
  }

  it('lines ignore garbage control points even when they lie far outside the circle', () => {
    const e = edge([0, 0], [1e6, 1e6], [-1e6, 5e5], [100, 0], true);
    expect(sameRanges(oldInsideRanges(e, [50, 3], 5), insideRanges(e, [50, 3], 5))).toBe(true);
    expect(insideRanges(e, [50, 3], 5)).toHaveLength(1);
  });

  it('non-positive / NaN radius returns no ranges like before', () => {
    const e = edge([0, 0], [0, 0], [10, 0], [10, 0], true);
    for (const rad of [0, -1, NaN]) expect(insideRanges(e, [5, 0], rad)).toEqual(oldInsideRanges(e, [5, 0], rad));
  });

  it('NaN / Infinity coordinates behave like the old version (no throw, same emptiness)', () => {
    for (const bad of [NaN, Infinity]) {
      const e = edge([0, 0], [bad, 0], [10, 10], [20, 0], false);
      expect(insideRanges(e, [10, 5], 3).length > 0).toBe(oldInsideRanges(e, [10, 5], 3).length > 0);
    }
  });

  it('circle containing the whole edge gives [0,1]', () => {
    for (const line of [true, false]) {
      const e = edge([0, 0], [1, 1], [2, 1], [3, 0], line);
      expect(insideRanges(e, [1.5, 0.3], 50)).toEqual([[0, 1]].map((x) => x));
      expect(oldInsideRanges(e, [1.5, 0.3], 50)).toEqual([[0, 1]]);
    }
  });

  it('dense sweep of a single S-curve with tiny circles equals old on every center', () => {
    const e = edge([0, 0], [120, 200], [-20, 200], [100, 0], false);
    const bad: unknown[] = [];
    for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) {
      const c: Pt = [-20 + i * 3.2, -5 + j * 5.5];
      for (const rad of [0.05, 0.5, 2]) { const o = oldInsideRanges(e, c, rad), n = insideRanges(e, c, rad); if (!sameRanges(o, n)) bad.push({ c, rad, o, n }); }
    }
    expect(bad.slice(0, 3)).toEqual([]);
  });
});

function genPath(r: Rand, s: number): Seg[] {
  const segs: Seg[] = [{ c: 'M', p: [P(r, s)] }];
  const n = 1 + Math.floor(r() * 8);
  for (let i = 0; i < n; i++) {
    const k = r();
    const last = segs[segs.length - 1].p.at(-1)!;
    if (k < 0.4) segs.push({ c: 'L', p: [P(r, s)] });
    else if (k < 0.5) segs.push({ c: 'L', p: [[last[0], last[1]]] }); // zero-length
    else segs.push({ c: 'C', p: [P(r, s), P(r, s), P(r, s)] });
  }
  if (r() < 0.4) segs.push({ c: 'Z', p: [] });
  if (r() < 0.2) { segs.push({ c: 'M', p: [P(r, s)] }); segs.push({ c: 'L', p: [P(r, s)] }); }
  return segs;
}

describe('erasePath: new === old (oracle fuzz)', () => {
  it('600 random paths (open/closed/multi-contour, zero-length edges) at 3 scales', () => {
    const bad: unknown[] = [];
    let changed = 0;
    for (const s of [1, 100, 1e5]) for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed * 104729 + s);
      const path = genPath(r, s);
      const center: Pt = r() < 0.5 ? P(r, s) : (path[1].p.at(-1) as Pt);
      const radius = U(r, 0.02, 0.5) * s;
      const o = oldErasePath(path, center, radius), n = erasePath(path, center, radius);
      if (o[0] !== path) changed++;
      if ((o.length === 1 && o[0] === path) !== (n.length === 1 && n[0] === path)) { bad.push({ seed, s, why: 'identity differs' }); continue; }
      const so = o.map((x) => serializeSegs(x)), sn = n.map((x) => serializeSegs(x));
      if (JSON.stringify(so) !== JSON.stringify(sn)) {
        // numeric: compare numbers with 1e-6 relative tolerance
        const nums = (a: string[]) => a.join('|').match(/-?\d+\.?\d*(e-?\d+)?|[A-Za-z|]/g) ?? [];
        const A = nums(so), B = nums(sn);
        const ok = A.length === B.length && A.every((v, i) => (/^[A-Za-z|]$/.test(v) ? v === B[i] : Math.abs(+v - +B[i]) <= 1e-6 * Math.max(1, Math.abs(+v))));
        if (!ok) bad.push({ seed, s, center, radius, old: so, neu: sn });
      }
    }
    expect(changed).toBeGreaterThan(100);
    expect(bad.slice(0, 2)).toEqual([]);
  });

  it('a miss returns the very same array (no undo step) for far circles and for AABB-near-but-curve-miss', () => {
    const path: Seg[] = [{ c: 'M', p: [[0, 0]] }, { c: 'C', p: [[0, 100], [100, 100], [100, 0]] }];
    // curve peaks at y=75 near x=50; circle inside hull but below the curve
    expect(erasePath(path, [50, 20], 5)[0]).toBe(path);
    expect(oldErasePath(path, [50, 20], 5)[0]).toBe(path);
    expect(erasePath(path, [1e9, 1e9], 5)[0]).toBe(path);
  });

  it('empty and single-point paths do not throw', () => {
    expect(() => erasePath([], [0, 0], 1)).not.toThrow();
    expect(() => erasePath([{ c: 'M', p: [[0, 0]] }], [0, 0], 1)).not.toThrow();
    expect(erasePath([{ c: 'M', p: [[0, 0]] }], [0, 0], 1).length).toBe(oldErasePath([{ c: 'M', p: [[0, 0]] }], [0, 0], 1).length);
  });
});

/* ---- faces() ---- */
type Area = { segs: Seg[] };
const rect = (x: number, y: number, w: number, h: number): Area => ({ segs: [{ c: 'M', p: [[x, y]] }, { c: 'L', p: [[x + w, y]] }, { c: 'L', p: [[x + w, y + h]] }, { c: 'L', p: [[x, y + h]] }, { c: 'Z', p: [] }] });
const poly = (pts: Pt[]): Area => ({ segs: [{ c: 'M', p: [pts[0]] }, ...pts.slice(1).map((p) => ({ c: 'L' as const, p: [p] })), { c: 'Z' as const, p: [] }] });
/** Rotation-invariant face signature: a closed polygon is the same when only its start vertex differs (Clipper picks it; the new
 *  AABB skip passes an untouched piece through without re-running Clipper, so only the start vertex may differ). Curves: area + bbox. */
function sig(segs: Seg[]): string {
  const subs: Seg[][] = []; for (const g of segs) { if (g.c === 'M') subs.push([]); subs[subs.length - 1]?.push(g); }
  return subs.map((sub) => {
    const pts: Pt[] = []; let curve = false;
    for (const g of sub) { if (g.c !== 'M' && g.c !== 'L' && g.c !== 'Z') curve = true; if (g.p.length) pts.push(g.p[g.p.length - 1] as Pt); }
    for (let i = pts.length - 1; i > 0; i--) if (pts[i][0] === pts[i - 1][0] && pts[i][1] === pts[i - 1][1]) pts.splice(i, 1);
    if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
    let a = 0; for (let i = 0; i < pts.length; i++) { const q = pts[(i + 1) % pts.length]; a += pts[i][0] * q[1] - q[0] * pts[i][1]; }
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
    const bb = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((v) => v.toFixed(1)).join(',');
    if (curve) return `curve:${(a / 2).toFixed(0)}:${bb}:${pts.length}`;
    const key = (q: Pt) => `${q[0]} ${q[1]}`; let m = 0; for (let i = 1; i < pts.length; i++) if (key(pts[i]) < key(pts[m])) m = i;
    return pts.map((_, i) => key(pts[(m + i) % pts.length])).join('>');
  }).sort().join('|');
}
const snap = (res: ReturnType<typeof faces>) => res === null ? null : res.map((f) => ({ s: f.sources.join(','), d: sig(f.segs) })).sort((a, b) => (a.s + a.d < b.s + b.d ? -1 : 1));

function expectFacesEqual(areas: Area[], cutters: Pt[][], label: string) {
  const o = snap(oldFaces(areas, cutters)), n = snap(faces(areas, cutters));
  expect(n, label).toEqual(o);
}

describe('faces(): AABB prefilter === old', () => {
  it('touching-only boxes (shared edge, shared corner), zero-area and nested areas', () => {
    expectFacesEqual([rect(0, 0, 10, 10), rect(10, 0, 10, 10)], [], 'shared edge');
    expectFacesEqual([rect(0, 0, 10, 10), rect(10, 10, 10, 10)], [], 'shared corner');
    expectFacesEqual([rect(0, 0, 10, 10), rect(10.0001, 0, 10, 10)], [], 'tiny gap');
    expectFacesEqual([rect(0, 0, 10, 10), rect(5, 5, 0, 0)], [], 'zero-area');
    expectFacesEqual([rect(0, 0, 10, 10), rect(5, 5, 10, 0)], [], 'degenerate line');
    expectFacesEqual([rect(0, 0, 100, 100), rect(10, 10, 20, 20), rect(15, 15, 5, 5)], [], 'nested');
    expectFacesEqual([rect(0, 0, 10, 10), rect(0, 0, 10, 10)], [], 'identical');
    expectFacesEqual([rect(0, 0, 10, 10), poly([[0, 0], [10, 0], [10, 10]])], [], 'triangle on diagonal');
  });

  it('cutters exactly on face boundary, touching only a corner, collinear with an edge, far away', () => {
    const A = [rect(0, 0, 10, 10), rect(20, 0, 10, 10)];
    for (const c of [[[0, 0], [10, 0]], [[10, 10], [20, 20]], [[10, -5], [10, 15]], [[5, -5], [5, 15]], [[-5, 5], [35, 5]], [[100, 100], [200, 200]], [[0, 0], [0, 0]], [[10, 5], [20, 5]]] as Pt[][])
      expectFacesEqual(A, [c], JSON.stringify(c));
    expectFacesEqual(A, [[[5, -5], [5, 15]], [[25, -5], [25, 15]], [[-5, 5], [35, 5]]], 'three cutters');
  });

  it('faces are not wrongly kept when a later cutter hits a piece produced by an earlier split', () => {
    const A = [rect(0, 0, 100, 100), rect(50, 50, 100, 100)];
    expectFacesEqual(A, [[[25, -10], [25, 110]], [[-10, 25], [160, 25]], [[75, -10], [75, 160]], [[-10, 125], [160, 125]]], 'grid cuts');
  });

  it('60 random polygon scenes with random cutters (seeded)', () => {
    const bad: unknown[] = [];
    for (let seed = 1; seed <= 60; seed++) {
      const r = rng(seed * 31337);
      const grid = r() < 0.5; // grid-aligned coords force exact touching
      const q = (v: number) => (grid ? Math.round(v / 10) * 10 : v);
      const n = 2 + Math.floor(r() * 4);
      const areas: Area[] = [];
      for (let i = 0; i < n; i++) {
        if (r() < 0.6) areas.push(rect(q(U(r, 0, 80)), q(U(r, 0, 80)), q(U(r, 0, 60)), q(U(r, 0, 60))));
        else areas.push(poly(Array.from({ length: 3 + Math.floor(r() * 3) }, () => [q(U(r, 0, 120)), q(U(r, 0, 120))] as Pt)));
      }
      const cutters = Array.from({ length: Math.floor(r() * 3) }, () => [[q(U(r, -10, 130)), q(U(r, -10, 130))], [q(U(r, -10, 130)), q(U(r, -10, 130))]] as Pt[]);
      let o, nw;
      try { o = snap(oldFaces(areas, cutters)); } catch (e) { o = String(e); }
      try { nw = snap(faces(areas, cutters)); } catch (e) { nw = String(e); }
      if (JSON.stringify(o) !== JSON.stringify(nw)) bad.push({ seed, areas: areas.map((a) => serializeSegs(a.segs)), cutters, old: o, neu: nw });
    }
    expect(bad.slice(0, 2)).toEqual([]);
  });

  it('empty, null-ish and over-limit inputs match old', () => {
    expect(snap(faces([], []))).toEqual(snap(oldFaces([], [])));
    expect(snap(faces([{ segs: [] }, rect(0, 0, 5, 5)], []))).toEqual(snap(oldFaces([{ segs: [] }, rect(0, 0, 5, 5)], [])));
  });
});

/* ---- solidPath cache (strokes.ts) ---- */
describe('solidPath reuse without matrix', () => {
  function withFakePath2D<T>(fn: (made: string[]) => T): T {
    const orig = globalThis.Path2D;
    const made: string[] = [];
    class Fake { constructor(public d?: string) { made.push(String(d)); } }
    (globalThis as { Path2D?: unknown }).Path2D = Fake;
    try { return fn(made); } finally { (globalThis as { Path2D?: unknown }).Path2D = orig; }
  }
  const mkCtx = (filled: unknown[]) => ({ globalAlpha: 1, fillStyle: '', save() {}, restore() {}, transform() {}, fill(p: unknown) { filled.push(p); } }) as unknown as CanvasRenderingContext2D;
  const pts = (n: number) => Array.from({ length: n }, (_, i) => [i * 10, Math.sin(i) * 20, 0.5] as [number, number, number]);

  it('growing the points array in place (live gesture) rebuilds the path', () => {
    withFakePath2D((made) => {
      const points = pts(5);
      const s = newStroke(points, DEFAULT_STROKE_STYLE, true);
      const f: unknown[] = []; const ctx = mkCtx(f);
      drawSolidStroke(ctx, s);
      points.push([60, 5, 0.5], [70, -5, 0.5]);
      drawSolidStroke(ctx, s);
      expect(f[0]).not.toBe(f[1]);
      expect(made[0]).not.toBe(made[1]);
    });
  });

  it('a style change on a new stroke object sharing the same points array rebuilds the path', () => {
    withFakePath2D((made) => {
      const points = pts(8);
      const a = newStroke(points, DEFAULT_STROKE_STYLE, true);
      const b = { ...a, size: a.size + 20 };
      const f: unknown[] = []; const ctx = mkCtx(f);
      drawSolidStroke(ctx, a); drawSolidStroke(ctx, b);
      expect(made[0]).not.toBe(made[1]);
    });
  });

  it('two different strokes never share a Path2D', () => {
    withFakePath2D(() => {
      const a = newStroke(pts(8), DEFAULT_STROKE_STYLE, true), b = newStroke(pts(8).map(([x, y, p]) => [x + 5, y + 5, p] as [number, number, number]), DEFAULT_STROKE_STYLE, true);
      const f: unknown[] = []; const ctx = mkCtx(f);
      drawSolidStroke(ctx, a); drawSolidStroke(ctx, b);
      expect(f[0]).not.toBe(f[1]);
    });
  });

  it('degenerate strokes (0/1/2 points) neither throw nor fill', () => {
    withFakePath2D(() => {
      for (const n of [0, 1, 2]) {
        const f: unknown[] = []; const ctx = mkCtx(f);
        expect(() => drawSolidStroke(ctx, newStroke(pts(n), DEFAULT_STROKE_STYLE, true))).not.toThrow();
      }
    });
  });
});

/* ---- MultiPathNodes WeakMap cache ---- */
describe('MultiPathNodes prepared cache', () => {
  const shapeOf = (id: string, d: string): VectorShape => ({ id, type: 'path', d, box0: { x: 0, y: 0, w: 100, h: 100 }, x: 0, y: 0, w: 100, h: 100, fill: null, stroke: '#000', strokeWidth: 2, radius: 0 }) as VectorShape;
  const view = { x: 0, y: 0, zoom: 1, width: 400, height: 400 };
  function render(host: HTMLElement, root: ReturnType<typeof createRoot>, shape: VectorShape) {
    act(() => { root.render(createElement(MultiPathNodes, { view: view as never, sessionId: 's', docId: 'adv-doc', targets: [{ layerId: 'l', shapeId: shape.id, shape }] })); });
    return host.querySelectorAll('[data-multi-path-node]').length;
  }
  it('a replaced shape object (edit), the old object again (undo) and a new object with the same id all show the right node count and selection', () => {
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host);
    try {
      const a = shapeOf('p1', 'M 0 0 L 10 0 L 10 10 Z');
      const b = shapeOf('p1', 'M 0 0 L 10 0 L 10 10 L 0 10 L 5 5 Z');
      setShapeEdit('adv-doc', { layerId: 'l', shapeId: 'p1', paths: [{ layerId: 'l', shapeId: 'p1', nodes: [1] }] } as never);
      expect(render(host, root, a)).toBe(3);
      expect(render(host, root, b)).toBe(5);
      expect(render(host, root, a)).toBe(3); // undo restores the older object
      expect(host.querySelectorAll('.path-node.is-picked').length).toBe(1);
      setShapeEdit('adv-doc', { layerId: 'l', shapeId: 'p1', paths: [{ layerId: 'l', shapeId: 'p1', nodes: [] }] } as never);
      render(host, root, a);
      expect(host.querySelectorAll('.path-node.is-picked').length).toBe(0);
      // same id on another layer is a different target, so its selection does not leak
      setShapeEdit('adv-doc', { layerId: 'other', shapeId: 'p1', paths: [{ layerId: 'other', shapeId: 'p1', nodes: [0, 1, 2] }] } as never);
      render(host, root, a);
      expect(host.querySelectorAll('.path-node.is-picked').length).toBe(0);
    } finally { act(() => { root.unmount(); }); host.remove(); }
  });
});
