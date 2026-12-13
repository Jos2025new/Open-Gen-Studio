import { useEffect, useRef, type RefObject } from 'react';
import { boardKey } from './boardKey';

/**
 * Shared by the Knife and Shape Builder overlays (they cover the canvas): Escape runs `onEscape` (swallowed before the board
 * sees it), Space is tracked for panning, `onAlt` follows Alt (dropped on blur: the window manager can swallow its keyup), and a
 * middle-button or Space+drag press is handed to the Stage canvas and captured there. Returns the Space ref.
 * `again` re-binds the pan listener when the overlay element appears later.
 */
export function useBoardOverlay(ref: RefObject<SVGSVGElement | null>, onEscape: () => void, onAlt?: (down: boolean) => void, again?: unknown) {
  const space = useRef(false), cb = useRef({ onEscape, onAlt });
  cb.current = { onEscape, onAlt };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code === 'Space') { space.current = e.type === 'keydown'; return; }
      if (e.key === 'Alt') { cb.current.onAlt?.(e.type === 'keydown'); return; }
      if (e.key !== 'Escape' || e.type !== 'keydown' || !boardKey(e)) return;
      e.stopImmediatePropagation();
      cb.current.onEscape();
    };
    const blur = () => { cb.current.onAlt?.(false); space.current = false; };
    window.addEventListener('keydown', key, true); window.addEventListener('keyup', key, true); window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('keyup', key, true); window.removeEventListener('blur', blur); };
  }, []);
  useEffect(() => {
    // Wheel events bubble directly to `.stage` (which owns `onWheel` and non-passive `preventDefault`).
    const el = ref.current, canvas = el?.parentElement?.querySelector('canvas.stage-canvas');
    if (!el || !canvas) return;
    const pan = (e: PointerEvent) => {
      if (e.button === 0 && !space.current) return;
      e.preventDefault(); e.stopPropagation();
      try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      canvas.dispatchEvent(new (typeof PointerEvent === 'function' ? PointerEvent : MouseEvent)('pointerdown', { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY, button: e.button, buttons: e.buttons, pointerId: e.pointerId } as PointerEventInit));
    };
    el.addEventListener('pointerdown', pan, true);
    return () => el.removeEventListener('pointerdown', pan, true);
  }, [ref, again]);
}
