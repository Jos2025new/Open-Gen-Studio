import { createCanvas, ctx2d } from '../../lib/media';
import type { DesignDoc, VectorLayer } from '../types';
import { shapeBox, type Box } from './doc';
import { shownLayer } from './objectGroupTree';
import { layerBox } from './render';
import { strokeBox } from './strokes';

const SAMPLE = 64;
const TOLERANCE = 12;
const BLANK_SHARE = 0.995;
/** Effective luminance of the dark transparency checkerboard (#26262b / #303036). */
const CHECKER_LUM = 43;

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function intersectBox(a: Box, b: Box): Box | null {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const r = Math.min(a.x + a.w, b.x + b.w), bt = Math.min(a.y + a.h, b.y + b.h);
  return r > x && bt > y ? { x, y, w: r - x, h: bt - y } : null;
}

function vectorHasVisibleInBox(layer: VectorLayer, box: Box): boolean {
  const shown = shownLayer(layer);
  if (layer.pixelMask) {
    const b = layerBox(layer);
    return !!b && overlaps(b, box);
  }
  const byId = new Map(shown.shapes.map((s) => [s.id, s]));
  const hasShape = shown.shapes.some((s) => {
    if (s.isClip) return false;
    let b = shapeBox(s);
    if (s.clipBy) {
      const mask = byId.get(s.clipBy);
      if (mask && !mask.clipInverted) {
        const clipped = intersectBox(b, shapeBox(mask));
        if (!clipped) return false;
        b = clipped;
      }
    }
    return overlaps(b, box);
  });
  if (hasShape) return true;
  return (shown.strokes ?? []).some((st) => {
    const b = strokeBox(st);
    return !!b && overlaps(b, box);
  });
}

/** Does the design have anything visible to export (a visible layer with content)? */
export function hasVisibleContent(doc: DesignDoc): boolean {
  return doc.layers.some((l) => {
    if (!l.visible || l.opacity <= 0 || l.type === 'fx') return false;
    if (l.type === 'text') return !!l.text.trim();
    if (l.type === 'vector' && !l.pixelMask) {
      const shown = shownLayer(l);
      return shown.shapes.some((s) => !s.isClip) || (shown.strokes?.length ?? 0) > 0;
    }
    return !!layerBox(l);
  });
}

/** Does the given export box (e.g. the active page) overlap any visible layer content? */
export function hasVisibleContentInBox(doc: DesignDoc, box: Box): boolean {
  return doc.layers.some((l) => {
    if (!l.visible || l.opacity <= 0 || l.type === 'fx') return false;
    if (l.type === 'text' && !l.text.trim()) return false;
    if (l.type === 'vector') return vectorHasVisibleInBox(l, box);
    const b = layerBox(l);
    return !!b && overlaps(b, box);
  });
}

export function emptyPageNotice(pageName: string, otherPagesHaveContent: boolean): string {
  return otherPagesHaveContent
    ? `"${pageName}" is empty. Switch to a page with content or choose "All pages" below.`
    : `"${pageName}" is empty. Add content before exporting.`;
}

/** Pick a readable text color against a page background (solid color or null dark checkerboard). */
export function readableTextColor(fg: string, bg: string | null | undefined): string {
  const fgRgb = parseColor(fg);
  if (!fgRgb) return fg;
  const fgLum = 0.299 * fgRgb[0] + 0.587 * fgRgb[1] + 0.114 * fgRgb[2];
  const bgRgb = parseColor(bg);
  const bgLum = bgRgb ? 0.299 * bgRgb[0] + 0.587 * bgRgb[1] + 0.114 * bgRgb[2] : CHECKER_LUM;
  if (Math.abs(fgLum - bgLum) >= 90) return fg;
  return bgLum > 128 ? '#141418' : '#f4f4f6';
}

export function parseColor(color: string | null | undefined): [number, number, number] | null {
  const m = /^#([\da-f]{3}|[\da-f]{6})(?:[\da-f]{2})?$/i.exec(color?.trim() ?? '');
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

/**
 * True when (nearly) every pixel of the rendered preview is the page colour, so the file would look empty.
 * `data` is RGBA. A see-through pixel shows the page, so it counts as page colour; with no page colour (transparent
 * output) only see-through pixels do.
 */
export function isNearUniform(data: ArrayLike<number>, page: [number, number, number] | null): boolean {
  let same = 0;
  const total = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] <= TOLERANCE || (page && Math.max(Math.abs(data[i] - page[0]), Math.abs(data[i + 1] - page[1]), Math.abs(data[i + 2] - page[2])) <= TOLERANCE)) same++;
  }
  return total > 0 && same / total >= BLANK_SHARE;
}

/** The preview bitmap shrunk to 64×64 RGBA, or null where the browser cannot decode it. */
export function samplePreview(frame: HTMLCanvasElement): Uint8ClampedArray | null {
  try {
    const ctx = ctx2d(createCanvas(SAMPLE, SAMPLE));
    ctx.drawImage(frame, 0, 0, SAMPLE, SAMPLE);
    return ctx.getImageData(0, 0, SAMPLE, SAMPLE).data;
  } catch {
    return null;
  }
}

export function blankNotice(page: string | null): string {
  const rgb = parseColor(page);
  const white = rgb && Math.min(...rgb) > 235;
  return `Your design is ${white ? 'white on a white page' : 'the same color as the page'} and will not be visible. Change the background or the paper color.`;
}
