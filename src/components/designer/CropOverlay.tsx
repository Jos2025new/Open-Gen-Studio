import { useCallback, useEffect, useRef, useState } from 'react';
import type { DesignDoc } from '../../engine/types';
import { cropCanvas } from '../../engine/design/canvasSize';
import { unprojectViewportDelta, type View } from '../../engine/design/viewCoordinates';
import { setUi, toast } from '../../store/store';
import { Check, X } from '../ui/icons';
import { Button } from '../ui/primitives';

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type CropAspectId = 'free' | '1:1' | '4:5' | '16:9' | '9:16';

export const CROP_ASPECTS: ReadonlyArray<{ id: CropAspectId; label: string; ratio: number | null }> = [
  { id: 'free', label: 'Free', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
];

const MIN_SIDE = 16;

export function fitCropAspect(docW: number, docH: number, ratio: number | null): CropRect {
  if (!ratio) return { x: 0, y: 0, width: docW, height: docH };
  const docRatio = docW / Math.max(1, docH);
  let width = docW;
  let height = docH;
  if (docRatio > ratio) {
    width = Math.max(MIN_SIDE, Math.round(docH * ratio));
  } else {
    height = Math.max(MIN_SIDE, Math.round(docW / ratio));
  }
  return {
    x: Math.round((docW - width) / 2),
    y: Math.round((docH - height) / 2),
    width,
    height,
  };
}

export function clampCropRect(r: CropRect, docW: number, docH: number): CropRect {
  const width = Math.max(Math.min(MIN_SIDE, docW), Math.min(docW, Math.round(r.width)));
  const height = Math.max(Math.min(MIN_SIDE, docH), Math.min(docH, Math.round(r.height)));
  const x = Math.max(0, Math.min(docW - width, Math.round(r.x)));
  const y = Math.max(0, Math.min(docH - height, Math.round(r.y)));
  return { x, y, width, height };
}

export type CropDragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w';

/**
 * Pure crop drag solver:
 * - Maps screen deltas through camera inverse (zoom, rotate, flipX/flipY) into document space.
 * - When `ratio` is locked, scales both axes uniformly from the opposite anchor against `[0, 0, docW, docH]`
 *   so hitting a document edge never distorts the aspect ratio.
 */
export function applyCropDrag(
  orig: CropRect,
  handle: CropDragHandle,
  screenDx: number,
  screenDy: number,
  view: Pick<View, 'zoom' | 'rotate' | 'flipX' | 'flipY'>,
  docW: number,
  docH: number,
  ratio: number | null,
): CropRect {
  const unproj = unprojectViewportDelta(screenDx, screenDy, view);
  const zoom = Math.max(0.05, view.zoom);
  const dx = unproj.x / zoom;
  const dy = unproj.y / zoom;
  const { x, y, width, height } = orig;

  if (handle === 'move') {
    return clampCropRect({ x: x + dx, y: y + dy, width, height }, docW, docH);
  }

  let nx = x;
  let ny = y;
  let nw = width;
  let nh = height;
  if (handle.includes('e')) nw = width + dx;
  if (handle.includes('s')) nh = height + dy;
  if (handle.includes('w')) { nx = x + dx; nw = width - dx; }
  if (handle.includes('n')) { ny = y + dy; nh = height - dy; }

  const minSide = Math.min(MIN_SIDE, docW, docH);

  if (!ratio) {
    if (nw < minSide) {
      if (handle.includes('w')) nx -= minSide - nw;
      nw = minSide;
    }
    if (nh < minSide) {
      if (handle.includes('n')) ny -= minSide - nh;
      nh = minSide;
    }
    // Clamp edges against document bounds without shifting the opposite anchor.
    if (nx < 0) { nw += nx; nx = 0; }
    if (ny < 0) { nh += ny; ny = 0; }
    if (nx + nw > docW) nw = docW - nx;
    if (ny + nh > docH) nh = docH - ny;
    return clampCropRect({ x: nx, y: ny, width: nw, height: nh }, docW, docH);
  }

  // Fixed-ratio resize: derive primary dimension, then clamp BOTH axes by the same factor from the opposite anchor.
  const anchorRight = x + width;
  const anchorBottom = y + height;
  const availW = Math.max(1, handle.includes('w') ? anchorRight : docW - x);
  const availH = Math.max(1, handle.includes('n') ? anchorBottom : docH - y);

  if (handle === 'n' || handle === 's') {
    nh = Math.max(minSide, nh);
    nw = nh * ratio;
  } else {
    nw = Math.max(minSide, nw);
    nh = nw / ratio;
  }

  const maxScale = Math.min(1, availW / Math.max(1e-6, nw), availH / Math.max(1e-6, nh));
  nw *= maxScale;
  nh *= maxScale;

  let finalW = Math.max(1, Math.min(Math.floor(availW), Math.round(nw)));
  let finalH = Math.max(1, Math.round(finalW / ratio));
  if (finalH > availH) {
    finalH = Math.max(1, Math.floor(availH));
    finalW = Math.max(1, Math.min(Math.floor(availW), Math.round(finalH * ratio)));
  }

  const finalX = handle.includes('w') ? Math.round(anchorRight - finalW) : Math.round(x);
  const finalY = handle.includes('n') ? Math.round(anchorBottom - finalH) : Math.round(y);
  return {
    x: Math.max(0, Math.min(docW - finalW, finalX)),
    y: Math.max(0, Math.min(docH - finalH, finalY)),
    width: finalW,
    height: finalH,
  };
}

export function CropOverlay({
  sessionId,
  doc,
  view,
}: {
  sessionId: string;
  doc: DesignDoc;
  view: View;
}) {
  const [aspect, setAspect] = useState<CropAspectId>('free');
  const [rect, setRect] = useState<CropRect>(() => ({ x: 0, y: 0, width: doc.width, height: doc.height }));
  const dragRef = useRef<{ handle: CropDragHandle; startX: number; startY: number; orig: CropRect } | null>(null);
  const ratio = CROP_ASPECTS.find((a) => a.id === aspect)?.ratio ?? null;

  useEffect(() => {
    setAspect('free');
    setRect({ x: 0, y: 0, width: doc.width, height: doc.height });
  }, [doc.id, doc.width, doc.height]);

  // Reframe the canvas on crop activation so right-edge handles stay clear of the right inspector, preserving camera rotation/flip.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      window.dispatchEvent(new CustomEvent('ogs:designer-fit', { detail: { keepCamera: true } }));
    });
    return () => cancelAnimationFrame(id);
  }, [doc.id]);

  const cancel = useCallback(() => {
    setUi({ designerCropActive: false });
  }, []);

  const apply = useCallback(() => {
    const err = cropCanvas(sessionId, doc.id, rect);
    if (err) {
      toast(err, 'error');
      return;
    }
    setUi({ designerCropActive: false });
    window.dispatchEvent(new CustomEvent('ogs:designer-fit', { detail: { keepCamera: true } }));
  }, [sessionId, doc.id, rect]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cancel();
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        apply();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [apply, cancel]);

  const startDrag = (handle: CropDragHandle) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { handle, startX: e.clientX, startY: e.clientY, orig: rect };
  };

  const onMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    e.stopPropagation();
    setRect(applyCropDrag(d.orig, d.handle, e.clientX - d.startX, e.clientY - d.startY, view, doc.width, doc.height, ratio));
  };

  const endDrag = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    e.stopPropagation();
    dragRef.current = null;
  };

  const pickAspect = (id: CropAspectId) => {
    setAspect(id);
    const nextRatio = CROP_ASPECTS.find((a) => a.id === id)?.ratio ?? null;
    setRect(fitCropAspect(doc.width, doc.height, nextRatio));
  };

  const left = view.x + rect.x * view.zoom;
  const top = view.y + rect.y * view.zoom;
  const wPx = rect.width * view.zoom;
  const hPx = rect.height * view.zoom;

  return (
    <div
      className="crop-overlay-root"
      data-testid="crop-overlay"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={onMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <div
        className="crop-frame"
        style={{ left, top, width: wPx, height: hPx }}
        onPointerDown={startDrag('move')}
      >
        <div className="crop-thirds" aria-hidden="true" />
        {(['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w'] as const).map((h) => (
          <button
            key={h}
            type="button"
            className={`crop-handle is-${h}`}
            aria-label={`Resize crop ${h}`}
            onPointerDown={startDrag(h)}
          />
        ))}
      </div>
      <div
        className="crop-bar"
        role="toolbar"
        aria-label="Crop controls"
        style={{ top: `clamp(0.5rem, ${top + hPx + 10}px, calc(100% - 3rem))` }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="crop-ratios" role="group" aria-label="Crop aspect ratio">
          {CROP_ASPECTS.map((a) => (
            <button
              key={a.id}
              type="button"
              className={`crop-ratio-chip ${aspect === a.id ? 'is-on' : ''}`}
              aria-pressed={aspect === a.id}
              onClick={() => pickAspect(a.id)}
            >
              {a.label}
            </button>
          ))}
        </div>
        <span className="crop-dims num">{rect.width} × {rect.height}</span>
        <Button size="sm" variant="ghost" icon={X} onClick={cancel}>Cancel</Button>
        <Button size="sm" variant="primary" icon={Check} onClick={apply}>Apply</Button>
      </div>
    </div>
  );
}
