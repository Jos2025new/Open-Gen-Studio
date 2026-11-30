import { unprojectViewportPoint, zoomAt } from '../../../engine/design/viewCoordinates';
import type { GestureMap, ToolDescriptor } from './types';

const SCRUB_SENSITIVITY = 0.006;
const CLICK_ZOOM_FACTOR = 1.35;
const DRAG_THRESHOLD_PX = 4;

const gestures = {
  zoom: {
    move({ state: { setView, setScrubbingZoom }, d, e }) {
      const dx = e.clientX - d.sx;
      const dy = e.clientY - d.sy;
      if (!d.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      if (!d.moved) {
        d.moved = true;
        setScrubbingZoom(true);
      }
      // Drag up or right to zoom in; drag down or left to zoom out (smooth scrubby zoom around press point).
      const factor = Math.exp((dx - dy) * SCRUB_SENSITIVITY);
      setView(() => zoomAt(d.base, d.ax, d.ay, factor));
    },
    up({ state: { setView, setScrubbingZoom }, d, e }) {
      setScrubbingZoom(false);
      if (d.moved) return;
      const factor = e?.altKey ? 1 / CLICK_ZOOM_FACTOR : CLICK_ZOOM_FACTOR;
      setView(() => zoomAt(d.base, d.ax, d.ay, factor));
    },
  },
} satisfies Partial<GestureMap>;

export const zoom = {
  down({ state: { drag, view, wrapRef, canvasRef }, e }) {
    const el = wrapRef.current ?? canvasRef.current;
    if (!el) return;
    const anchor = unprojectViewportPoint({ x: e.clientX, y: e.clientY }, el.getBoundingClientRect(), view);
    drag.current = { kind: 'zoom', sx: e.clientX, sy: e.clientY, ax: anchor.x, ay: anchor.y, base: view, moved: false };
  },
  gestures,
  cursor: (_blocked, alt) => (alt ? 'zoom-out' : 'zoom-in'),
  hideContext: true,
  bareSettings: true,
} satisfies ToolDescriptor;
