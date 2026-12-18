import type { Layer, VectorShape } from '../types';
import { shownLayer } from './objectGroupTree';
import { pathTransform } from './path';
import { cornerRadii, rectBox, traceRoundRect } from './shapeLook';
import { shapeMatrix } from './shapeTransform';
import { layoutText } from './textLayout';
import { cachedPath2D, shapesIn, visibleArea } from './vectorScene';

const WIREFRAME_STROKE = 'rgba(96, 165, 250, 0.9)';
const WIREFRAME_CROSS = 'rgba(96, 165, 250, 0.45)';

function hairlineWidth(ctx: CanvasRenderingContext2D): number {
  const m = ctx.getTransform();
  return 1 / Math.max(1e-4, Math.hypot(m.a, m.b));
}

function drawWireframeBox(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.lineWidth = hairlineWidth(ctx);
  ctx.setLineDash([]);
  ctx.strokeStyle = WIREFRAME_STROKE;
  ctx.strokeRect(x, y, w, h);
  ctx.strokeStyle = WIREFRAME_CROSS;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y + h);
  ctx.moveTo(x + w, y);
  ctx.lineTo(x, y + h);
  ctx.stroke();
}

export function drawWireframeShape(ctx: CanvasRenderingContext2D, s: VectorShape): void {
  ctx.save();
  let p: Path2D | undefined;
  if (s.type === 'path') {
    if (!s.d) { ctx.restore(); return; }
    const t = pathTransform(s);
    if (s.rot) { const m = shapeMatrix(s); ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]); }
    ctx.transform(t.sx, 0, 0, t.sy, t.tx, t.ty);
    p = cachedPath2D(s.d);
  } else {
    if (s.rot) { const m = shapeMatrix(s); ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]); }
    ctx.beginPath();
    if (s.type === 'rect') {
      const r = cornerRadii(s), b = rectBox(s);
      if (s.rx == null && s.ry == null && !s.smooth) ctx.roundRect(b.x, b.y, b.w, b.h, r.rx);
      else traceRoundRect(ctx, b, r.rx, r.ry, false, s.smooth);
    } else if (s.type === 'ellipse') {
      ctx.ellipse(s.x + s.w / 2, s.y + s.h / 2, Math.abs(s.w / 2), Math.abs(s.h / 2), 0, 0, Math.PI * 2);
    } else {
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x + s.w, s.y + s.h);
    }
  }
  ctx.strokeStyle = WIREFRAME_STROKE;
  ctx.lineWidth = hairlineWidth(ctx);
  ctx.setLineDash([]);
  if (p) ctx.stroke(p);
  else ctx.stroke();
  ctx.restore();
}

export function drawWireframeLayer(ctx: CanvasRenderingContext2D, l: Layer): void {
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  if (l.transform && l.type !== 'vector') ctx.transform(...l.transform);
  if (l.type === 'raster') {
    drawWireframeBox(ctx, l.x, l.y, l.width, l.height);
    return;
  }
  if (l.type === 'text') {
    const t = layoutText(l);
    drawWireframeBox(ctx, l.x, l.y, t.width, t.height);
    return;
  }
  if (l.type !== 'vector') return;
  const sh = shownLayer(l);
  shapesIn(sh.shapes, visibleArea(ctx)).forEach((s) => drawWireframeShape(ctx, s));
  if (!l.strokes?.length) return;
  ctx.strokeStyle = WIREFRAME_STROKE;
  ctx.lineWidth = hairlineWidth(ctx);
  ctx.setLineDash([]);
  for (const st of l.strokes) {
    if (!st.points.length) continue;
    ctx.beginPath();
    st.points.forEach((pt, idx) => (idx ? ctx.lineTo(pt[0], pt[1]) : ctx.moveTo(pt[0], pt[1])));
    ctx.stroke();
  }
}
