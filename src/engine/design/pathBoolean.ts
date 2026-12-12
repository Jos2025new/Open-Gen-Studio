import { ClipType, EndType, FillRule, JoinType, PointInPolygonResult, PolyTree64, area as pathArea, areaPaths, booleanOpWithPolyTree, inflatePaths, pointInPolygon, union } from 'clipper2-ts';
import type { Path64, Paths64 } from 'clipper2-ts';
import { fitSubpaths } from './curveFit';
import { Tagger, edgePairs, edgeRelation, orientation, runPaths, runTree } from './exactRebuild';
import type { Pt, Seg } from './pathNodes';

/*
 * Boolean operations on filled areas (union, difference, intersection, xor), eraser bands, knife cuts and the planar
 * arrangement a Shape Builder needs. Everything is in page coordinates and none of it throws: degenerate input gives
 * [] (or the input itself when "nothing happened" is the honest answer; each function says which).
 *
 * Pipeline: flatten the curves (adaptive, flatness <= tol) -> Clipper2 (integer grid, SCALE units per px, so results are
 * exact and never leave hairline gaps) -> PolyTree (outer + holes) -> cubic refit (curveFit.ts) -> a few curves again.
 * Structure ideas (thin-strip knife, band eraser, incremental overlay for faces, tidy after boolean) follow vectorcraft
 * (crates/pathops/src/pathfinder.rs, planar/shape_builder.rs, crates/engine/src/cmd/draw2/cut.rs; MIT OR Apache-2.0).
 * Clipper2 (Angus Johnson, BSL-1.0) via the clipper2-ts package.
 */

export type Area = { segs: Seg[]; fillRule?: 'nonzero' | 'evenodd' };
export interface BooleanOptions { /** Flatten tolerance in px. Default 0.1. */ tol?: number; /** Refit tolerance in px. Default 0.25. */ fitTol?: number; /** Knife only: space left between the pieces in px (0 = they touch). */ gap?: number }
type Op = 'union' | 'difference' | 'intersection' | 'xor';
type Comp = Paths64; // [outer, ...holes]; outer has positive area, holes negative

const SCALE = 1000;
const CT: Record<Op, ClipType> = { union: ClipType.Union, difference: ClipType.Difference, intersection: ClipType.Intersection, xor: ClipType.Xor };
const NZ = FillRule.NonZero;
/** Components with an outer smaller than SLIVER * tol^2 (px^2) are noise from the grid, not shapes. */
const SLIVER = 4;
/** Knife strip width (px) and the closing distance mergeFaces uses to bridge it. */
const KNIFE_W = 0.05;
/** Faces and merges drop pieces thinner than this (px): width ~ 2*area/perimeter, so a long hairline strip goes even when its area is not tiny. */
const THIN_W = 0.5;
const thinMin = THIN_W * SCALE;
const perimeter = (p: Path64) => { let l = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; l += Math.hypot(a.x - b.x, a.y - b.y); } return l; };
export const MAX_FACE_AREAS = 64;
const MAX_FACE_VERTS = 20000;
const MAX_FACES = 400;

// ---------------------------------------------------------------- flatten

