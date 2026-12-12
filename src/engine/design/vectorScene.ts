import type { Layer, VectorLayer, VectorShape } from '../types';
import { shapeBox, type Box } from './doc';
import { hasGroupLook } from './groupPaint';
import { strokeReach } from './shapeLook';
import { pathTransform } from './path';

/*
 * Vector scenes with many objects (docs/history 087): what keeps a frame proportional to what changed or shows,
 * not to the whole layer. Three parts, each on top of an existing mechanism:
 * - Path2D by path data, sized to the scene (render.ts drew every path from a 256-entry cache, so a layer with more
 *   paths parsed every one of them on each frame).
 * - The paint box of one shape, the per-shape version of layerPaintMargin (retainedPage.ts).
 * - Which area of a vector layer changed between two versions, compared shape by shape (the retained page dirtied the
 *   whole layer box, so moving one object among thousands recomposed the page).
 */

/** Path2D objects kept by path data. Moving or recolouring keeps `d`, so a scene reuses all of them. */
const PATH2D_MAX = 65_536;
const path2d = new Map<string, Path2D>();
export function cachedPath2D(d: string): Path2D {
  let p = path2d.get(d);
  if (p) return p;
  p = new Path2D(d);
  // Oldest first: a scene larger than the limit keeps its newest paths.
  if (path2d.size >= PATH2D_MAX) path2d.delete(path2d.keys().next().value!);
  path2d.set(d, p);
  return p;
}

/**
 * How far one shape's paint can reach past its box, in page units: the stroke with its joins, caps and alignment
 * (strokeReach), a path's stroke scaled with it (scaleStroke), markers, blur, a turned shape's stretch, and the old
 * layer margin as a floor. Per shape it must not fall short: a moved object would leave pieces behind.
 */
export function shapePaintMargin(s: VectorShape): number {
  const stroked = !!(s.stroke || s.strokeGradient) && (s.strokeWidth ?? 0) > 0;
  const t = s.type === 'path' && s.scaleStroke ? pathTransform(s) : null;
  const k = t ? Math.max(1, Math.sqrt(Math.abs(t.sx * t.sy)), Math.abs(t.sx), Math.abs(t.sy)) : 1;
  const sw = stroked ? s.strokeWidth * k : 0;
  const markers = (s.markerStart && s.markerStart !== 'none') || (s.markerEnd && s.markerEnd !== 'none');
  const reach = stroked ? Math.max(strokeReach({ ...s, stroke: s.stroke || '#000', strokeWidth: sw }), sw * (markers ? 4 : 2.5)) : 0;
  const stretch = s.rot ? Math.max(1, Math.hypot(s.rot[0], s.rot[2]), Math.hypot(s.rot[1], s.rot[3])) : 1;
  return (reach + (s.blur ? 3 * s.blur : 0)) * stretch + 4;
}

/** Page area one shape can paint: its box grown by shapePaintMargin. */
function shapePaintBox(s: VectorShape): Box {
  const b = shapeBox(s), m = shapePaintMargin(s);
  return { x: b.x - m, y: b.y - m, w: b.w + 2 * m, h: b.h + 2 * m };
}

/** The document area a context can show (its canvas through the inverse of its transform), or null if it cannot be known. */
export function visibleArea(ctx: CanvasRenderingContext2D): Box | null {
  const m = ctx.getTransform(), w = ctx.canvas?.width, h = ctx.canvas?.height;
  if (!w || !h || !m.is2D) return null;
  const inv = m.inverse();
  if (![inv.a, inv.b, inv.c, inv.d, inv.e, inv.f].every(Number.isFinite)) return null;
  const pts = [[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => [inv.a * x + inv.c * y + inv.e, inv.b * x + inv.d * y + inv.f]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  return { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
}
const meets = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** Shapes worth painting into `area` (all of them when the area is unknown). Order is kept. */
export function shapesIn(shapes: VectorShape[], area: Box | null): VectorShape[] {
  return area ? shapes.filter((s) => meets(shapePaintBox(s), area)) : shapes;
}

/** Over this many changed shapes the per-shape comparison is not worth it: the whole layer box is used. */
const MAX_CHANGED = 2000;
/**
 * The page area (document units) that differs between two versions of one vector layer when only its shapes changed,
 * or undefined when the layer changed in a way that needs its whole box (another layer, its look, groups, strokes,
 * mask). A shape is the same object until it changes (updates copy it), so identity tells what changed; shapes whose
 * order among the others is kept paint the same pixels, so a removed or added shape dirties only its own area.
 */
export function vectorShapesChange(a: Layer, b: Layer): Box | null | undefined {
  if (a === b) return null;
  if (a.type !== 'vector' || b.type !== 'vector' || a.id !== b.id) return undefined;
  const x = a as VectorLayer, y = b as VectorLayer;
  // Anything but the shapes list that differs (look, mask, strokes, groups, depth order, a field added later): whole box.
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (k !== 'shapes' && (x as unknown as Record<string, unknown>)[k] !== (y as unknown as Record<string, unknown>)[k]) return undefined;
  if (hasGroupLook(x) || hasGroupLook(y)) return undefined;
  const boxes: Box[] = [];
  if (x.shapes.length === y.shapes.length) {
    for (let i = 0; i < x.shapes.length; i++) {
      if (x.shapes[i] === y.shapes[i]) continue;
      boxes.push(shapePaintBox(x.shapes[i]), shapePaintBox(y.shapes[i]));
      if (boxes.length > 2 * MAX_CHANGED) return undefined;
    }
  } else {
    const inX = new Set(x.shapes), inY = new Set(y.shapes);
    for (const s of x.shapes) if (!inY.has(s)) boxes.push(shapePaintBox(s));
    for (const s of y.shapes) if (!inX.has(s)) boxes.push(shapePaintBox(s));
    if (boxes.length > 2 * MAX_CHANGED) return undefined;
    // Kept shapes must keep their order among themselves, or they repaint differently.
    const keptX = x.shapes.filter((s) => inY.has(s)), keptY = y.shapes.filter((s) => inX.has(s));
    if (keptX.some((s, i) => s !== keptY[i])) return undefined;
  }
  if (!boxes.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const bx of boxes) { x0 = Math.min(x0, bx.x); y0 = Math.min(y0, bx.y); x1 = Math.max(x1, bx.x + bx.w); y1 = Math.max(y1, bx.y + bx.h); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
