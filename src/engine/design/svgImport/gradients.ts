import type { GradientPaint, GradientStop } from '../../shapeSpec';
import { apply, IDENTITY, multiply, type Mat } from '../matrix';
import { parsePaint } from './styles';
import { parseLength, parseTransform } from './transforms';
import type { ShapeCtx } from './shapes';

/*
 * An SVG gradient the editor can hold: linear or radial, both `userSpaceOnUse` and `objectBoundingBox` (the SVG 1.1/2
 * default), `pad` spread, stops inherited via `href`/`xlink:href`, and `gradientTransform`. Points come out in page
 * coordinates. Unsupported cases (`reflect`/`repeat`, moved radial focus, non-uniform radial) return null → rasterized.
 */

type Box = { x: number; y: number; w: number; h: number };
const uniform = (m: Mat) => Math.abs(Math.hypot(m[0], m[1]) - Math.hypot(m[2], m[3])) < 1e-5 && Math.abs(m[0] * m[2] + m[1] * m[3]) < 1e-5;

function chainOf(el: Element, ids: Map<string, Element>): Element[] {
  const out: Element[] = [];
  let cur: Element | undefined = el;
  while (cur && !out.includes(cur) && /gradient$/i.test(cur.localName)) {
    out.push(cur);
    const href: string = cur.getAttribute('href') ?? cur.getAttribute('xlink:href') ?? '';
    cur = href.startsWith('#') ? ids.get(href.slice(1)) : undefined;
  }
  return out;
}

function stopsOf(chain: Element[]): GradientStop[] | null {
  const owner = chain.find((e) => Array.from(e.children).some((ch) => ch.localName === 'stop'));
  if (!owner) return null;
  const out: GradientStop[] = [];
  for (const st of Array.from(owner.children).filter((ch) => ch.localName === 'stop')) {
    const style = st.getAttribute('style') ?? '';
    const pick = (name: string) => new RegExp(`${name}\\s*:\\s*([^;]+)`).exec(style)?.[1]?.trim() ?? st.getAttribute(name) ?? undefined;
    const off = (st.getAttribute('offset') ?? '0').trim();
    const offset = off.endsWith('%') ? parseFloat(off) / 100 : parseFloat(off);
    const colour = parsePaint(pick('stop-color') ?? '#000000');
    if (colour.kind !== 'color' || !Number.isFinite(offset)) return null;
    const op = parseFloat(pick('stop-opacity') ?? '1');
    out.push({ offset: Math.min(1, Math.max(0, offset)), color: colour.color, alpha: colour.alpha * (Number.isFinite(op) ? Math.min(1, Math.max(0, op)) : 1) });
  }
  return out.length ? out : null;
}

/** Maps a linear gradient vector (u1 -> u2) through full affine matrix M preserving exact isoline direction. */
function mapLinearGradient(M: Mat, x1: number, y1: number, x2: number, y2: number, stops: GradientStop[]): GradientPaint | null {
  const p1 = apply(M, x1, y1);
  const dx = x2 - x1, dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (!(lenSq > 1e-12)) return { kind: 'linear', x1: p1[0], y1: p1[1], x2: p1[0], y2: p1[1], stops };
  const det = M[0] * M[3] - M[2] * M[1];
  if (Math.abs(det) < 1e-12) return null;
  // Gradient of t(X) in page space is (L^-1)^T * (d / |d|^2); p2 = p1 + g / |g|^2.
  const gx = (M[3] * dx - M[1] * dy) / (det * lenSq);
  const gy = (-M[2] * dx + M[0] * dy) / (det * lenSq);
  const gSq = gx * gx + gy * gy;
  if (!(gSq > 1e-18)) return null;
  return { kind: 'linear', x1: p1[0], y1: p1[1], x2: p1[0] + gx / gSq, y2: p1[1] + gy / gSq, stops };
}

/** The gradient a `url(#id)` paint refers to, in page coordinates, or null when it has to be rasterized. */
export function importGradient(id: string, c: ShapeCtx, localBbox?: Box | null): GradientPaint | null {
  const el = c.ids.get(id);
  if (!el || !/gradient$/i.test(el.localName)) return null;
  const chain = chainOf(el, c.ids);
  const attr = (name: string) => chain.map((e) => e.getAttribute(name)).find((v) => v != null) ?? null;
  const units = attr('gradientUnits') ?? 'objectBoundingBox';
  const isUser = units === 'userSpaceOnUse';
  if (!isUser && units !== 'objectBoundingBox') return null;
  if (!isUser && (!localBbox || !(localBbox.w > 0 && localBbox.h > 0))) return null;
  const spread = attr('spreadMethod');
  if (spread && spread !== 'pad') return null;
  const gt = attr('gradientTransform');
  const G: Mat = gt ? parseTransform(gt) : IDENTITY;
  const stops = stopsOf(chain);
  if (!stops) return null;

  const isLinear = el.localName.startsWith('linear') || /^linear/i.test(chain[chain.length - 1].localName);

  if (isUser) {
    const len = (name: string, ref: number, fallback: string) => parseLength(attr(name) ?? fallback, ref, c.fontSize) ?? 0;
    const diag = Math.hypot(c.vw, c.vh) / Math.SQRT2;
    const M = multiply(c.ctm, G);

    if (isLinear) {
      return mapLinearGradient(M, len('x1', c.vw, '0'), len('y1', c.vh, '0'), len('x2', c.vw, '100%'), len('y2', c.vh, '0'), stops);
    }
    const cx = len('cx', c.vw, '50%'), cy = len('cy', c.vh, '50%'), r = len('r', diag, '50%');
    const fx = attr('fx'), fy = attr('fy');
    if ((fx != null && Math.abs(len('fx', c.vw, '0') - cx) > 1e-9) || (fy != null && Math.abs(len('fy', c.vh, '0') - cy) > 1e-9)) return null;
    if (!uniform(M) || !(r > 0)) return null;
    const p1 = apply(M, cx, cy), p2 = apply(M, cx + r, cy);
    return { kind: 'radial', x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1], stops };
  }

  // objectBoundingBox (default SVG 1.1/2): coordinates in [0..1] mapped onto M = c.ctm * B * G.
  const b = localBbox!;
  const frac = (name: string, fallback: string) => parseLength(attr(name) ?? fallback, 1, 1) ?? 0;
  const B: Mat = [b.w, 0, 0, b.h, b.x, b.y];
  const fullMat = multiply(c.ctm, multiply(B, G));

  if (isLinear) {
    return mapLinearGradient(fullMat, frac('x1', '0%'), frac('y1', '0%'), frac('x2', '100%'), frac('y2', '0%'), stops);
  }

  const cx = frac('cx', '50%'), cy = frac('cy', '50%'), r = frac('r', '50%');
  const fx = attr('fx'), fy = attr('fy');
  if ((fx != null && Math.abs(frac('fx', '50%') - cx) > 1e-9) || (fy != null && Math.abs(frac('fy', '50%') - cy) > 1e-9)) return null;
  if (!uniform(fullMat) || !(r > 0)) return null;
  const p1 = apply(fullMat, cx, cy);
  const p2 = apply(fullMat, cx + r, cy);
  return { kind: 'radial', x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1], stops };
}
