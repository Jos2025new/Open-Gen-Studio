import { useEffect, useRef, useSyncExternalStore } from 'react';
import {
  ChevronRight,
  Grid2x2,
  Maximize,
  Minus,
  Plus,
  RotateCcw,
  RotateCw,
  TrianglesCenterlineDashedHorizontal,
  TrianglesCenterlineDashedVertical,
} from '../ui/icons';
import type { DesignDoc } from '../../engine/types';
import { pagesBounds, pagesOf } from '../../engine/design/pages';
import { guideCount } from '../../engine/design/guides';
import { ensureBuffers, paintingLive, rasterVersion, subscribeRaster } from '../../engine/design/raster';
import { MAX_ZOOM, hasCameraTransform, normalizeAngle, screenToDocument, unprojectViewportDelta, type ViewCamera } from '../../engine/design/viewCoordinates';
import { setUi, useStore } from '../../store/store';
import { IconButton } from '../ui/primitives';
import { focusGuidesInPanel } from './GuidesCard';
import { InlineSlider } from './InlineControls';
import { dispatchStageCommand, useStageView } from './stageViewBus';
import { cancelRedraw, redrawWhenReleased } from './pointerGesture';
import { paintDocPreview, type SlicedPaint } from './thumbSlices';

/** The Navigator's world frame, shared by the picture and the click: every page (page 1 with its offset). */
export const navigatorFrame = (doc: DesignDoc) => pagesBounds(doc);

const NAV_W = 220;
const NAV_H = 120;
const NAV_PAD = 6;

