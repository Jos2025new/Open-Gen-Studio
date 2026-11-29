import { useEffect, useRef, useSyncExternalStore } from 'react';
import {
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
import { drawLayer } from '../../engine/design/render';
import { ensureBuffers, rasterVersion, subscribeRaster } from '../../engine/design/raster';
import { MAX_ZOOM, hasCameraTransform, normalizeAngle } from '../../engine/design/viewCoordinates';
import { setUi, useStore } from '../../store/store';
import { IconButton } from '../ui/primitives';
import { InlineSlider } from './InlineControls';
import { dispatchStageCommand, useStageView } from './stageViewBus';

const MIN_LOG = Math.log(0.05);
const MAX_LOG = Math.log(MAX_ZOOM);

function zoomToSlider(zoom: number): number {
  const clamped = Math.min(MAX_ZOOM, Math.max(0.05, zoom));
  return (Math.log(clamped) - MIN_LOG) / (MAX_LOG - MIN_LOG);
}

function sliderToZoom(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return Math.exp(MIN_LOG + clamped * (MAX_LOG - MIN_LOG));
}

export function NavigatorModule({ doc }: { doc: DesignDoc }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragging = useRef(false);
  const snap = useStageView();
  const version = useSyncExternalStore(subscribeRaster, rasterVersion);
  const guidesShown = useStore((s) => s.ui.showGuides ?? true);
  const rulers = useStore((s) => s.ui.rulers ?? false);

  const view = snap.docId === doc.id ? snap.view : { zoom: 1, x: 0, y: 0 };
  const stageSize = snap.docId === doc.id ? snap.size : { w: 800, h: 600 };
  const angle = normalizeAngle(view.rotate ?? 0);
  const cameraActive = hasCameraTransform(view);

  useEffect(() => {
    void ensureBuffers(doc.layers);
  }, [doc.layers]);

  // Draw live thumbnail of the document.
  useEffect(() => {
    const el = canvasRef.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const W = el.width, H = el.height;
    ctx.clearRect(0, 0, W, H);
    const pad = 6;
    const scale = Math.min((W - pad * 2) / doc.width, (H - pad * 2) / doc.height);
    const dw = doc.width * scale;
    const dh = doc.height * scale;
    const ox = (W - dw) / 2;
    const oy = (H - dh) / 2;

    ctx.save();
    ctx.translate(W / 2, H / 2);
    if (angle) ctx.rotate((angle * Math.PI) / 180);
    if (view.flipX || view.flipY) ctx.scale(view.flipX ? -1 : 1, view.flipY ? -1 : 1);
    ctx.translate(-W / 2, -H / 2);

    // Page backdrop
    ctx.fillStyle = doc.background && doc.background !== 'transparent' ? doc.background : '#1f2329';
    ctx.fillRect(ox, oy, dw, dh);

    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, dw, dh);
    ctx.clip();
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);
    for (const layer of doc.layers) {
      if (!layer.visible || layer.type === 'fx') continue;
      ctx.save();
      ctx.globalAlpha = layer.opacity;
      drawLayer(ctx, layer);
      ctx.restore();
    }
    ctx.restore();

    // Subtle page border
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(ox + 0.5, oy + 0.5, dw - 1, dh - 1);

    // Viewport rectangle in document coordinates
    const vx0 = -view.x / view.zoom;
    const vy0 = -view.y / view.zoom;
    const vw = stageSize.w / view.zoom;
    const vh = stageSize.h / view.zoom;
    const rx = ox + vx0 * scale;
    const ry = oy + vy0 * scale;
    const rw = vw * scale;
    const rh = vh * scale;
    ctx.strokeStyle = '#60a5fa';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.fillStyle = 'rgba(96, 165, 250, 0.12)';
    ctx.fillRect(rx, ry, rw, rh);
    ctx.restore();
  }, [doc, version, view, stageSize, angle]);

  const panToClient = (clientX: number, clientY: number) => {
    const el = canvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 6;
    const scale = Math.min((el.width - pad * 2) / doc.width, (el.height - pad * 2) / doc.height);
    const dw = doc.width * scale;
    const dh = doc.height * scale;
    const ox = (el.width - dw) / 2;
    const oy = (el.height - dh) / 2;
    const cx = ((clientX - rect.left) / rect.width) * el.width;
    const cy = ((clientY - rect.top) / rect.height) * el.height;
    const docX = (cx - ox) / scale;
    const docY = (cy - oy) / scale;
    dispatchStageCommand({ kind: 'centerOn', x: docX, y: docY });
  };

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
          label={guidesShown || rulers ? 'Hide rulers & guides' : 'Show rulers & guides'}
          size="sm"
          active={guidesShown || rulers}
          aria-pressed={guidesShown || rulers}
          onClick={() => {
            const next = !(guidesShown && rulers);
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
          width={220}
          height={120}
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
            min={0}
            max={1}
            step={0.005}
            value={zoomToSlider(view.zoom)}
            onChange={(t) => dispatchStageCommand({ kind: 'setZoom', zoom: sliderToZoom(t) })}
          />
        </div>
        <IconButton
          icon={Plus}
          label="Zoom in"
          size="sm"
          onClick={() => dispatchStageCommand({ kind: 'setZoom', zoom: view.zoom * 1.25 })}
        />
        <button
          type="button"
          className="nav-zoom-pct num"
          title="Click to reset zoom to 100%"
          onClick={() => dispatchStageCommand({ kind: 'setZoom', zoom: 1 })}
        >
          {Math.round(view.zoom * 100)}%
        </button>
      </div>
    </div>
  );
}
