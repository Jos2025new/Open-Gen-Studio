import { EndType, FillRule, JoinType, inflatePaths, union } from 'clipper2-ts';
import type { Path64, Paths64 } from 'clipper2-ts';
import { DEFAULT_FONT_PARAMS, type FontParams, type FontPoint, type FontProject, type GlyphDef, type SkeletonStroke } from './glyphModel';

const SCALE = 10; // integer precision multiplier for Clipper2
const MAX_COORD = 1e6;

const safeNum = (v: number, fallback: number, min: number, max: number): number =>
  Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;

function sanitizeFontParams(params: FontParams): FontParams {
  return {
    weight: safeNum(params.weight, DEFAULT_FONT_PARAMS.weight, 16, 200),
    width: safeNum(params.width, DEFAULT_FONT_PARAMS.width, 0.5, 1.8),
    slant: safeNum(params.slant, DEFAULT_FONT_PARAMS.slant, -25, 25),
    xHeight: safeNum(params.xHeight, DEFAULT_FONT_PARAMS.xHeight, 0.7, 1.3),
    contrast: safeNum(params.contrast, DEFAULT_FONT_PARAMS.contrast, 0, 0.9),
    roundness: safeNum(params.roundness, DEFAULT_FONT_PARAMS.roundness, 0, 1),
    serifSize: safeNum(params.serifSize, DEFAULT_FONT_PARAMS.serifSize, 0, 1),
    tracking: safeNum(params.tracking, DEFAULT_FONT_PARAMS.tracking, -200, 400),
    monospace: Boolean(params.monospace),
    opticalOvershoot: Boolean(params.opticalOvershoot),
  };
}

export interface BuiltGlyphOutline {
  /** Closed polygon contours in font units (Y-up: 0 = baseline, 700 = cap, CFF CCW outer / CW hole). */
  contours: FontPoint[][];
  /** Computed advance width after width/tracking/monospace. */
  advanceWidth: number;
}

export function calcAdvanceWidth(baseAdvance: number, params: FontParams): number {
  const sp = sanitizeFontParams(params);
  const adv = Number.isFinite(baseAdvance) ? baseAdvance : 560;
  const base = sp.monospace ? 600 : adv * sp.width;
  return Math.max(140, Math.round(base + sp.tracking));
}

function clampCoord(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(-MAX_COORD, Math.min(MAX_COORD, v));
}

function transformPoint(pt: FontPoint, glyph: GlyphDef, params: FontParams): FontPoint {
  let x = clampCoord(pt.x) * params.width;
  let y = clampCoord(pt.y);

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

  return { x: clampCoord(x), y: clampCoord(y) };
}

function toPath64(pts: FontPoint[]): Path64 {
  return pts.map((p) => ({ x: Math.round(clampCoord(p.x) * SCALE), y: Math.round(clampCoord(p.y) * SCALE) }));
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

/** Synthesizes parametric slab/bracket serifs on vertical open-stroke terminals (skips punctuation dots). */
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
      if (len < 80) continue; // skip short punctuation dots (., !, ?, :, ;, i, j)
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
 * Generates clean, unified OpenType contours (CFF CCW outer / CW hole) for a glyph under global `FontParams`.
 * Works identically for skeleton-drawn glyphs AND imported/traced contour glyphs.
 */
export function buildGlyphOutline(glyph: GlyphDef, rawParams: FontParams): BuiltGlyphOutline {
  const params = sanitizeFontParams(rawParams);
  const advanceWidth = calcAdvanceWidth(glyph.advanceWidth, params);

  // Case 1: Imported / image-traced contour glyph
  if (glyph.contours && glyph.contours.length > 0 && glyph.strokes.length === 0) {
    const transformed: Paths64 = [];
    for (const c of glyph.contours) {
      if (c.length < 3) continue;
      transformed.push(toPath64(c.map((p) => transformPoint(p, glyph, params))));
    }
    // Canonicalize winding (CCW outer / CW hole for CFF/OTF) via Clipper2 Union EvenOdd
    const normalized = union(transformed, [], FillRule.EvenOdd);
    const delta = (params.weight - DEFAULT_FONT_PARAMS.weight) * 0.45;
    if (Math.abs(delta) > 1) {
      const jt = params.roundness > 0.5 ? JoinType.Round : JoinType.Miter;
      const sol = inflatePaths(normalized, delta * SCALE, jt, EndType.Polygon, 2.5, 4);
      const contours = fromPaths64(sol);
      return { contours: contours.length > 0 ? contours : fromPaths64(normalized), advanceWidth };
    }
    return { contours: fromPaths64(normalized), advanceWidth };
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

/** Builds a single compound SVG specimen preview string for a FontProject. */
export function buildSpecimenSvg(project: FontProject, text: string): { width: number; d: string } {
  const sample = text || 'Abc 123';
  let cursorX = 40;
  const paths: string[] = [];
  for (const ch of sample) {
    if (ch === ' ') {
      const sp = project.glyphs[' '];
      cursorX += calcAdvanceWidth(sp?.advanceWidth ?? 280, project.params);
      continue;
    }
    const g = project.glyphs[ch];
    if (!g) {
      cursorX += 320;
      continue;
    }
    const built = buildGlyphOutline(g, project.params);
    const d = contoursToSvgPath(built.contours, 850, cursorX, 1);
    if (d) paths.push(d);
    cursorX += built.advanceWidth;
  }
  return { width: Math.max(600, cursorX + 60), d: paths.join(' ') };
}
