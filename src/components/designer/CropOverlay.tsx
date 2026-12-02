import { useCallback, useEffect, useRef, useState } from 'react';
import type { DesignDoc } from '../../engine/types';
import { cropCanvas } from '../../engine/design/canvasSize';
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

type DragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w';

export function CropOverlay({
  sessionId,
  doc,
  view,
}: {
  sessionId: string;
  doc: DesignDoc;
  view: { x: number; y: number; zoom: number };
}) {
  const [aspect, setAspect] = useState<CropAspectId>('free');
  const [rect, setRect] = useState<CropRect>(() => ({ x: 0, y: 0, width: doc.width, height: doc.height }));
  const dragRef = useRef<{ handle: DragHandle; startX: number; startY: number; orig: CropRect } | null>(null);
  const ratio = CROP_ASPECTS.find((a) => a.id === aspect)?.ratio ?? null;

  useEffect(() => {
    setAspect('free');
    setRect({ x: 0, y: 0, width: doc.width, height: doc.height });
  }, [doc.id, doc.width, doc.height]);

  // Reframe the canvas on crop activation so right-edge handles stay clear of the right inspector.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      window.dispatchEvent(new Event('ogs:designer-fit'));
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
    window.dispatchEvent(new Event('ogs:designer-fit'));
  }, [sessionId, doc.id, rect]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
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

  const startDrag = (handle: DragHandle) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { handle, startX: e.clientX, startY: e.clientY, orig: rect };
  };

  const onMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    e.stopPropagation();
    const dx = (e.clientX - d.startX) / Math.max(0.05, view.zoom);
    const dy = (e.clientY - d.startY) / Math.max(0.05, view.zoom);
    const { x, y, width, height } = d.orig;
    if (d.handle === 'move') {
      setRect(clampCropRect({ x: x + dx, y: y + dy, width, height }, doc.width, doc.height));
      return;
    }
    let nx = x;
    let ny = y;
    let nw = width;
    let nh = height;
    if (d.handle.includes('e')) nw = width + dx;
    if (d.handle.includes('s')) nh = height + dy;
    if (d.handle.includes('w')) { nx = x + dx; nw = width - dx; }
    if (d.handle.includes('n')) { ny = y + dy; nh = height - dy; }
    if (nw < MIN_SIDE) {
      if (d.handle.includes('w')) nx -= MIN_SIDE - nw;
      nw = MIN_SIDE;
    }
    if (nh < MIN_SIDE) {
      if (d.handle.includes('n')) ny -= MIN_SIDE - nh;
      nh = MIN_SIDE;
    }
    if (ratio) {
      if (d.handle === 'n' || d.handle === 's') {
        nw = nh * ratio;
      } else {
        nh = nw / ratio;
        if (d.handle.includes('n')) ny = y + height - nh;
      }
    }
    setRect(clampCropRect({ x: nx, y: ny, width: nw, height: nh }, doc.width, doc.height));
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
  const wPx = Math.max(16, rect.width * view.zoom);
  const hPx = Math.max(16, rect.height * view.zoom);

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
        style={{ left: left + wPx / 2, top: top + hPx + 10 }}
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
