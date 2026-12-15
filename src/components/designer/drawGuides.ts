import { DEFAULT_GRID, MIN_GRID_PX } from '../../engine/design/snap';
import type { DesignDoc } from '../../engine/types';
import type { GuideAxis } from '../../engine/design/guides';
import { DEFAULT_GUIDE_COLOR, DEFAULT_LAYOUT_GRID_COLOR, layoutGridBands } from '../../engine/design/layoutGrid';
import { pagesOf } from '../../engine/design/pages';

/** Ruler guides across the whole view; the one being dragged is skipped and shown dashed at its preview position. */
export function drawGuides(ctx: CanvasRenderingContext2D, guides: DesignDoc['guides'], preview: { axis: GuideAxis; index?: number; at: number } | null | undefined, sx: (v: number) => number, sy: (v: number) => number, size: { w: number; h: number }, pad = 0): void {
  ctx.save();
  ctx.lineWidth = 1;
  ctx.strokeStyle = guides?.color || DEFAULT_GUIDE_COLOR;
  const line = (axis: GuideAxis, at: number) => {
    ctx.beginPath();
    if (axis === 'x') { const x = Math.round(sx(at)) + 0.5; ctx.moveTo(x, -pad); ctx.lineTo(x, size.h + pad); }
    else { const y = Math.round(sy(at)) + 0.5; ctx.moveTo(-pad, y); ctx.lineTo(size.w + pad, y); }
    ctx.stroke();
  };
  for (const axis of ['x', 'y'] as const) (guides?.[axis] ?? []).forEach((at, i) => { if (!(preview?.axis === axis && preview.index === i)) line(axis, at); });
  if (preview) { ctx.setLineDash([5, 4]); line(preview.axis, preview.at); }
  ctx.restore();
}

/** Guides can be dragged only with the Edit (move) tool, while they are shown and not locked. */
export function canDragGuides(tool: string, shown: boolean, locked: boolean): boolean { return tool === 'move' && shown && !locked; }

export { DEFAULT_GRID, MIN_GRID_PX };

/** The snap line of a grid, apart from the magenta of guides, page edges and layer alignments. */
export const GRID_SNAP_COLOR = '#14c8b4';

/** A light grid over the page only, in screen space: skipped when its lines would be under 4 px apart. With `size` (the stage) only the lines on screen are drawn. */
export function drawGrid(ctx: CanvasRenderingContext2D, page: { width: number; height: number }, step: number, sx: (v: number) => number, sy: (v: number) => number, zoom: number, size?: { w: number; h: number }): void {
  if (!(step > 0) || step * zoom < MIN_GRID_PX) return;
  ctx.save();
  ctx.strokeStyle = 'rgba(128,128,128,0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  let y0 = Math.round(sy(0)), y1 = Math.round(sy(page.height)), x0 = Math.round(sx(0)), x1 = Math.round(sx(page.width));
  // The visible part of the page in page units: the first and last line index on screen.
  const vx0 = size ? Math.max(0, (0 - sx(0)) / zoom) : 0, vx1 = size ? Math.min(page.width, (size.w - sx(0)) / zoom) : page.width;
  const vy0 = size ? Math.max(0, (0 - sy(0)) / zoom) : 0, vy1 = size ? Math.min(page.height, (size.h - sy(0)) / zoom) : page.height;
  if (size) { y0 = Math.max(y0, 0); y1 = Math.min(y1, size.h); x0 = Math.max(x0, 0); x1 = Math.min(x1, size.w); }
  for (let v = Math.max(1, Math.ceil(vx0 / step)) * step; v < page.width && v <= vx1; v += step) { const x = Math.round(sx(v)) + 0.5; ctx.moveTo(x, y0); ctx.lineTo(x, y1); }
  for (let v = Math.max(1, Math.ceil(vy0 / step)) * step; v < page.height && v <= vy1; v += step) { const y = Math.round(sy(v)) + 0.5; ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
  ctx.stroke();
  ctx.restore();
}

/** Paint column/row layout grids over every page in screen space. */
export function drawLayoutGrids(ctx: CanvasRenderingContext2D, doc: DesignDoc, sx: (v: number) => number, sy: (v: number) => number, zoom: number): void {
  const grids = doc.layoutGrids?.filter((g) => g.visible !== false);
  if (!grids?.length) return;
  const pages = pagesOf(doc);
  ctx.save();
  for (const grid of grids) {
    ctx.fillStyle = grid.color || DEFAULT_LAYOUT_GRID_COLOR;
    for (const pg of pages) {
      for (const b of layoutGridBands(grid, pg)) {
        ctx.fillRect(sx(b.x), sy(b.y), b.w * zoom, b.h * zoom);
      }
    }
  }
  ctx.restore();
}