/** Curves to polylines: adaptive subdivision, every point of the curve within `tol` of the result. Open and closed subpaths. */
export function flatten(segs: Seg[], tol: number): Array<{ points: Pt[]; closed: boolean }> {
  const out: Array<{ points: Pt[]; closed: boolean }> = [];
  try {
    const t = Number.isFinite(tol) && tol > 0 ? tol : 0.1;
    let cur: Pt[] = [];
    let start: Pt | null = null;
    const flush = (closed: boolean) => {
      if (closed && cur.length > 1) { const a = cur[0], b = cur[cur.length - 1]; if (a[0] === b[0] && a[1] === b[1]) cur.pop(); }
      if (cur.length > 1 || (cur.length === 1 && closed)) out.push({ points: cur, closed });
      cur = [];
    };
    for (const s of segs ?? []) {
      if (s.c === 'M') { flush(false); const p = s.p[0]; if (!p) continue; start = p; cur = [p]; }
      else if (s.c === 'Z') { flush(true); if (start) cur = [start]; }
      else if (s.c === 'L') { if (!cur.length && start) cur = [start]; for (const p of s.p) cur.push(p); }
      else if (s.c === 'C') {
        if (!cur.length && start) cur = [start];
        const p0 = cur[cur.length - 1];
        if (!p0 || s.p.length < 3) continue;
        cubic(p0, s.p[0], s.p[1], s.p[2], t, 0, cur);
      }
    }
    if (cur.length > 1) flush(false);
  } catch { /* never throw */ }
  return out.map((s) => ({ points: s.points.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])), closed: s.closed }));
}

function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, tol: number, depth: number, out: Pt[]): void {
  const dx = p3[0] - p0[0], dy = p3[1] - p0[1], l = Math.hypot(dx, dy);
  const d = (p: Pt) => (l < 1e-9 ? Math.hypot(p[0] - p0[0], p[1] - p0[1]) : Math.abs((p[0] - p0[0]) * dy - (p[1] - p0[1]) * dx) / l);
  if (depth >= 14 || 0.75 * Math.max(d(p1), d(p2)) <= tol) { out.push(p3); return; }
  const m = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const a = m(p0, p1), b = m(p1, p2), c = m(p2, p3), ab = m(a, b), bc = m(b, c), mid = m(ab, bc);
  cubic(p0, a, ab, mid, tol, depth + 1, out);
  cubic(mid, bc, c, p3, tol, depth + 1, out);
}

// ---------------------------------------------------------------- Clipper plumbing

const toP64 = (pts: Pt[]): Path64 => pts.map((p) => ({ x: Math.round(p[0] * SCALE), y: Math.round(p[1] * SCALE) }));
const fromP64 = (p: Path64): Pt[] => p.map((q) => [q.x / SCALE, q.y / SCALE]);
const rule = (a: Area) => (a.fillRule === 'evenodd' ? FillRule.EvenOdd : NZ);
const minArea = (tol: number) => SLIVER * tol * tol * SCALE * SCALE;

/** An Area as clean non-overlapping polygons (its own fill rule resolved). */
function normalize(a: Area, tol: number, tg?: Tagger): Paths64 {
  const paths = tg ? tg.tag(a?.segs ?? [], tol) : flatten(a?.segs ?? [], tol).filter((s) => s.points.length >= 3).map((s) => toP64(s.points));
  return paths.length ? (tg ? runPaths(tg, ClipType.Union, paths, [], rule(a)) : union(paths, rule(a))) : [];
}
const normalizeAll = (areas: Area[], tol: number, tg?: Tagger): Paths64 => {
  const ps = (areas ?? []).flatMap((a) => normalize(a, tol, tg));
  return ps.length > 1 ? (tg ? runPaths(tg, ClipType.Union, ps, [], NZ) : union(ps, NZ)) : ps;
};

/** Connected pieces of a PolyTree: each outer with its holes; islands inside holes are pieces of their own. */
function components(tree: PolyTree64, min: number, thin = false): Comp[] {
  const out: Comp[] = [];
  const walk = (node: PolyTree64 | ReturnType<PolyTree64['child']>) => {
    for (let i = 0; i < node.count; i++) {
      const c = node.child(i);
      if (c.isHole) { walk(c); continue; }
      const outer = c.poly;
      if (!outer || outer.length < 3) { walk(c); continue; }
      const big = Math.abs(pathArea(outer)) >= min && (!thin || (2 * Math.abs(pathArea(outer))) / (perimeter(outer) || 1) >= thinMin);
      const comp: Comp = [pathArea(outer) < 0 ? [...outer].reverse() : outer];
      for (let j = 0; j < c.count; j++) {
        const h = c.child(j), hp = h.poly;
        if (hp && hp.length >= 3 && Math.abs(pathArea(hp)) >= min) comp.push(pathArea(hp) > 0 ? [...hp].reverse() : hp);
        walk(h);
      }
      if (big) out.push(comp);
    }
  };
  walk(tree);
  return out;
}

