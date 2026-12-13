import type { DesignDoc } from '../types';
import { createCanvas, ctx2d } from '../../lib/media';
import { maskSelection, selectionFrame, type PixelSelection } from './pixelSelection';
import { pointInPolygon } from './lassoNodes';

/* Moving a selection's outline (not the pixels under it). A polygon moves by its points; a mask is redrawn once, in whole pixels. */

type Page = Pick<DesignDoc, 'width' | 'height' | 'background' | 'page1' | 'pages'>;

/** Whether the page point (x, y) is inside the selection. */
export function pointInSelection(doc: Page, sel: PixelSelection, x: number, y: number): boolean {
  if (sel.mask) {
    const b = sel.box;
    if (!b || x < b.x || y < b.y || x >= b.x + b.w || y >= b.y + b.h) return false;
    const at = sel.at ?? { x: 0, y: 0 };
    return ctx2d(sel.mask).getImageData(Math.floor(x - at.x), Math.floor(y - at.y), 1, 1).data[3] > 127;
  }
  const inPoly = pointInPolygon([x, y], sel.points);
  if (!sel.inverted) return inPoly;
  const f = selectionFrame(doc);
  return !inPoly && x >= f.x && y >= f.y && x < f.x + f.w && y < f.y + f.h;
}

/** The offset a move really applies: whole pixels for a mask, as dragged for a polygon. */
export const moveOffset = (sel: PixelSelection, dx: number, dy: number): { dx: number; dy: number } =>
  sel.mask ? { dx: Math.round(dx), dy: Math.round(dy) } : { dx, dy };

/** The selection shifted by (dx, dy); null when a mask is pushed wholly off the page. */
export function translateSelection(_doc: Page, sel: PixelSelection, dx: number, dy: number): PixelSelection | null {
  const d = moveOffset(sel, dx, dy);
  if (!sel.mask) return { ...sel, points: sel.points.map(([x, y]) => [x + d.dx, y + d.dy] as [number, number]) };
  // Same frame as the mask (its own position kept): pages other than 1 move like page 1 always did.
  const out = createCanvas(sel.mask.width, sel.mask.height);
  ctx2d(out).drawImage(sel.mask, d.dx, d.dy);
  return maskSelection(out, sel.at);
}
