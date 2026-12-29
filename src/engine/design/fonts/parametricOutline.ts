import { EndType, FillRule, JoinType, inflatePaths, union } from 'clipper2-ts';
import type { Path64, Paths64 } from 'clipper2-ts';
import type { FontParams, FontPoint, GlyphDef, SkeletonStroke } from './glyphModel';

const SCALE = 10; // integer precision multiplier for Clipper2

export interface BuiltGlyphOutline {
  /** Closed polygon contours in font units (Y-up: 0 = baseline, 700 = cap). */
  contours: FontPoint[][];
  /** Computed advance width after width/tracking/monospace. */
  advanceWidth: number;
}

function transformPoint(pt: FontPoint, glyph: GlyphDef, params: FontParams): FontPoint {
  let x = pt.x * params.width;
  let y = pt.y;

  // Lowercase x-height scaling (anchors baseline at 0, preserves ascenders/descenders proportionally)
  if (glyph.isLowercase && params.xHeight !== 1) {
    if (y > 0 && y <= 520) {
      y = y * params.xHeight;
    } else if (y > 520) {
      y = 520 * params.xHeight + (y - 520);
    }
  }

  // Optical overshoot for round glyphs
  if (glyph.isRound && params.opticalOvershoot) {
    const topRef = glyph.isLowercase ? 500 * params.xHeight : 700;
    const mid = topRef / 2;
    y = mid + (y - mid) * 1.03;
  }

  // Italic slant shear around baseline
  if (params.slant !== 0) {
    x += y * Math.tan((params.slant * Math.PI) / 180);
  }

  return { x, y };
}

function toPath64(pts: FontPoint[]): Path64 {
  return pts.map((p) => ({ x: Math.round(p.x * SCALE), y: Math.round(p.y * SCALE) }));
}

function fromPaths64(paths: Paths64): FontPoint[][] {
  const out: FontPoint[][] = [];
  for (const p of paths) {
    if (p.length < 3) continue;
    out.push(p.map((pt) => ({ x: Number(pt.x) / SCALE, y: Number(pt.y) / SCALE })));
  }
  return out;
}

/** Expands a single skeleton stroke into an oriented polygon, honoring contrast & roundness. */
function expandStroke(stroke: SkeletonStroke, glyph: GlyphDef, params: FontParams): Paths64 {
  if (stroke.points.length < 2) return [];
  const transformed = stroke.points.map((p) => transformPoint(p, glyph, params));

  const halfW = Math.max(8, params.weight / 2);
  const contrastFactor = Math.max(0.25, 1 - params.contrast * 0.75);
  const scaled = transformed.map((p) => ({ x: p.x, y: p.y / contrastFactor }));

  const joinType = params.roundness > 0.55 ? JoinType.Round : params.roundness > 0.2 ? JoinType.Bevel : JoinType.Miter;
  const endType = stroke.closed
    ? EndType.Joined
    : params.roundness > 0.5
      ? EndType.Round
      : params.roundness > 0.15
        ? EndType.Square
        : EndType.Butt;

  const sol = inflatePaths([toPath64(scaled)], halfW * SCALE, joinType, endType, 2.5, 4);

  if (contrastFactor !== 1) {
    return sol.map((path) => path.map((pt) => ({ x: pt.x, y: Math.round(Number(pt.y) * contrastFactor) })));
  }
  return sol;
}

/** Synthesizes parametric slab/bracket serifs on vertical open-stroke terminals. */
function buildSerifPaths(strokes: SkeletonStroke[], glyph: GlyphDef, params: FontParams): Paths64 {
  const out: Paths64 = [];
  if (params.serifSize <= 0.02) return out;
  const serifHalfLen = params.weight * (0.45 + params.serifSize * 1.15);
  const serifHalfH = Math.max(8, params.weight * (0.2 + params.serifSize * 0.18));

  for (const s of strokes) {
    if (s.closed || s.points.length < 2) continue;
    const pts = s.points.map((p) => transformPoint(p, glyph, params));
    const endpoints: Array<[FontPoint, FontPoint]> = [
      [pts[0], pts[1]],
      [pts[pts.length - 1], pts[pts.length - 2]],
    ];
    for (const [tip, prev] of endpoints) {
      const dx = tip.x - prev.x;
      const dy = tip.y - prev.y;
      const len = Math.hypot(dx, dy);
      if (len < 20) continue;
      if (Math.abs(dy) < Math.abs(dx) * 1.1) continue;
      const isTop = dy > 0;
      const cy = isTop ? tip.y - serifHalfH : tip.y + serifHalfH;
      out.push(toPath64([
        { x: tip.x - serifHalfLen, y: cy - serifHalfH },
        { x: tip.x + serifHalfLen, y: cy - serifHalfH },
        { x: tip.x + serifHalfLen, y: cy + serifHalfH },
        { x: tip.x - serifHalfLen, y: cy + serifHalfH },
      ]));
    }
  }
  return out;
}

/**
 * Generates clean, unified OpenType contours for a glyph under the given global `FontParams`.
 * Works identically for skeleton-drawn glyphs AND imported/traced contour glyphs.
 */
export function buildGlyphOutline(glyph: GlyphDef, params: FontParams): BuiltGlyphOutline {
  const baseAdvance = params.monospace ? 600 : glyph.advanceWidth * params.width;
  const advanceWidth = Math.max(140, Math.round(baseAdvance + params.tracking));

  // Case 1: Imported / image-traced contour glyph
  if (glyph.contours && glyph.contours.length > 0 && glyph.strokes.length === 0) {
    const transformed: Paths64 = [];
    for (const c of glyph.contours) {
      if (c.length < 3) continue;
      transformed.push(toPath64(c.map((p) => transformPoint(p, glyph, params))));
    }
    const delta = (params.weight - 64) * 0.45;
    if (Math.abs(delta) > 1) {
      const jt = params.roundness > 0.5 ? JoinType.Round : JoinType.Miter;
      const sol = inflatePaths(transformed, delta * SCALE, jt, EndType.Polygon, 2.5, 4);
      const contours = fromPaths64(sol);
      return { contours: contours.length > 0 ? contours : fromPaths64(transformed), advanceWidth };
    }
    return { contours: fromPaths64(transformed), advanceWidth };
  }

  // Case 2: Skeleton-based parametric glyph
  if (glyph.strokes.length === 0) {
    return { contours: [], advanceWidth };
  }

  const combined: Paths64 = [];
  for (const s of glyph.strokes) {
    for (const p of expandStroke(s, glyph, params)) combined.push(p);
  }
  for (const p of buildSerifPaths(glyph.strokes, glyph, params)) combined.push(p);

  const unified = union(combined, [], FillRule.NonZero);
  return { contours: fromPaths64(unified), advanceWidth };
}

/** Converts font-unit contours (Y-up) into an SVG path `d` string (Y-down, ascender at y=0). */
export function contoursToSvgPath(contours: FontPoint[][], ascender = 800, offsetX = 0, scale = 1): string {
  const parts: string[] = [];
  for (const poly of contours) {
    if (poly.length < 3) continue;
    for (let i = 0; i < poly.length; i++) {
      const x = ((poly[i].x + offsetX) * scale).toFixed(1);
      const y = ((ascender - poly[i].y) * scale).toFixed(1);
      parts.push(`${i === 0 ? 'M' : 'L'} ${x} ${y}`);
    }
    parts.push('Z');
  }
  return parts.join(' ');
}