function pieces(op: Op, subject: Paths64, clip: Paths64, min: number, tg?: Tagger, thin = false): Comp[] {
  if (!subject.length && !clip.length) return [];
  if (tg) return components(runTree(tg, CT[op], subject, clip, NZ), min, thin);
  const tree = new PolyTree64();
  booleanOpWithPolyTree(CT[op], subject.length ? subject : null, clip.length ? clip : null, tree, NZ);
  return components(tree, min, thin);
}

/** Refit a piece: outer + holes -> a few cubics (lines where it is straight). */
function fitComp(c: Comp, fitTol: number, snap?: (p: Pt) => Pt, tg?: Tagger): Seg[] {
  if (tg) return c.flatMap((loop) => tg.rebuild(loop, fitTol));
  return fitSubpaths(c.map((p) => ({ points: weld(snap ? fromP64(p).map(snap) : fromP64(p), fitTol * 2), closed: true })), { tolerance: fitTol });
}

/** Welds runs of points closer than `d` into one (the knife strip and its regrowth leave 2–3 points a hair apart at each cut end: one node, not three). */
function weld(pts: Pt[], d: number): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) { const q = out[out.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > d) out.push(p); }
  while (out.length > 3 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= d) out.pop();
  return out.length >= 3 ? out : pts;
}
/** The polygons as plain M/L/Z (no refit): exact, for thin strips and faces. */
function rawSegs(ps: Paths64): Seg[] {
  const out: Seg[] = [];
  for (const p of ps) {
    if (p.length < 3) continue;
    const pts = fromP64(p);
    out.push({ c: 'M', p: [pts[0]] }, ...pts.slice(1).map((q): Seg => ({ c: 'L', p: [q] })), { c: 'Z', p: [] });
  }
  return out;
}

const opts = (o?: BooleanOptions) => ({ tol: o?.tol && o.tol > 0 ? o.tol : 0.1, fitTol: o?.fitTol && o.fitTol > 0 ? o.fitTol : 0.25 });

// ---------------------------------------------------------------- boolean

/**
 * Union / difference / intersection / xor of two sets of areas (each set is first united, each Area with its own fill
 * rule). Holes survive (outer positive, hole negative orientation, so both fill rules paint them right). The result is
 * refitted to a few cubics and slivers are dropped. Degenerate input never throws: empty operands behave as the empty set.
 */
export function booleanOp(op: Op, subjects: Area[], clips: Area[], o?: BooleanOptions): Seg[] {
  try {
    const { tol, fitTol } = opts(o), tg = new Tagger(SCALE);
    const comps = pieces(op, normalizeAll(subjects, tol, tg), normalizeAll(clips, tol, tg), minArea(tol), tg);
    return comps.flatMap((c) => fitComp(c, fitTol, undefined, tg));
  } catch { return []; }
}

// ---------------------------------------------------------------- existing components (no refit)

type Box = [number, number, number, number];
/** A connected piece as it stands: its polygons for Clipper and, when the shape's own subpaths can be told apart, its original segs (reused as they are, so untouched pieces never drift). */
interface Part { comp: Comp; box: Box; segs?: Seg[] }
const boundsOf = (ps: Paths64): Box => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of ps) for (const q of p) { if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x; if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y; }
  return [x0, y0, x1, y1];
};
const hits = (a: Box, b: Box, m = SCALE) => a[0] <= b[2] + m && b[0] <= a[2] + m && a[1] <= b[3] + m && b[1] <= a[3] + m;
const inside = (a: Box, b: Box, m = 2) => a[0] >= b[0] - m && a[1] >= b[1] - m && a[2] <= b[2] + m && a[3] <= b[3] + m;