export function navigatorMetrics(docW: number, docH: number, camera?: ViewCamera, W = NAV_W, H = NAV_H, pad = NAV_PAD) {
  const angle = normalizeAngle(camera?.rotate ?? 0);
  const rad = (angle * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  const rotW = Math.max(1, docW * c + docH * s);
  const rotH = Math.max(1, docW * s + docH * c);
  const scale = Math.min((W - pad * 2) / rotW, (H - pad * 2) / rotH);
  const dw = docW * scale;
  const dh = docH * scale;
  const ox = (W - dw) / 2;
  const oy = (H - dh) / 2;
  return { angle, scale, dw, dh, ox, oy, W, H };
}

/** Map a point in thumbnail canvas coordinates (0..W, 0..H) back into document coordinates, undoing camera rotate/flip. */
export function navigatorPointToDoc(cx: number, cy: number, docW: number, docH: number, camera?: ViewCamera, W = NAV_W, H = NAV_H) {
  const { scale, ox, oy } = navigatorMetrics(docW, docH, camera, W, H);
  const u = unprojectViewportDelta(cx - W / 2, cy - H / 2, camera);
  return {
    x: (W / 2 + u.x - ox) / scale,
    y: (H / 2 + u.y - oy) / scale,
  };
}

export function NavigatorModule({ doc }: { doc: DesignDoc }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<SlicedPaint | null>(null);
  const docCacheRef = useRef<HTMLCanvasElement | null>(null);
  const compositeRef = useRef<() => void>(() => undefined);
  const renderCacheRef = useRef<() => void>(() => undefined);
  const cacheTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCacheAtRef = useRef(0);
  const dragging = useRef(false);
  const snap = useStageView();
  const version = useSyncExternalStore(subscribeRaster, rasterVersion);
  const guidesShown = useStore((s) => s.ui.showGuides ?? true);
  const rulers = useStore((s) => s.ui.rulers ?? false);

  const view = snap.docId === doc.id ? snap.view : { zoom: 1, x: 0, y: 0 };
  const stageSize = snap.docId === doc.id ? snap.size : { w: 800, h: 600 };
  const angle = normalizeAngle(view.rotate ?? 0);
  const cameraActive = hasCameraTransform(view);
  const nGuides = guideCount(doc);

  useEffect(() => {
    void ensureBuffers(doc.layers);
  }, [doc.layers]);

  useEffect(() => () => {
    cancelRedraw(docCacheRef);
    previewRef.current?.cancel();
    if (cacheTimerRef.current) {
      clearTimeout(cacheTimerRef.current);
      cacheTimerRef.current = null;
    }
    if (docCacheRef.current) {
      docCacheRef.current.width = 0;
      docCacheRef.current.height = 0;
      docCacheRef.current = null;
    }
  }, []);

  // Render document layers into an offscreen cache only when doc/raster changes (never on pan/zoom frames).
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const renderCache = () => {
      const cache = docCacheRef.current ?? document.createElement('canvas');
      docCacheRef.current = cache;
      const maxSide = 220, frame = navigatorFrame(doc);
      const ratio = Math.min(maxSide / Math.max(1, frame.w), maxSide / Math.max(1, frame.h), 1);
      const cw = Math.max(1, Math.round(frame.w * ratio));
      const ch = Math.max(1, Math.round(frame.h * ratio));
      if (cache.width !== cw || cache.height !== ch) {
        cache.width = cw;
        cache.height = ch;
      }
      // A large scene paints in slices and swaps in when complete (thumbSlices.ts).
      previewRef.current?.cancel();
      previewRef.current = paintDocPreview(cache, doc, () => { lastCacheAtRef.current = Date.now(); compositeRef.current(); }, frame);
    };
    renderCacheRef.current = renderCache;
    if (paintingLive()) {
      if (!cacheTimerRef.current) {
        const wait = lastCacheAtRef.current ? Math.max(0, 100 - (Date.now() - lastCacheAtRef.current)) : 100;
        cacheTimerRef.current = setTimeout(() => {
          cacheTimerRef.current = null;
          renderCacheRef.current();
          compositeRef.current();
        }, wait);
      }
      return;
    }
    if (cacheTimerRef.current) {
      clearTimeout(cacheTimerRef.current);
      cacheTimerRef.current = null;
    }
    // During a drag the whole-document thumbnail waits for the release (pointerGesture.ts).
    redrawWhenReleased(docCacheRef, () => { renderCacheRef.current(); compositeRef.current(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id, doc.width, doc.height, doc.background, doc.layers, doc.pages, doc.page1, version]);

  // Fast composite: draw cached document bitmap + viewport frame on view/camera changes.
  useEffect(() => {
    const composite = () => {
      const el = canvasRef.current;
      const ctx = el?.getContext('2d');
      if (!el || !ctx) return;
      const pages = pagesOf(doc);
      // The same frame as the cache and as a click (panToClient): all pages, page 1 with its offset.
      const bounds = navigatorFrame(doc), multi = pages.length > 1 || bounds.x !== 0 || bounds.y !== 0;
      const { scale, dw, dh, ox, oy, W, H } = navigatorMetrics(bounds.w, bounds.h, view, el.width, el.height);
      ctx.clearRect(0, 0, W, H);

      ctx.save();
      ctx.translate(W / 2, H / 2);
      if (angle) ctx.rotate((angle * Math.PI) / 180);
      if (view.flipX || view.flipY) ctx.scale(view.flipX ? -1 : 1, view.flipY ? -1 : 1);
      ctx.translate(-W / 2, -H / 2);

      const cache = docCacheRef.current, cached = !!cache && cache.width > 0 && cache.height > 0;
      if (!multi && cached) {
        ctx.drawImage(cache, ox, oy, dw, dh);
      } else if (multi) {
        for (const pg of pages) {
          const px = ox + (pg.x - bounds.x) * scale;
          const py = oy + (pg.y - bounds.y) * scale;
          const pw = pg.width * scale;
          const ph = pg.height * scale;
          ctx.fillStyle = pg.background && pg.background !== 'transparent' ? pg.background : '#1f2329';
          ctx.fillRect(px, py, pw, ph);
          ctx.strokeStyle = 'rgba(255,255,255,0.28)';
          ctx.lineWidth = 1;
          ctx.strokeRect(px + 0.5, py + 0.5, Math.max(0, pw - 1), Math.max(0, ph - 1));
        }
        // The content over the papers (the cache holds the layers only for this frame).
        if (cached) ctx.drawImage(cache, ox, oy, dw, dh);
      } else {
        ctx.fillStyle = doc.background && doc.background !== 'transparent' ? doc.background : '#1f2329';
        ctx.fillRect(ox, oy, dw, dh);
      }

      if (!multi) {
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 1;
        ctx.strokeRect(ox + 0.5, oy + 0.5, dw - 1, dh - 1);
      }

      // Visible screen viewport polygon mapped into document coordinates so the frame stays screen-aligned at any angle/flip.
      const origin = { left: 0, top: 0, width: stageSize.w, height: stageSize.h };
      const corners = [
        screenToDocument({ x: 0, y: 0 }, view, origin),
        screenToDocument({ x: stageSize.w, y: 0 }, view, origin),
        screenToDocument({ x: stageSize.w, y: stageSize.h }, view, origin),
        screenToDocument({ x: 0, y: stageSize.h }, view, origin),
      ];
      ctx.beginPath();
      corners.forEach((pt, i) => {
        const px = ox + (pt.x - bounds.x) * scale;
        const py = oy + (pt.y - bounds.y) * scale;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fillStyle = 'rgba(96, 165, 250, 0.12)';
      ctx.fill();
      ctx.strokeStyle = '#60a5fa';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    };
    compositeRef.current = composite;
    composite();
  }, [doc, version, view, stageSize, angle]);

  const panToClient = (clientX: number, clientY: number) => {
    const el = canvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const cx = ((clientX - rect.left) / rect.width) * el.width;
    const cy = ((clientY - rect.top) / rect.height) * el.height;
    const bounds = navigatorFrame(doc);
    const pt = navigatorPointToDoc(cx, cy, bounds.w, bounds.h, view, el.width, el.height);
    dispatchStageCommand({ kind: 'centerOn', x: pt.x + bounds.x, y: pt.y + bounds.y });
  };

  const bothOverlays = guidesShown && rulers;
  const partialOverlays = !cameraActive && (guidesShown !== rulers);
  const overlayActive = cameraActive ? guidesShown : bothOverlays;
  const overlayLabel = cameraActive
    ? `${guidesShown ? 'Hide' : 'Show'} guides (rulers hidden while rotated/flipped — reset orientation to show rulers)`
    : bothOverlays
      ? 'Hide rulers & guides'
      : partialOverlays
        ? 'Show both rulers & guides'
        : 'Show rulers & guides';

  return (
    <div className="nav-module">
      <div className="nav-toolbar" role="toolbar" aria-label="Canvas view controls">
        <IconButton
          icon={TrianglesCenterlineDashedHorizontal}
          label="Flip view horizontally (non-destructive)"
          size="sm"
          active={Boolean(view.flipX)}
          aria-pressed={Boolean(view.flipX)}
          onClick={() => dispatchStageCommand({ kind: 'camera', patch: { flipX: !view.flipX } })}
        />
        <IconButton
          icon={TrianglesCenterlineDashedVertical}
          label="Flip view vertically (non-destructive)"
          size="sm"
          active={Boolean(view.flipY)}
          aria-pressed={Boolean(view.flipY)}
          onClick={() => dispatchStageCommand({ kind: 'camera', patch: { flipY: !view.flipY } })}
        />
        <IconButton
          icon={RotateCcw}
          label="Rotate view 15° counter-clockwise"
          size="sm"
          onClick={() => dispatchStageCommand({ kind: 'camera', patch: { rotate: normalizeAngle(angle - 15) } })}
        />
        <IconButton
          icon={RotateCw}
          label="Rotate view 15° clockwise"
          size="sm"
          onClick={() => dispatchStageCommand({ kind: 'camera', patch: { rotate: normalizeAngle(angle + 15) } })}
        />
        <IconButton
          icon={Grid2x2}
          label={overlayLabel}
          size="sm"
          active={overlayActive}
          aria-pressed={overlayActive}
          onClick={() => {
            if (cameraActive) {
              setUi({ showGuides: !guidesShown });
              return;
            }
            const next = !bothOverlays;
            setUi({ showGuides: next, rulers: next });
          }}
        />
        <IconButton
          icon={Maximize}
          label={cameraActive ? 'Reset view orientation & fit' : 'Fit canvas'}
          size="sm"
          active={cameraActive}
          onClick={() => {
            if (cameraActive) dispatchStageCommand({ kind: 'resetCamera' });
            dispatchStageCommand({ kind: 'fit' });
          }}
        />
      </div>

      <div className="nav-preview-wrap">
        <canvas
          ref={canvasRef}
          width={NAV_W}
          height={NAV_H}
          className="nav-preview-canvas"
          aria-label="Canvas navigator preview"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            dragging.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            panToClient(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (!dragging.current) return;
            panToClient(e.clientX, e.clientY);
          }}
          onPointerUp={() => { dragging.current = false; }}
          onPointerCancel={() => { dragging.current = false; }}
        />
        {cameraActive && (
          <button
            type="button"
            className="nav-camera-badge num"
            title="Click to reset view rotation & flip"
            onClick={() => dispatchStageCommand({ kind: 'resetCamera' })}
          >
            {angle ? `${angle}°` : ''}
            {view.flipX ? ' ↔' : ''}
            {view.flipY ? ' ↕' : ''}
          </button>
        )}
      </div>

      <div className="nav-zoom-bar">
        <IconButton
          icon={Minus}
          label="Zoom out"
          size="sm"
          onClick={() => dispatchStageCommand({ kind: 'setZoom', zoom: view.zoom * 0.8 })}
        />
        <div className="nav-zoom-slider">
          <InlineSlider
            label="Zoom"
            min={0.05}
            max={MAX_ZOOM}
            scale={100}
            unit="%"
            log
            value={Math.min(MAX_ZOOM, Math.max(0.05, view.zoom))}
            onChange={(z) => dispatchStageCommand({ kind: 'setZoom', zoom: z })}
          />
        </div>
        <IconButton
          icon={Plus}
          label="Zoom in"
          size="sm"
          onClick={() => dispatchStageCommand({ kind: 'setZoom', zoom: view.zoom * 1.25 })}
        />
      </div>

      <div className="nav-guides-row" role="group" aria-label="Guides & rulers">
        <button
          type="button"
          className={`nav-guides-more${nGuides > 0 ? ' num' : ''}`}
          aria-label="Open Guides & rulers panel"
          title="Lock, snap & exact guide positions in Transform & Page"
          onClick={() => focusGuidesInPanel()}
        >
          <span>{nGuides > 0 ? `Guides · ${nGuides}…` : 'Guides…'}</span>
          <ChevronRight size={11} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
