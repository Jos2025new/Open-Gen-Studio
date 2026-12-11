// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { ClipType, EndType, FillRule, JoinType, areaPaths, booleanOp, inflatePaths, union } from 'clipper2-ts';
import type { Path64, Paths64 } from 'clipper2-ts';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { eraseArea, flatten } from '../src/engine/design/pathBoolean';
import { nodePoints, parseSegs, serializeSegs, type Pt, type Seg } from '../src/engine/design/pathNodes';
import { PathNodes } from '../src/components/designer/PathNodes';
import { setShapeEdit } from '../src/engine/design/objectSelection';
import { setNodeEditMode } from '../src/engine/design/nodeEditMode';
import type { VectorShape } from '../src/engine/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SCALE = 1000;
const toP64 = (pts: Pt[]): Path64 => pts.map((p) => ({ x: Math.round(p[0] * SCALE), y: Math.round(p[1] * SCALE) }));

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function jitterTrail(pts: Pt[], step = 2.5, jitter = 0.45, seed = 42): Pt[] {
  const rng = mulberry32(seed);
  const out: Pt[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(len / step));
    const nx = len > 1e-6 ? -dy / len : 0, ny = len > 1e-6 ? dx / len : 0;
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const j = (rng() - 0.5) * 2 * jitter;
      out.push([a[0] + dx * t + nx * j, a[1] + dy * t + ny * j]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function circleArc(cx: number, cy: number, r: number, a0: number, a1: number, steps = 40, seed = 1): Pt[] {
  const rng = mulberry32(seed);
  return Array.from({ length: steps + 1 }, (_, i): Pt => {
    const a = a0 + ((a1 - a0) * i) / steps;
    const j = (rng() - 0.5) * 0.9;
    return [cx + (r + j) * Math.cos(a), cy + (r + j) * Math.sin(a)];
  });
}

const RIGHT_CUBIC: [Pt, Pt, Pt, Pt] = [[600, 120], [600, 200], [600, 300], [560, 380]];
const BASE_SEGS: Seg[] = parseSegs([
  'M 120 40',
  'C 280 20 560 40 600 120',
  `C ${RIGHT_CUBIC[1][0]} ${RIGHT_CUBIC[1][1]} ${RIGHT_CUBIC[2][0]} ${RIGHT_CUBIC[2][1]} ${RIGHT_CUBIC[3][0]} ${RIGHT_CUBIC[3][1]}`,
  'C 520 440 200 440 80 420',
  'C 20 400 20 260 40 160',
  'C 60 80 80 45 120 40',
  'Z',
].join(' '));

const TRAILS: Pt[][] = [
  circleArc(180, 40, 70, 0.2, Math.PI - 0.2, 45, 1),
  circleArc(310, 200, 75, 0, Math.PI * 2.1, 70, 2),
  circleArc(310, 200, 45, 0, Math.PI * 2.1, 50, 3),
  jitterTrail([[20, 300], [110, 280], [170, 340], [210, 450]], 2.5, 0.45, 4),
  circleArc(100, 350, 35, 0, Math.PI * 2, 40, 5),
  jitterTrail([[240, 120], [380, 140], [420, 240], [320, 290]], 2.5, 0.45, 6),
  jitterTrail([[150, 150], [220, 220], [160, 260], [250, 310]], 2.5, 0.45, 7),
  circleArc(200, 190, 28, 0, Math.PI * 1.8, 35, 8),
  jitterTrail([[390, 90], [440, 160], [410, 290], [450, 360]], 2.5, 0.45, 9),
  circleArc(380, 340, 40, 0.3, Math.PI * 1.9, 45, 10),
  jitterTrail([[70, 180], [130, 190], [140, 250], [90, 270]], 2.5, 0.45, 11),
  jitterTrail([[260, 350], [340, 370], [310, 430]], 2.5, 0.45, 12),
  circleArc(260, 100, 30, 0, Math.PI * 1.7, 35, 13),
  jitterTrail([[120, 110], [200, 130], [280, 110], [340, 150]], 2.5, 0.45, 14),
  jitterTrail([[180, 380], [260, 340], [340, 390], [410, 360]], 2.5, 0.45, 15),
];

function segStats(segs: Seg[]) {
  let lCount = 0, cCount = 0, micro = 0, nonFinite = 0;
  let cur: Pt = [0, 0];
  let intactRight = false;
  for (const s of segs) {
    for (const p of s.p) if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) nonFinite++;
    if (s.c === 'M') { cur = s.p[0]; continue; }
    if (s.c === 'Z') continue;
    if (s.c === 'L') {
      lCount++;
      const end = s.p[0];
      if (Math.hypot(end[0] - cur[0], end[1] - cur[1]) < 0.5) micro++;
      cur = end;
    } else if (s.c === 'C') {
      cCount++;
      const [c1, c2, end] = s.p;
      if (Math.hypot(end[0] - cur[0], end[1] - cur[1]) < 0.5) micro++;
      const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (dist(cur, RIGHT_CUBIC[0]) < 1e-2 && dist(c1, RIGHT_CUBIC[1]) < 1e-2 && dist(c2, RIGHT_CUBIC[2]) < 1e-2 && dist(end, RIGHT_CUBIC[3]) < 1e-2) {
        intactRight = true;
      }
      cur = end;
    }
  }
  const nodes = nodePoints(segs).filter((p) => p.kind === 'node').length;
  return { totalSegs: lCount + cCount, lCount, cCount, nodes, micro, nonFinite, dLen: serializeSegs(segs).length, intactRight };
}

function exactBand(trail: Pt[], radius: number): Paths64 {
  return inflatePaths([toP64(trail)], radius * SCALE, JoinType.Round, EndType.Round, 2, 0.05 * SCALE);
}

function toPolys(segs: Seg[], rule: FillRule = FillRule.NonZero): Paths64 {
  const ps = flatten(segs, 0.1).filter((s) => s.points.length >= 3).map((s) => toP64(s.points));
  return ps.length ? union(ps, rule) : [];
}

function perimeter(ps: Paths64): number {
  let p = 0;
  for (const loop of ps) {
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i], b = loop[(i + 1) % loop.length];
      p += Math.hypot((b.x - a.x) / SCALE, (b.y - a.y) / SCALE);
    }
  }
  return p;
}