/**
 * The shape split into its existing components (outer + holes) by containment, keeping each one's original segs.
 * Pieces that merely touch (the two halves of a cut) stay separate; only if the nesting is not clean (overlapping
 * subpaths, a same-direction subpath inside a nonzero outer) does it fall back to uniting. Tiny pieces are kept:
 * only results of an operation are filtered.
 */
function partsOf(area: Area, tol: number): Part[] {
  const groups: Array<{ segs: Seg[]; path: Path64; box: Box; size: number; up: Group[]; parent?: Group }> = [];
  type Group = (typeof groups)[number];
  let cur: Seg[] = [];
  const push = () => { if (cur.length) { const f = flatten(cur, tol).find((x) => x.points.length >= 3); if (f) { const path = toP64(f.points), size = pathArea(path); if (size !== 0) groups.push({ segs: cur, path, box: boundsOf([path]), size, up: [] }); } } cur = []; };
  for (const g of area?.segs ?? []) { if (g.c === 'M') push(); cur.push(g); }
  push();
  if (!groups.length) return [];
  const evenOdd = area.fillRule === 'evenodd';
  let clean = groups.every((g) => g.size !== 0);
  for (const g of groups) for (const c of groups) {
    if (c === g || Math.abs(c.size) <= Math.abs(g.size) || !inside(g.box, c.box)) continue;
    const probe = g.path.length > 64 ? g.path.filter((_, i) => i % Math.ceil(g.path.length / 64) === 0) : g.path;
    if (probe.every((q) => pointInPolygon(q, c.path) !== PointInPolygonResult.IsOutside)) g.up.push(c);
  }
  for (const g of groups) {
    g.up.sort((a, b) => Math.abs(a.size) - Math.abs(b.size));
    g.parent = g.up[0];
    // under nonzero each nesting level winds against the one around it (and a negative top-level loop is a detached hole, not a solid outer)
    if (clean && !evenOdd && g.up.length === 0 && g.size < 0) clean = false;
    if (clean && g.parent && !evenOdd && Math.sign(g.size) === Math.sign(g.parent.size)) clean = false;
    if (clean && g.up.length > 1 && g.parent && g.up.length !== g.parent.up.length + 1) clean = false;
  }
  if (!clean) return partsByUnion(groups, area, tol);
  const outers = groups.filter((g) => g.up.length % 2 === 0);
  return outers.map((o): Part => {
    const holes = groups.filter((g) => g.parent === o && g.up.length % 2 === 1);
    const orient = (g: Group, positive: boolean) => ((g.size > 0) === positive ? g.path : [...g.path].reverse());
    const comp: Comp = [orient(o, true), ...holes.map((h) => orient(h, false))];
    return { comp, box: o.box, segs: [o, ...holes].flatMap((g) => g.segs) };
  });
}
/** The union fallback: components of the united area; each subpath goes to the smallest component whose box holds it (per-part original segs kept when exact). */
function partsByUnion(groups: Array<{ segs: Seg[]; path: Path64 }>, area: Area, tol: number): Part[] {
  const parts: Part[] = pieces('union', union(groups.map((g) => g.path), rule(area)), [], minArea(tol)).map((comp) => ({ comp, box: boundsOf([comp[0]]) }));
  const own: Array<Array<{ segs: Seg[]; path: Path64 }>> = parts.map(() => []);
  for (const g of groups) {
    const gb = boundsOf([g.path]);
    let best = -1, bestSize = Infinity;
    parts.forEach((p, i) => { const size = (p.box[2] - p.box[0]) * (p.box[3] - p.box[1]); if (inside(gb, p.box, SCALE) && size < bestSize) { best = i; bestSize = size; } });
    if (best >= 0) own[best].push(g);
  }
  parts.forEach((p, i) => {
    if (!own[i].length) return;
    const partA = Math.abs(areaPaths(p.comp));
    const ownA = Math.abs(areaPaths(union(own[i].map((g) => g.path), rule(area))));
    if (Math.abs(partA - ownA) <= 2 * SCALE * SCALE) p.segs = own[i].flatMap((g) => g.segs);
  });
  return parts;
}
const partSegs = (p: Part, fitTol: number): Seg[] => p.segs ?? fitComp(p.comp, fitTol);

