import { assemble, carve, contourSegs, contoursOf, edgePoint, type Edge } from './pathCut';
import type { Pt, Seg } from './pathNodes';

/* Vector eraser: remove the parts of a path inside a circle. Pure geometry; algorithm after figcraft's inside_ranges / erase. */

const STEPS = 64;

/** Parameter ranges of edge `e` inside the circle: AABB reject, exact quadratic for lines, Lipschitz-pruned search for cubics. */
export function insideRanges(e: Edge, center: Pt, radius: number): Array<[number, number]> {
  const [cx, cy] = center;
  if (!(radius > 0)) return [];
  const minX = e.line ? Math.min(e.p0[0], e.p3[0]) : Math.min(e.p0[0], e.c1[0], e.c2[0], e.p3[0]);
  const maxX = e.line ? Math.max(e.p0[0], e.p3[0]) : Math.max(e.p0[0], e.c1[0], e.c2[0], e.p3[0]);
  const minY = e.line ? Math.min(e.p0[1], e.p3[1]) : Math.min(e.p0[1], e.c1[1], e.c2[1], e.p3[1]);
  const maxY = e.line ? Math.max(e.p0[1], e.p3[1]) : Math.max(e.p0[1], e.c1[1], e.c2[1], e.p3[1]);
  if (cx + radius < minX || cx - radius > maxX || cy + radius < minY || cy - radius > maxY) return [];
  if (e.line) {
    const dx = e.p3[0] - e.p0[0], dy = e.p3[1] - e.p0[1], fx = e.p0[0] - cx, fy = e.p0[1] - cy;
    const a = dx * dx + dy * dy;
    if (a < 1e-18) return fx * fx + fy * fy < radius * radius ? [[0, 1]] : [];
    const b = 2 * (fx * dx + fy * dy), c = fx * fx + fy * fy - radius * radius, disc = b * b - 4 * a * c;
    if (disc <= 0) return [];
    const sq = Math.sqrt(disc), t0 = Math.max(0, (-b - sq) / (2 * a)), t1 = Math.min(1, (-b + sq) / (2 * a));
    return t1 > t0 ? [[t0, t1]] : [];
  }
  const d = (t: number) => { const p = edgePoint(e, t); return Math.hypot(p[0] - cx, p[1] - cy) - radius; };
  const boundary = (out: number, inn: number) => {
    for (let k = 0; k < 30; k++) { const m = (out + inn) / 2; if (d(m) < 0) inn = m; else out = m; }
    return (out + inn) / 2;
  };
  const maxSpeed = 3 * Math.max(
    Math.hypot(e.c1[0] - e.p0[0], e.c1[1] - e.p0[1]),
    Math.hypot(e.c2[0] - e.c1[0], e.c2[1] - e.c1[1]),
    Math.hypot(e.p3[0] - e.c2[0], e.p3[1] - e.c2[1]),
  );
  const stepBound = maxSpeed / STEPS;
  const vals = Array.from({ length: STEPS + 1 }, (_, i) => d(i / STEPS));
  const ranges: Array<[number, number]> = [];
  let start: number | null = vals[0] < 0 ? 0 : null;
  for (let i = 1; i <= STEPS; i++) {
    const a = (i - 1) / STEPS, b = i / STEPS, ina = vals[i - 1] < 0, inb = vals[i] < 0;
    if (!ina && inb) start = boundary(a, b);
    else if (ina && !inb && start != null) { ranges.push([start, boundary(b, a)]); start = null; }
    else if (!ina && !inb && vals[i - 1] + vals[i] < stepBound) {
      // Both samples outside, but within Lipschitz reach: a narrow dip between them may still cut the circle.
      let lo = a, hi = b;
      for (let k = 0; k < 30; k++) { const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3; if (d(m1) < d(m2)) hi = m2; else lo = m1; }
      const m = (lo + hi) / 2;
      if (d(m) < 0) ranges.push([boundary(a, m), boundary(b, m)]);
    }
  }
  if (start != null) ranges.push([start, 1]);
  return ranges;
}

/** What is left of the path outside the circle: 0..n open paths (a path the circle misses comes back as is). */
export function erasePath(path: Seg[], center: Pt, radius: number): Seg[][] {
  const contours = contoursOf(path);
  const perContour = contours.map((c) => c.edges.map((e) => insideRanges(e, center, radius)));
  // A miss returns the path itself: nothing is rewritten, so no undo step and no lost node types.
  if (!perContour.some((per) => per.some((r) => r.length))) return [path];
  return contours.flatMap((c, ci) => {
    const per = perContour[ci];
    if (!per.some((r) => r.length)) return [contourSegs(c.edges, c.closed)];
    return assemble(c.edges.flatMap((e, i) => carve(e, per[i])), c.closed);
  });
}
