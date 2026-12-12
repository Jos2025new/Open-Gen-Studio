import type { DesignDoc } from '../../engine/types';
import type { GuideAxis } from '../../engine/design/guides';

/** Ruler guides across the whole view; the one being dragged is skipped and shown dashed at its preview position. */
export function drawGuides(ctx: CanvasRenderingContext2D, guides: DesignDoc['guides'], preview: { axis: GuideAxis; index?: number; at: number } | null | undefined, sx: (v: number) => number, sy: (v: number) => number, size: { w: number; h: number }, pad = 0): void {
  ctx.save();
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#2fb8ff';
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

export const DEFAULT_GRID = 50;
/** Lines closer than this on screen are not drawn (and not snapped to). */
export const MIN_GRID_PX = 4;

/** A light grid over the page only, in screen space: skipped when its lines would be under 4 px apart. */
export function drawGrid(ctx: CanvasRenderingContext2D, page: { width: number; height: number }, step: number, sx: (v: number) => number, sy: (v: number) => number, zoom: number): void {
  if (!(step > 0) || step * zoom < MIN_GRID_PX) return;
  ctx.save();
  ctx.strokeStyle = 'rgba(128,128,128,0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  const y0 = Math.round(sy(0)), y1 = Math.round(sy(page.height)), x0 = Math.round(sx(0)), x1 = Math.round(sx(page.width));
  for (let v = step; v < page.width; v += step) { const x = Math.round(sx(v)) + 0.5; ctx.moveTo(x, y0); ctx.lineTo(x, y1); }
  for (let v = step; v < page.height; v += step) { const y = Math.round(sy(v)) + 0.5; ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
  ctx.stroke();
  ctx.restore();
}