/** Connected filled pieces of a shape (outer contour + the holes inside it), each with its own segs as they were (no flatten/refit drift). Even-odd by default: holes are holes. */
export function splitComponents(segs: Seg[], fillRule: 'nonzero' | 'evenodd' = 'evenodd'): Seg[][] {
  try { return partsOf({ segs, fillRule }, 0.1).map((p) => partSegs(p, 0.25)); } catch { return []; }
}

// ---------------------------------------------------------------- fix overlaps

/**
 * True when two edges of the polylines properly cross, or when a contour touches itself (a vertex on one of its own
 * edges, a pinch, a collinear overlap). Bounded: too big counts as "yes".
 */
function hasCrossing(paths: Path64[]): boolean {
  return edgePairs(paths, (u, v) => { const r = edgeRelation(u, v); return r === 'cross' || (r === 'touch' && u.ci === v.ci); }) !== 'done';
}
const FILL_MAX_EDGES = 8000;

/**
 * Fill: contours that cross each other are one outline drawn in pieces, so each group is turned the way its largest
 * contour goes (they add, the overlap fills). A contour that crosses no other keeps its direction: a ring's hole stays.
 */
function alignCrossing(paths: Path64[]): Path64[] {
  const up = paths.map((_, i) => i), root = (i: number): number => (up[i] === i ? i : (up[i] = root(up[i])));
  const r = edgePairs(paths, (u, v) => { if (u.ci !== v.ci && edgeRelation(u, v) === 'cross') up[root(u.ci)] = root(v.ci); });
  if (r !== 'done') return paths;
  const big = new Map<number, number>();
  paths.forEach((p, i) => { const g = root(i), b = big.get(g); if (b === undefined || Math.abs(pathArea(p)) > Math.abs(pathArea(paths[b]))) big.set(g, i); });
  return paths.map((p, i) => (Math.sign(pathArea(p)) === Math.sign(pathArea(paths[big.get(root(i))!])) ? p : [...p].reverse()));
}

/**
 * Resolves self-crossings. 'fill' (default): each contour fills everything it encloses, so a part folded back over the
 * original is straightened, it adds instead of cancelling. 'cut': nonzero winding, the folded lobes fill but where the
 * fold overlaps the original (+1 and -1) the overlap stays empty. In both, a hole made by a separate contour drawn the
 * other way (a ring) stays a hole while it crosses nothing; in 'fill' contours that cross each other are aligned and add. Curves are kept exactly (exactRebuild.ts): the only new nodes are the crossings.
 * Returns `area.segs` itself when nothing crosses (callers skip the undo step) and on any failure.
 */
export function fixOverlaps(area: Area, o?: BooleanOptions, mode: 'fill' | 'cut' = 'fill'): Seg[] {
  try {
    const { tol, fitTol } = opts(o), tg = new Tagger(SCALE);
    const paths = tg.tag(area?.segs ?? [], tol);
    if (!paths.length || !hasCrossing(paths)) return area.segs;
    let filled = paths;
    if (mode === 'fill' && paths.reduce((n, p) => n + p.length, 0) > FILL_MAX_EDGES) mode = 'cut'; // too big to search every face: winding semantics
    if (mode === 'fill') {
      const aligned = alignCrossing(paths);
      // Each contour is cut at its crossings into the faces it encloses (the cancelled overlap among them); every face adds,
      // oriented as the contour was drawn (a flipped lobe stops cancelling). The contours then combine nonzero, so a ring drawn as two opposite contours keeps its hole.
      filled = aligned.flatMap((p) => {
        if (!hasCrossing([p])) return [p]; // no crossing of its own: nothing to cut
        const parts = tg.faces(p);
        if (!parts) return [p];
        const sign = orientation(p, parts, aligned.filter((o) => o !== p));
        return parts.filter((q) => Math.abs(pathArea(q)) >= minArea(tol)).map((q) => (sign > 0 ? q : [...q].reverse()));
      });
    }
    const comps = pieces('union', filled, [], minArea(tol), tg);
    if (!comps.length) return area.segs;
    return comps.flatMap((c) => fitComp(c, fitTol, undefined, tg));
  } catch { return area?.segs ?? []; }
}

