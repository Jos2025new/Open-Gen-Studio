import { useLayoutEffect, useRef } from 'react';

export type FitCamera = number | { rotate?: number; flipX?: boolean; flipY?: boolean };

function normalizeCamera(camera: FitCamera = 0) {
  if (typeof camera === 'number') return { rotate: camera, sx: 1, sy: 1 };
  return { rotate: camera.rotate ?? 0, sx: camera.flipX ? -1 : 1, sy: camera.flipY ? -1 : 1 };
}

function rotatedBounds(doc: { width: number; height: number }, rotationDeg = 0) {
  if (!rotationDeg) return { effW: doc.width, effH: doc.height };
  const rad = (rotationDeg * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  return { effW: doc.width * c + doc.height * s, effH: doc.width * s + doc.height * c };
}

/**
 * Inverse of Stage's CSS viewport transform `rotate(theta) scale(sx, sy)` around `(size.w / 2, size.h / 2)`:
 * places the transformed document center exactly at `(targetCenterX, targetCenterY)`.
 */
function rotatedOrigin(
  size: { w: number; h: number },
  doc: { width: number; height: number },
  zoom: number,
  targetCenterX: number,
  targetCenterY: number,
  camera: FitCamera = 0,
) {
  const { rotate, sx, sy } = normalizeCamera(camera);
  if (!rotate && sx === 1 && sy === 1) {
    return { x: targetCenterX - (doc.width * zoom) / 2, y: targetCenterY - (doc.height * zoom) / 2 };
  }
  const px = size.w / 2;
  const py = size.h / 2;
  const dx = targetCenterX - px;
  const dy = targetCenterY - py;
  const rad = (-rotate * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const u = dx * cos - dy * sin;
  const v = dx * sin + dy * cos;
  const cx = px + sx * u;
  const cy = py + sy * v;
  return { x: cx - (doc.width * zoom) / 2, y: cy - (doc.height * zoom) / 2 };
}

function stageMetrics(size: { w: number; h: number }, board: { bottom: number } | undefined, preferSingleSide: boolean) {
  // Thin margin, as Photoshop or Krita; the bottom clears the bar and the sides the toolbox and the panel's tabs (a phone stacks the panel under a shorter stage).
  const pad = size.w < 500 ? 12 : 24;
  const phone = window.innerWidth <= 540;
  const bottom = board?.bottom ?? (phone ? 12 : 120);
  const panel = !board && !phone ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--layers-w')) || 0 : 0;
  const side = panel ? pad + panel + 12 : board || phone ? pad : Math.max(pad, 72);
  // Keep symmetrical margins on wide desktop for fitView; fitWidthView and narrow/tablet fallback subtract panel once.
  const symW = size.w - side * 2;
  const singleSide = panel > 0 && (preferSingleSide || symW < size.w * 0.35);
  const availW = singleSide ? Math.max(120, size.w - pad - side) : Math.max(120, symW);
  const panelSide = document.documentElement.dataset.panelSide === 'left' ? 'left' : 'right';
  const targetCenterX = singleSide
    ? (panelSide === 'left' ? (size.w + side - pad) / 2 : (size.w - side + pad) / 2)
    : size.w / 2;
  return { pad, bottom, availW, targetCenterX };
}

/**
 * Fit canvas: centered in the window, on one line with the prompt box (tool-dock.css). The pinned right panel floats, so
 * the margin it needs is left on both sides: the canvas never sits under it and pinning does not move the center.
 * Studio's embedded Designer (`board`) reserves its own bottom and has no such panel.
 */
export function fitView(size: { w: number; h: number }, doc: { width: number; height: number }, board?: { bottom: number }, camera: FitCamera = 0) {
  const { pad, bottom, availW, targetCenterX } = stageMetrics(size, board, false);
  const { rotate } = normalizeCamera(camera);
  const { effW, effH } = rotatedBounds(doc, rotate);
  const zoom = Math.max(0.05, Math.min(availW / effW, (size.h - pad - bottom) / effH, 4));
  const ty = Math.max(pad / 2 + (effH * zoom) / 2, (size.h - bottom) / 2);
  return { zoom, ...rotatedOrigin(size, doc, zoom, targetCenterX, ty, camera) };
}

/** Fit document width inside the available stage width, aligned cleanly at the top when taller than the viewport. */
export function fitWidthView(size: { w: number; h: number }, doc: { width: number; height: number }, board?: { bottom: number }, camera: FitCamera = 0) {
  const { pad, bottom, availW, targetCenterX } = stageMetrics(size, board, true);
  const { rotate } = normalizeCamera(camera);
  const { effW, effH } = rotatedBounds(doc, rotate);
  const zoom = Math.max(0.05, Math.min(availW / effW, 8));
  const ty = Math.max(pad / 2 + (effH * zoom) / 2, (size.h - bottom) / 2);
  return { zoom, ...rotatedOrigin(size, doc, zoom, targetCenterX, ty, camera) };
}

/** Fit any world rectangle (a specific page or all pages combined) inside the stage viewport. */
export function fitBoxView(
  size: { w: number; h: number },
  box: { x: number; y: number; w: number; h: number },
  board?: { bottom: number },
  camera: FitCamera = 0,
) {
  const base = fitView(size, { width: Math.max(1, box.w), height: Math.max(1, box.h) }, board, camera);
  return { zoom: base.zoom, x: base.x - box.x * base.zoom, y: base.y - box.y * base.zoom };
}

/** A window that changes size keeps what the user framed around the middle of the view. */
export function useKeepCenter(size: { w: number; h: number }, setView: (next: (v: { zoom: number; x: number; y: number }) => { zoom: number; x: number; y: number }) => void) {
  const last = useRef(size);
  useLayoutEffect(() => {
    const dw = size.w - last.current.w, dh = size.h - last.current.h;
    last.current = size;
    if (dw || dh) setView((v) => ({ ...v, x: v.x + dw / 2, y: v.y + dh / 2 }));
  }, [size.w, size.h]); // eslint-disable-line react-hooks/exhaustive-deps
}
