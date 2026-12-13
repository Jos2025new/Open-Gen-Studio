import type { DesignDoc, Page } from '../../engine/types';
import type { Box } from '../../engine/design/doc';
import { activePageOf, pagesOf } from '../../engine/design/pages';
import { checkerTile } from './stageSprites';
import { accentA, tok } from './stageTheme';

export interface StagePagesOpts {
  hidePages?: boolean;
  dpr: number;
  off: number;
  viewport?: Box;
}

/** World-space rectangle visible inside the stage canvas (including its overscan padding). */
export function viewportWorldBox(
  view: { x: number; y: number; zoom: number },
  size: { w: number; h: number },
  pad: number,
): Box {
  const z = Math.max(0.01, view.zoom);
  return {
    x: (-pad - view.x) / z,
    y: (-pad - view.y) / z,
    w: (size.w + pad * 2) / z,
    h: (size.h + pad * 2) / z,
  };
}

/** Clip the canvas context to the union of all page rectangles (when "Clip view to pages" is on). */
export function clipToPagesPath(ctx: CanvasRenderingContext2D, doc: DesignDoc): void {
  ctx.beginPath();
  for (const pg of pagesOf(doc)) ctx.rect(pg.x, pg.y, pg.width, pg.height);
  ctx.clip();
}

function drawPageShadow(ctx: CanvasRenderingContext2D, pg: Page, zoom: number): void {
  // 2-step subtle drop shadow (ambient + contact), scaled inversely with zoom so it looks crisp at any zoom.
  const z = Math.max(0.15, zoom);
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.16)';
  ctx.shadowBlur = 18 / z;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 6 / z;
  ctx.fillStyle = pg.background ?? '#ffffff';
  ctx.fillRect(pg.x, pg.y, pg.width, pg.height);

  ctx.shadowColor = 'rgba(0, 0, 0, 0.10)';
  ctx.shadowBlur = 3 / z;
  ctx.shadowOffsetY = 1 / z;
  ctx.fillRect(pg.x, pg.y, pg.width, pg.height);
  ctx.restore();
}

/** Paint every page's paper (with 2-step shadow, fill or checkerboard). Expects ctx in world space. */
export function drawPagePapers(
  ctx: CanvasRenderingContext2D,
  doc: DesignDoc,
  view: { x: number; y: number; zoom: number },
  opts: StagePagesOpts,
): void {
  if (opts.hidePages) return;
  const pages = pagesOf(doc);
  const { dpr, off } = opts;

  const vp = opts.viewport;
  for (const pg of pages) {
    if (vp && (pg.x + pg.width < vp.x || pg.x > vp.x + vp.w || pg.y + pg.height < vp.y || pg.y > vp.y + vp.h)) continue;
    drawPageShadow(ctx, pg, view.zoom);
    if (pg.background) {
      ctx.fillStyle = pg.background;
      ctx.fillRect(pg.x, pg.y, pg.width, pg.height);
    } else {
      ctx.save();
      ctx.beginPath();
      ctx.rect(pg.x, pg.y, pg.width, pg.height);
      ctx.clip();
      const pattern = ctx.createPattern(checkerTile(), 'repeat');
      if (pattern) {
        const sx = view.x + pg.x * view.zoom;
        const sy = view.y + pg.y * view.zoom;
        pattern.setTransform(new DOMMatrix().translate(sx, sy));
        ctx.setTransform(dpr, 0, 0, dpr, off, off);
        ctx.fillStyle = pattern;
        ctx.fillRect(sx, sy, pg.width * view.zoom, pg.height * view.zoom);
      }
      ctx.restore();
    }
  }
}

/** Paint crisp page outlines and labels (in screen space) on top of the canvas content. */
export function drawPageChrome(
  ctx: CanvasRenderingContext2D,
  doc: DesignDoc,
  view: { x: number; y: number; zoom: number },
  opts: StagePagesOpts,
): void {
  if (opts.hidePages) return;
  const pages = pagesOf(doc);
  if (pages.length <= 1) return;
  const activeId = activePageOf(doc).id;
  const borderColor = tok('--border', 'rgba(128,128,128,0.35)');
  const textColor = tok('--text-muted', '#888');
  const activeColor = accentA(0.85);

  ctx.save();
  ctx.setTransform(opts.dpr, 0, 0, opts.dpr, opts.off, opts.off);
  ctx.font = '500 11px system-ui, -apple-system, sans-serif';
  ctx.textBaseline = 'bottom';
  for (const pg of pages) {
    const x = view.x + pg.x * view.zoom;
    const y = view.y + pg.y * view.zoom;
    const w = pg.width * view.zoom;
    const h = pg.height * view.zoom;
    const isActive = pg.id === activeId;
    ctx.strokeStyle = isActive ? activeColor : borderColor;
    ctx.lineWidth = isActive ? 1.5 : 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.fillStyle = isActive ? activeColor : textColor;
    ctx.fillText(pg.name, x, y - 4);
  }
  ctx.restore();
}