// ---------------------------------------------------------------- eraser and knife

/** Ramer-Douglas-Peucker simplification for noisy pointer trails before inflating an eraser band. */
function rdp(pts: Pt[], eps: number): Pt[] {
  if (pts.length <= 2 || !(eps > 0)) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, pts.length - 1]];
  const eps2 = eps * eps;
  while (stack.length) {
    const [a, b] = stack.pop()!;
    if (b - a <= 1) continue;
    const ax = pts[a][0], ay = pts[a][1], dx = pts[b][0] - ax, dy = pts[b][1] - ay, l2 = dx * dx + dy * dy;
    let best = -1, bestD2 = eps2;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0] - ax, py = pts[i][1] - ay;
      let d2: number;
      if (l2 > 1e-12) {
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / l2));
        const rx = px - t * dx, ry = py - t * dy;
        d2 = rx * rx + ry * ry;
      } else d2 = px * px + py * py;
      if (d2 > bestD2) { bestD2 = d2; best = i; }
    }
    if (best >= 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Polygons of the swept band (round caps and joins). A single point (or a stationary trail) is a circle. */
function bandPaths(trail: Pt[], radius: number): Paths64 {
  const pts = (trail ?? []).filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (!pts.length || !(radius > 0) || !Number.isFinite(radius)) return [];
  const dedup = pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);
  const arcTol = Math.min(radius / 2, Math.max(0.05, Math.min(radius * 0.02, 0.8)));
  if (dedup.length === 1) {
    const [cx, cy] = dedup[0];
    const n = Math.max(12, Math.min(128, Math.ceil(Math.PI / Math.acos(1 - arcTol / radius))));
    return [toP64(Array.from({ length: n }, (_, i): Pt => [cx + radius * Math.cos((2 * Math.PI * i) / n), cy + radius * Math.sin((2 * Math.PI * i) / n)]))];
  }
  const simp = rdp(dedup, Math.min(2, radius * 0.05));
  return inflatePaths([toP64(simp)], radius * SCALE, JoinType.Round, EndType.Round, 2, arcTol * SCALE);
}

/** The area swept by a round brush of `radius` along `trail`, as closed curves. One point -> a circle; bad input -> []. */
export function eraseBand(trail: Pt[], radius: number): Seg[] {
  try { return pieces('union', bandPaths(trail, radius), [], 0).flatMap((c) => fitComp(c, 0.1)); } catch { return []; }
}

/** A hairline strip (default 0.05 px wide, flat ends) along a polyline, as exact M/L/Z polygons. Fewer than 2 distinct points -> []. */
export function knifeStrip(line: Pt[], width = KNIFE_W): Seg[] {
  try { return rawSegs(stripPaths(line, width)); } catch { return []; }
}
function stripPaths(line: Pt[], width = KNIFE_W): Paths64 {
  const pts = (line ?? []).filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  const dedup = pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);
  if (dedup.length < 2) return [];
  const w = Number.isFinite(width) && width > 0 ? width : KNIFE_W;
  return inflatePaths([toP64(dedup)], Math.max(1, (w / 2) * SCALE), JoinType.Round, EndType.Butt, 2, 0.02 * SCALE);
}

