import { useLayoutEffect, useRef } from 'react';

function rotatedBounds(doc: { width: number; height: number }, rotationDeg = 0) {
  if (!rotationDeg) return { effW: doc.width, effH: doc.height };
  const rad = (rotationDeg * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  return { effW: doc.width * c + doc.height * s, effH: doc.width * s + doc.height * c };
}

function rotatedOrigin(
  size: { w: number; h: number },
  doc: { width: number; height: number },
  zoom: number,
  targetCenterX: number,
  targetCenterY: number,
  rotationDeg = 0,
) {
  if (!rotationDeg) {
    return { x: targetCenterX - (doc.width * zoom) / 2, y: targetCenterY - (doc.height * zoom) / 2 };
  }
  const px = size.w / 2;
  const py = size.h / 2;
  const dx = targetCenterX - px;
  const dy = targetCenterY - py;
  const rad = (-rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const cx = px + dx * cos - dy * sin;
  const cy = py + dx * sin + dy * cos;
  return { x: cx - (doc.width * zoom) / 2, y: cy - (doc.height * zoom) / 2 };
}

/**
 * Fit canvas: centered in the window, on one line with the prompt box (tool-dock.css). The pinned right panel floats, so
 * the margin it needs is left on both sides: the canvas never sits under it and pinning does not move the center.
 * Studio's embedded Designer (`board`) reserves its own bottom and has no such panel.
 */
export function fitView(size: { w: number; h: number }, doc: { width: number; height: number }, board?: { bottom: number }, rotationDeg = 0) {
  // Thin margin, as Photoshop or Krita; the bottom clears the bar and the sides the toolbox and the panel's tabs (a phone stacks the panel under a shorter stage).
  const pad = size.w < 500 ? 12 : 24;
  const phone = window.innerWidth <= 540;
  const bottom = board?.bottom ?? (phone ? 12 : 120);
  const panel = !board && !phone ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--layers-w')) || 0 : 0;
  const side = panel ? pad + panel + 12 : board || phone ? pad : Math.max(pad, 72);
  const { effW, effH } = rotatedBounds(doc, rotationDeg);
  const zoom = Math.max(0.05, Math.min((size.w - side * 2) / effW, (size.h - pad - bottom) / effH, 4));
  const ty = Math.max(pad / 2 + (effH * zoom) / 2, (size.h - bottom) / 2);
  return { zoom, ...rotatedOrigin(size, doc, zoom, size.w / 2, ty, rotationDeg) };
}

/** Fit document width inside the available stage width, aligned cleanly at the top when taller than the viewport. */
export function fitWidthView(size: { w: number; h: number }, doc: { width: number; height: number }, board?: { bottom: number }, rotationDeg = 0) {
  const pad = size.w < 500 ? 12 : 24;
  const phone = window.innerWidth <= 540;
  const bottom = board?.bottom ?? (phone ? 12 : 120);
  const panel = !board && !phone ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--layers-w')) || 0 : 0;
  const side = panel ? pad + panel + 12 : board || phone ? pad : Math.max(pad, 72);
  const { effW, effH } = rotatedBounds(doc, rotationDeg);
  const zoom = Math.max(0.05, Math.min((size.w - side * 2) / effW, 8));
  const ty = Math.max(pad / 2 + (effH * zoom) / 2, (size.h - bottom) / 2);
  return { zoom, ...rotatedOrigin(size, doc, zoom, size.w / 2, ty, rotationDeg) };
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