describe('eraser fidelity and performance', () => {
  it('preserves untouched outer curves exactly and avoids node explosion across 15 jittery strokes', () => {
    const RADIUS = 10;
    let curSegs: Seg[] = BASE_SEGS;
    let refPolys: Paths64 = toPolys(BASE_SEGS);
    for (let i = 0; i < TRAILS.length; i++) {
      const trail = TRAILS[i];
      const pieces = eraseArea({ segs: curSegs, fillRule: 'nonzero' }, trail, RADIUS);
      curSegs = pieces.flat();
      refPolys = booleanOp(ClipType.Difference, refPolys, exactBand(trail, RADIUS), FillRule.NonZero);

      if (i === 0) {
        const st = segStats(curSegs);
        expect(st.intactRight).toBe(true);
        expect(st.totalSegs).toBeLessThan(35);
      }
      if (i === 4) {
        const st = segStats(curSegs);
        expect(st.intactRight).toBe(true);
        expect(st.totalSegs).toBeLessThan(180);
      }
    }

    const final = segStats(curSegs);
    const curPolys = toPolys(curSegs);
    const xorPolys = booleanOp(ClipType.Xor, refPolys, curPolys, FillRule.NonZero);
    const refArea = Math.abs(areaPaths(refPolys)) / (SCALE * SCALE);
    const curArea = Math.abs(areaPaths(curPolys)) / (SCALE * SCALE);
    const xorErrPx = (Math.abs(areaPaths(xorPolys)) / (SCALE * SCALE)) / Math.max(1, perimeter(refPolys));
    const areaDiffPct = Math.abs(refArea - curArea) / Math.max(1, refArea) * 100;

    expect(final.nonFinite).toBe(0);
    expect(final.totalSegs).toBeLessThan(500);
    expect(final.dLen).toBeLessThan(16000);
    expect(final.micro).toBeLessThanOrEqual(5);
    expect(xorErrPx).toBeLessThan(0.35);
    expect(areaDiffPct).toBeLessThan(0.25);
  });

  it('preserves holes cleanly under both nonzero and evenodd fill rules', () => {
    // Two same-winding concentric squares: evenodd treats the inner as a hole, nonzero fills both
    const ring = parseSegs('M 0 0 L 200 0 L 200 200 L 0 200 Z M 60 60 L 140 60 L 140 140 L 60 140 Z');
    const trail = jitterTrail([[0, 100], [70, 100]], 3, 0.2, 7);
    const eo = eraseArea({ segs: ring, fillRule: 'evenodd' }, trail, 8).flat();
    const nz = eraseArea({ segs: ring, fillRule: 'nonzero' }, trail, 8).flat();
    const eoArea = Math.abs(areaPaths(toPolys(eo, FillRule.EvenOdd))) / (SCALE * SCALE);
    const nzArea = Math.abs(areaPaths(toPolys(nz, FillRule.NonZero))) / (SCALE * SCALE);
    // Even-odd has the 80x80=6400 inner hole removed, nonzero does not
    expect(nzArea - eoArea).toBeGreaterThan(5500);
    expect(nzArea - eoArea).toBeLessThan(6800);
  });

  it('does not delete untouched small pieces inside a diagonal stroke bbox and stays accurate at small radii', () => {
    // Big square at top-left + tiny 1.5x1.5 dot at (100, 10); diagonal stroke goes from (0, 100) to (120, 100) with radius 25 (bbox covers dot, band misses dot)
    const shape = parseSegs('M 0 0 L 40 0 L 40 120 L 0 120 Z M 100 10 L 101.5 10 L 101.5 11.5 L 100 11.5 Z');
    const out = eraseArea({ segs: shape, fillRule: 'nonzero' }, [[0, 100], [120, 0]], 25);
    // Re-check with diagonal whose bbox covers (100, 10) while staying > 40 px away from it:
    const out2 = eraseArea({ segs: shape, fillRule: 'nonzero' }, [[0, 0], [120, 120]], 25);
    const areas = out2.map((p) => Math.abs(areaPaths(toPolys(p))) / (SCALE * SCALE));
    expect(out.length).toBeGreaterThanOrEqual(1);
    expect(areas.some((a) => a > 2 && a < 2.5)).toBe(true); // 1.5 * 1.5 = 2.25 px² dot preserved

    // High-zoom small radius (radius = 1 px) along a curved arc should not collapse to a straight line
    const big = parseSegs('M 0 0 L 50 0 L 50 50 L 0 50 Z');
    const arc = Array.from({ length: 21 }, (_, i): Pt => {
      const a = (Math.PI * i) / 20;
      return [25 + 6 * Math.cos(a), 25 + 6 * Math.sin(a)];
    });
    const res = eraseArea({ segs: big, fillRule: 'nonzero' }, arc, 1).flat();
    const ref = booleanOp(ClipType.Difference, toPolys(big), exactBand(arc, 1), FillRule.NonZero);
    const xor = booleanOp(ClipType.Xor, ref, toPolys(res), FillRule.NonZero);
    const errPx = (Math.abs(areaPaths(xor)) / (SCALE * SCALE)) / Math.max(1, perimeter(ref));
    expect(errPx).toBeLessThan(0.15);
  });

  it('PathNodes hides node/handle DOM in erase and cut modes and renders fast in move mode', () => {
    let curSegs: Seg[] = BASE_SEGS;
    for (const trail of TRAILS) curSegs = eraseArea({ segs: curSegs, fillRule: 'nonzero' }, trail, 10).flat();
    const shape: VectorShape = {
      id: 's1', type: 'path', d: serializeSegs(curSegs), box0: { x: 0, y: 0, w: 620, h: 460 },
      x: 0, y: 0, w: 620, h: 460, fill: '#4de0b5', stroke: '#5c4de0', strokeWidth: 4, radius: 0,
    } as VectorShape;
    const baseView = { x: 0, y: 0, zoom: 1, width: 1200, height: 800 };
    setShapeEdit('bench-doc', { layerId: 'l1', shapeId: 's1', nodes: [] } as never);

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      for (const mode of ['erase', 'cut', 'move'] as const) {
        act(() => { setNodeEditMode(mode); });
        for (let k = 0; k < 20; k++) {
          act(() => {
            root.render(createElement(PathNodes, { view: { ...baseView, x: k } as never, sessionId: 's', docId: 'bench-doc', layerId: 'l1', shape }));
          });
        }
        const domNodes = host.querySelectorAll('[data-node]').length;
        const domHandles = host.querySelectorAll('[data-handle]').length;
        const segHits = host.querySelectorAll('.segment-hit').length;
        const outlines = host.querySelectorAll('.path-outline').length;
        expect(outlines).toBe(1);
        if (mode === 'erase' || mode === 'cut') {
          expect(domNodes).toBe(0);
          expect(domHandles).toBe(0);
          expect(segHits).toBe(0);
        } else {
          expect(domNodes).toBeGreaterThan(100);
          expect(segHits).toBe(1);
        }
      }
    } finally {
      act(() => { root.unmount(); });
      host.remove();
      setNodeEditMode('move');
    }
  });
});