/**
 * The area minus the brush trail, split into connected pieces (a band across a shape gives 2 pieces; rubbing only
 * inside gives 1 piece with a hole). Only components the band can reach are recomputed; the others keep their original
 * segs. Nothing touched -> [area.segs] (same reference); everything erased -> [].
 */
export function eraseArea(area: Area, trail: Pt[], radius: number, o?: BooleanOptions): Seg[][] {
  try {
    const { tol, fitTol } = opts(o);
    const band = bandPaths(trail, radius), parts = partsOf(area, tol);
    if (!parts.length || !band.length) return [area?.segs ?? []];
    const bb = boundsOf(band), min = minArea(tol);
    const eraseFitTol = Math.max(fitTol, Math.min(radius * 0.04, 0.8));
    const eraseMin = minArea(eraseFitTol);
    let changed = false;
    const out = parts.flatMap((p) => {
      if (!hits(p.box, bb)) return [partSegs(p, fitTol)];
      const tg = p.segs ? new Tagger(SCALE) : undefined;
      const subj = tg ? runPaths(tg, ClipType.Union, tg.tag(p.segs!, tol), [], rule(area)) : p.comp;
      const partMin = Math.max(min, Math.min(eraseMin, Math.abs(areaPaths(p.comp)) * 0.5));
      const comps = pieces('difference', subj, band, partMin, tg);
      if (comps.length === 1 && Math.abs(Math.abs(areaPaths(p.comp)) - Math.abs(areaPaths(comps[0]))) < 1) return [partSegs(p, fitTol)];
      changed = true;
      return comps.map((c) => fitComp(c, eraseFitTol, undefined, tg));
    });
    return changed ? out : [area.segs];
  } catch { return [area?.segs ?? []]; }
}

/**
 * Divide the area along a polyline. Returns the closed filled pieces (>= 2). If the line does not go through the
 * shape (a miss, or only a notch from the edge) it returns [area.segs], the same reference, so callers can detect it.
 * Pieces can be cut again: call it on each piece. The cut leaves a 0.05 px strip empty; each new piece then grows half
 * of it back toward the cut, so neighbours touch exactly (no anti-aliasing hairline). Components the line does not
 * divide keep their original segs.
 */
export function knifeArea(area: Area, line: Pt[], o?: BooleanOptions): Seg[][] {
  try {
    const { tol, fitTol } = opts(o);
    const gap = Math.max(0, o?.gap ?? 0), strip = stripPaths(line, gap > 0 ? gap : KNIFE_W), parts = partsOf(area, tol);
    if (!parts.length || !strip.length) return [area?.segs ?? []];
    const sb = boundsOf(strip), min = minArea(tol);
    let cut = false;
    const out = parts.flatMap((p) => {
      if (!hits(p.box, sb)) return [partSegs(p, fitTol)];
      const comps = pieces('difference', p.comp, strip, min);
      if (comps.length < 2) return [partSegs(p, fitTol)];
      cut = true;
      return comps.map((c) => fitComp(c, fitTol, gap > 0 ? undefined : onLine(line)));
    });
    return cut ? out : [area.segs];
  } catch { return [area?.segs ?? []]; }
}

/** Points on the edge of the knife strip move onto the knife line itself: neighbours share that edge exactly (no hairline) and each cut end welds into one node. */
function onLine(line: Pt[]): (p: Pt) => Pt {
  const reach = KNIFE_W;
  return (p) => {
    let best: Pt = p, bd = reach;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
      const q: Pt = [a[0] + t * dx, a[1] + t * dy], d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (d <= bd) { bd = d; best = q; }
    }
    return best;
  };
}

// ---------------------------------------------------------------- faces (Shape Builder)

const facePolys = new WeakMap<Seg[], Paths64>();

