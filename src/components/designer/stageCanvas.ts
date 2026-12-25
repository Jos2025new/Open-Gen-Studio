import { DEFAULT_GRID, drawGrid, drawGuides, drawLayoutGrids, GRID_SNAP_COLOR } from './drawGuides';
import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react';
import { hasCameraTransform, stageCanvasPadding } from '../../engine/design/viewCoordinates';
import type { Layer } from '../../engine/types';
import { drawStroke } from '../../engine/design/brushTextures';
import { drawDoc, drawLayer, layerBox } from '../../engine/design/render';
import { unionBox } from '../../engine/design/doc';
import { drawEditMarquee } from './StageEditMarquee';
import { worldPoints } from '../../engine/design/strokes';
import { drawTransformOverlay } from './stageSprites';
import { clipToPagesPath, stageNeedsInfinite, drawPageChrome, drawPagePapers, viewportWorldBox } from './stagePages';
import { activePageOf, hasMultiplePages, pagesBounds } from '../../engine/design/pages';
import { outlinePicked } from './stageObjMove';
import { paintGradient } from '../../engine/design/gradient';
import { pickedIn } from '../../engine/design/objectSelection';
import { layerObjects, objectsBox } from '../../engine/design/objectOps';
import { getSelection } from '../../engine/design/pixelSelection';
import { drawSelect } from './StageSelect';
import type { StageState } from './stageState';
import type { ToolDescriptor } from './tools/types';
import { drawShapePreview } from './tools/shape';
import { tok, accentA } from './stageTheme';
import { applyProofLutRgba8, parseAlarmRgb } from '../../engine/color/proofEngine';
import { peekProofLut, useProofView } from '../../engine/color/proofStore';
import { recordPrecisionRender, usePrecisionStage } from '../../engine/design/precisionCompositionStage';
import { precisionUsesLinear } from '../../engine/color/linearPipeline';
import { resolveDocColor } from '../../engine/color/profiles';
import { ensureDevelopBeforeCanvas, getDevelopBeforeCanvas, getDevelopVersion, subscribeDevelop } from '../../engine/color/developEngine';
import { useViewportDisplay } from '../../lib/viewportDisplay';
import { useStore } from '../../store/store';

let proofScratch: HTMLCanvasElement | null = null;
function getProofScratch(w: number, h: number): HTMLCanvasElement {
  if (!proofScratch) proofScratch = document.createElement('canvas');
  if (proofScratch.width !== w || proofScratch.height !== h) {
    proofScratch.width = w;
    proofScratch.height = h;
  }
  return proofScratch;
}