/**
 * Planar arrangement of the areas: every region that is covered by the same set of areas, as connected faces with
 * the indices of the areas ("sources") that cover them. Open-path `cutters` divide faces they cross completely.
 * Incremental overlay: faces = [A0]; for each next B every face f becomes f∩B (+B) and f−B, plus B − union(previous).
 * Cost: n areas make at most O(n^2) faces in practice (2^n worst case) and one Clipper pass per face per area, so it is
 * meant for a handful of selected shapes. Budget: more than 64 areas, 20000 flattened vertices or 400 faces -> null
 * ("too complex"). Areas outside the budget never throw; bad input gives [].
 */
export function faces(areas: Area[], cutters: Pt[][] = [], o?: BooleanOptions): Array<{ segs: Seg[]; sources: number[] }> | null {
  try {
    const { tol, fitTol } = opts(o);
    if ((areas?.length ?? 0) > MAX_FACE_AREAS) return null;
    const norm = (areas ?? []).map((a) => normalize(a, tol));
    if (norm.reduce((n, ps) => n + ps.reduce((m, p) => m + p.length, 0), 0) > MAX_FACE_VERTS) return null;
    const min = minArea(tol);
    let list: Array<{ comp: Comp; box: Box; src: number[] }> = [];
    let covered: Paths64 = [];
    for (let i = 0; i < norm.length; i++) {
      const b = norm[i];
      if (!b.length) continue;
      const bBox = boundsOf(b);
      const next: typeof list = [];
      for (const f of list) {
        if (!hits(f.box, bBox, 0)) { next.push(f); continue; }
        for (const comp of pieces('intersection', f.comp, b, min, undefined, true)) next.push({ comp, box: boundsOf([comp[0]]), src: [...f.src, i] });
        for (const comp of pieces('difference', f.comp, b, min, undefined, true)) next.push({ comp, box: boundsOf([comp[0]]), src: f.src });
      }
      for (const comp of covered.length ? pieces('difference', b, covered, min, undefined, true) : pieces('union', b, [], min, undefined, true)) next.push({ comp, box: boundsOf([comp[0]]), src: [i] });
      covered = covered.length ? union([...covered, ...b], NZ) : b;
      list = next;
      if (list.length > MAX_FACES) return null;
    }
    for (const c of cutters ?? []) {
      const strip = stripPaths(c);
      if (!strip.length) continue;
      const sBox = boundsOf(strip);
      list = list.flatMap((f) => {
        if (!hits(f.box, sBox, 0)) return [f];
        const parts = pieces('difference', f.comp, strip, min, undefined, true);
        return parts.length > 1 ? parts.map((comp) => ({ comp, box: boundsOf([comp[0]]), src: f.src })) : [f];
      });
      if (list.length > MAX_FACES) return null;
    }
    return list.map((f) => { const segs = fitComp(f.comp, fitTol); facePolys.set(segs, f.comp); return { segs, sources: f.src }; });
  } catch { return []; }
}

/**
 * Union of chosen faces without seams. Uses the exact polygons the faces came from (not the refitted curves, which
 * would leave hairline gaps), unites them and closes gaps up to the knife width. Foreign Seg[] are flattened instead.
 * Result is refitted; an empty list gives [].
 */
export function mergeFaces(parts: Seg[][], o?: BooleanOptions): Seg[] {
  try {
    const { tol, fitTol } = opts(o);
    const paths = (parts ?? []).flatMap((s) => facePolys.get(s) ?? normalize({ segs: s }, tol));
    if (!paths.length) return [];
    const united = union(paths, NZ);
    const d = (KNIFE_W * 0.75) * SCALE;
    const closed = inflatePaths(inflatePaths(united, d, JoinType.Miter, EndType.Polygon, 4), -d, JoinType.Miter, EndType.Polygon, 4);
    return pieces('union', closed.length ? closed : united, [], minArea(tol), undefined, true).flatMap((c) => fitComp(c, fitTol));
  } catch { return []; }
}