export function useStageCanvas(state: StageState, { objectEditing, curveHandles }: ToolDescriptor) {
  const {
    canvasRef, size, view, doc, active, tool, preview, brush, shapeStyle, editingText, rv, live, objPick,
    editLayers, shiftDown, lineartMode, selectedCurve, picked, guideLines, selectMode, selVersion, selDraft,
    editMarquee, rulers, guidesShown, guidesLocked, guidePreview, paintFrame, targetSig, dismissed,
    handleMode, pivot, hoverHandle, shapeEditing, gradientSpec, handles, tBox, drag, modsHeld,
  } = state;
  const { view: proofView, version: proofVersion } = useProofView(doc.id);
  const precision = usePrecisionStage(doc, rv, editingText);
  const uiGrid = useStore((s) => (s.ui.showGrid && !state.board ? s.ui.gridSize ?? DEFAULT_GRID : 0));
  const grid = !state.board && doc.grid
    ? (doc.grid.visible === false ? 0 : doc.grid.size ?? DEFAULT_GRID)
    : uiGrid;
  const beforeAfter = useStore((s) => Boolean(s.ui.designerBeforeAfter)) && !state.board;
  const clipViewToPages = useStore((s) => Boolean(s.ui.clipViewToPages)) && !state.board;
  const hidePages = useStore((s) => Boolean(s.ui.hidePages));
  const stageBg = useStore((s) => s.ui.stageBg ?? null);
  const developVersion = useSyncExternalStore(subscribeDevelop, getDevelopVersion, getDevelopVersion);
  const vpDisplay = useViewportDisplay();
  const wireframe = !state.board && vpDisplay.wireframe;
  const fxEnabled = state.board || vpDisplay.fxEnabled;
  const overlays = state.board || vpDisplay.overlays;

  // Pre-warm Before/After untouched source canvases in the background after a cold reload
  // so toggling Before/After paints the original immediately (deduplicated via inFlightBefore).
  useEffect(() => {
    for (const layer of doc.layers) {
      if (layer.type === 'raster' && layer.develop && !getDevelopBeforeCanvas(layer)) {
        void ensureDevelopBeforeCanvas(layer).catch(() => undefined);
      }
    }
  }, [doc.layers, beforeAfter]);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const pad = stageCanvasPadding(size, view);
    const cw = size.w + pad * 2;
    const ch = size.h + pad * 2;
    const off = pad * dpr;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, off, off);
    ctx.clearRect(-pad, -pad, cw, ch);
    ctx.save();
    ctx.translate(view.x, view.y);
    ctx.scale(view.zoom, view.zoom);
    // Paint every page paper (2-step shadow, fill or checkerboard) on the infinite canvas.
    const pageOpts = { hidePages, dpr, off, stageBg };
    const viewport = viewportWorldBox(view, size, pad);
    drawPagePapers(ctx, doc, view, { ...pageOpts, viewport });
    // Embedded whiteboard always uses the infinite Inkscape-style pasteboard; full Designer uses stageNeedsInfinite(doc).
    const useInfinite = Boolean(state.board) || stageNeedsInfinite(doc);
    const drawPage = (target: CanvasRenderingContext2D) => {
      if (beforeAfter) {
        // Render-only Before comparison: draw non-FX layers directly, substituting developed raster layers
        // with their untouched before-canvas without mutating raster buffers (no rv loop, no IDB write, no Undo).
        target.save();
        if (clipViewToPages) clipToPagesPath(target, doc);
        for (const layer of doc.layers) {
          if (!layer.visible || layer.opacity <= 0 || layer.type === 'fx' || layer.id === editingText) continue;
          if (layer.type === 'raster' && layer.develop) {
            const orig = getDevelopBeforeCanvas(layer);
            if (orig && orig.width && orig.height) {
              target.save();
              target.globalAlpha = layer.opacity;
              if (layer.transform) target.transform(...layer.transform);
              target.drawImage(orig, layer.x, layer.y, layer.width, layer.height);
              target.restore();
              continue;
            }
            void ensureDevelopBeforeCanvas(layer).catch(() => undefined);
          }
          drawLayer(target, layer, false, { skipFx: !fxEnabled });
        }
        target.restore();
        return;
      }
      if (precision.frame && !wireframe && fxEnabled) {
        if (useInfinite && !clipViewToPages) {
          // Paint off-page infinite pasteboard content first, then overlay the linear high-precision page frame on (0,0,W,H).
          target.save();
          drawDoc(target, doc, { hideLayerId: editingText ?? undefined, unclipped: true, viewport });
          target.restore();
        }
        target.drawImage(precision.frame.canvas, 0, 0);
        recordPrecisionRender(doc.id, precision.frame.backend);
      } else {
        target.save();
        if (clipViewToPages) clipToPagesPath(target, doc);
        const drawOpts = {
          hideLayerId: editingText ?? undefined,
          ...(useInfinite ? { unclipped: true, viewport } : {}),
          ...(wireframe ? { wireframe: true, skipFx: true } : !fxEnabled ? { skipFx: true } : {}),
        };
        drawDoc(target, doc, drawOpts);
        target.restore();
        if (!wireframe && fxEnabled) {
          recordPrecisionRender(doc.id, 'canvas2d', precisionUsesLinear(resolveDocColor(doc).precision)
            ? precision.error ?? 'High-precision composition pending' : null);
        }
      }
    };
    const proofLut = peekProofLut(doc, proofView);
    if (proofLut && (proofView.enabled || proofView.gamutWarning)) {
      const scratch = getProofScratch(canvas.width, canvas.height);
      const sctx = scratch.getContext('2d', { willReadFrequently: true });
      if (sctx) {
        sctx.setTransform(1, 0, 0, 1, 0, 0);
        sctx.clearRect(0, 0, scratch.width, scratch.height);
        sctx.save();
        sctx.setTransform(dpr, 0, 0, dpr, off, off);
        sctx.translate(view.x, view.y);
        sctx.scale(view.zoom, view.zoom);
        drawPage(sctx);
        sctx.restore();
        const pb = pagesBounds(doc);
        const x0 = Math.max(0, Math.floor(off + (view.x + pb.x * view.zoom) * dpr));
        const y0 = Math.max(0, Math.floor(off + (view.y + pb.y * view.zoom) * dpr));
        const x1 = Math.min(scratch.width, Math.ceil(off + (view.x + (pb.x + pb.w) * view.zoom) * dpr));
        const y1 = Math.min(scratch.height, Math.ceil(off + (view.y + (pb.y + pb.h) * view.zoom) * dpr));
        if (x1 > x0 && y1 > y0) {
          const img = sctx.getImageData(x0, y0, x1 - x0, y1 - y0);
          applyProofLutRgba8(img.data, proofLut, {
            proofEnabled: proofView.enabled,
            gamutWarning: proofView.gamutWarning,
            alarmRgb: parseAlarmRgb(proofView.alarmColor),
          });
          sctx.putImageData(img, x0, y0);
        }
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(scratch, 0, 0);
        ctx.restore();
      } else {
        drawPage(ctx);
      }
    } else {
      drawPage(ctx);
    }
    // Gradient being dragged: drawn live over the page, as it will land.
    if (preview?.kind === 'gradient') paintGradient(ctx, doc, gradientSpec, preview.x0, preview.y0, preview.x1, preview.y1, getSelection(doc.id));
    if (overlays) drawSelect(ctx, doc, view, selDraft, modsHeld.current);
    // Single-page outline (multi-page docs draw every page's real frame in drawPageChrome, avoiding a ghost box at 0,0).
    if (!hasMultiplePages(doc) && (overlays || wireframe)) {
      const ap = activePageOf(doc);
      ctx.strokeStyle = tok('--border-strong', '#55555e');
      ctx.lineWidth = 1 / view.zoom;
      ctx.strokeRect(ap.x, ap.y, ap.width, ap.height);
    }
    if (live) drawStroke(ctx, live);
    ctx.restore();

    // Overlays in screen space.
    // The document context has been restored: draw the marquee in screen space here so its
    // view offset and zoom are applied exactly once, like the other screen-space overlays.
    if (editMarquee) drawEditMarquee(ctx, editMarquee, view);
    const sx = (x: number) => view.x + x * view.zoom;
    const sy = (y: number) => view.y + y * view.zoom;
    if (overlays) {
      if (grid) drawGrid(ctx, doc, grid, sx, sy, view.zoom, size);
      // Ruler guides across the whole view (the one being dragged replaces its saved position).
      if (guidesShown) drawGuides(ctx, doc.guides, guidePreview, sx, sy, size, pad);
      // Snap guides: the line the moving layer sticks to, across the view.
      const g = guideLines;
      if (g.x != null || g.y != null) {
        ctx.save();
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        // A grid line is drawn in teal, apart from guides, page edges and layer alignments (magenta).
        if (g.x != null) { ctx.strokeStyle = g.grid?.x ? GRID_SNAP_COLOR : '#ff4fd8'; ctx.beginPath(); ctx.moveTo(Math.round(sx(g.x)) + 0.5, -pad); ctx.lineTo(Math.round(sx(g.x)) + 0.5, size.h + pad); ctx.stroke(); }
        if (g.y != null) { ctx.strokeStyle = g.grid?.y ? GRID_SNAP_COLOR : '#ff4fd8'; ctx.beginPath(); ctx.moveTo(-pad, Math.round(sy(g.y)) + 0.5); ctx.lineTo(size.w + pad, Math.round(sy(g.y)) + 0.5); ctx.stroke(); }
        ctx.restore();
      }
    }
    // Several layers picked: each one's box (dashed) and the box around all of them.
    if (picked.length > 1 && !editingText) {
      const boxes = picked.map((id) => doc.layers.find((l) => l.id === id)).filter((l): l is Layer => Boolean(l && l.visible)).map((l) => layerBox(l)).filter((b): b is NonNullable<typeof b> => Boolean(b));
      ctx.save();
      ctx.strokeStyle = accentA(0.75);
      ctx.setLineDash([5, 4]);
      for (const b of boxes) ctx.strokeRect(sx(b.x) + 0.5, sy(b.y) + 0.5, b.w * view.zoom, b.h * view.zoom);
      const all = unionBox(boxes);
      ctx.setLineDash([]);
      ctx.strokeStyle = accentA(0.35);
      if (all) ctx.strokeRect(sx(all.x) - 3.5, sy(all.y) - 3.5, all.w * view.zoom + 7, all.h * view.zoom + 7);
      ctx.restore();
    }
    // Framed by the two-tone box: no accent outline on top.
    const framed = !!tBox && (handles.length > 0 || shapeEditing) && !editingText;
    if (active && active.visible && !editingText && drag.current?.kind !== 'xform') {
      const objectsMode = objectEditing && !editLayers && !shiftDown;
      const objects = objectsMode ? layerObjects(active) : [];
      if (objectsMode && objects.length && !dismissed) {
        // Objects mode: every object of the active layer faintly, the picked ones in the accent; no layer handles.
        const ids = pickedIn(objPick, active.id);
        ctx.save();
        ctx.lineWidth = 1;
        for (const o of objects) {
          const on = ids.includes(o.id);
          if (on && framed) continue;
          ctx.strokeStyle = on ? accentA() : accentA(0.28);
          ctx.strokeRect(sx(o.box.x) + 0.5, sy(o.box.y) + 0.5, o.box.w * view.zoom, o.box.h * view.zoom);
        }
        const all = ids.length > 1 ? objectsBox(active, ids) : null;
        if (all && !framed) {
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = accentA(0.55);
          ctx.strokeRect(sx(all.x) - 3.5, sy(all.y) - 3.5, all.w * view.zoom + 7, all.h * view.zoom + 7);
        }
        ctx.restore();
      } else {
        const b = layerBox(active);
        if (b && !framed && !dismissed) {
          ctx.strokeStyle = accentA();
          ctx.lineWidth = 1;
          ctx.strokeRect(sx(b.x) + 0.5, sy(b.y) + 0.5, b.w * view.zoom, b.h * view.zoom);
        }
      }
    }
    if (objectEditing && !editLayers && !shiftDown && !editingText && !framed) outlinePicked(ctx, doc, objPick, active?.id, accentA(), (b) => [sx(b.x) + 0.5, sy(b.y) + 0.5, b.w * view.zoom, b.h * view.zoom]);
    // Transform handles and box (stageSprites.ts: drawTransformOverlay).
    const xformLive = drag.current?.kind === 'xform' && drag.current.op !== 'pivot' ? drag.current : null;
    if (tBox && (xformLive || ((handles.length || shapeEditing) && !editingText))) drawTransformOverlay(ctx, { x: sx(tBox.x), y: sy(tBox.y), w: tBox.w * view.zoom, h: tBox.h * view.zoom }, xformLive && { op: xformLive.op, x: sx(xformLive.cx), y: sy(xformLive.cy) }, handles.map((h) => ({ ...h, x: sx(h.x), y: sy(h.y) })), handleMode === 'scale', hoverHandle, accentA());
    if ((objectEditing || (curveHandles === 'edit' && lineartMode === 'edit')) && active?.type === 'vector' && active.visible && !active.locked && selectedCurve?.layerId === active.id) {
      const stroke = active.strokes?.find((s) => s.id === selectedCurve.strokeId);
      if (stroke) {
        ctx.strokeStyle = accentA();
        ctx.lineWidth = 1;
        ctx.beginPath();
        worldPoints(stroke).forEach(([x, y], i) => i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y)));
        ctx.stroke();
        for (const i of selectedCurve.handles) {
          const point = worldPoints(stroke)[i];
          if (!point) continue;
          ctx.beginPath();
          ctx.arc(sx(point[0]), sy(point[1]), 4, 0, Math.PI * 2);
          ctx.fillStyle = i === 0 || i === stroke.points.length - 1 ? accentA() : tok('--surface', '#18181c');
          ctx.fill(); ctx.stroke();
        }
      }
    }
    if (preview?.kind === 'gradient') {
      // The drag line with its two ends, so the direction and length read clearly.
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(sx(preview.x0), sy(preview.y0));
      ctx.lineTo(sx(preview.x1), sy(preview.y1));
      ctx.strokeStyle = '#16161a';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();
      for (const [x, y] of [[preview.x0, preview.y0], [preview.x1, preview.y1]]) {
        ctx.beginPath();
        ctx.arc(sx(x), sy(y), 4, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
    if (preview?.kind === 'shape') drawShapePreview(ctx, view, preview, shapeStyle);
    if (overlays && !state.board && doc.layoutGrids?.length) drawLayoutGrids(ctx, doc, sx, sy, view.zoom);
    drawPageChrome(ctx, doc, view, { ...pageOpts, showLabels: Boolean(hasCameraTransform(view)) });
  }, [doc, size, view, active, tool, preview, brush.size, shapeStyle, editingText, rv, live, objPick, editLayers, shiftDown, lineartMode, selectedCurve, picked.join(), guideLines, selectMode, selVersion, selDraft, editMarquee, rulers, guidesShown, guidesLocked, guidePreview, grid, paintFrame, objectEditing, curveHandles, targetSig, dismissed, handleMode, pivot, hoverHandle, shapeEditing, gradientSpec.shape, gradientSpec.mode, gradientSpec.color, gradientSpec.color2, gradientSpec.reverse, gradientSpec.opacity, proofVersion, precision.frame, precision.error, beforeAfter, developVersion, clipViewToPages, hidePages, stageBg, wireframe, fxEnabled, overlays]);
}
