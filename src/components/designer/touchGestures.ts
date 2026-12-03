/**
 * Touch gesture recognizer and stylus palm-rejection gate for the Designer Stage.
 *
 * - 2-finger tap (pointerType === 'touch', no active stroke/pinch) -> 'undo'
 * - 3-finger tap (pointerType === 'touch', no active stroke/pinch) -> 'redo'
 * - Pen palm rejection: blocks accidental single-finger touch painting while a stylus
 *   is active or within PEN_PALM_WINDOW_MS after the last stylus event.
 */

export type TouchTapAction = 'undo' | 'redo' | null;

export interface TouchPointerSample {
  pointerId: number;
  pointerType: string;
  clientX: number;
  clientY: number;
  timeStamp: number;
}

export const PEN_PALM_WINDOW_MS = 1200;
export const MAX_TAP_DURATION_MS = 350;
export const MAX_TAP_MOVE_PX = 18;

export interface TouchGestureTracker {
  onDown(e: TouchPointerSample, hasActiveDrag: boolean): void;
  onMove(e: TouchPointerSample): void;
  onUp(e: TouchPointerSample, hasActiveDrag: boolean): TouchTapAction;
  onCancel(e: TouchPointerSample): void;
  shouldRejectTouchPaint(pointerType: string, now: number): boolean;
  touchCount(): number;
  reset(): void;
}

export function createTouchGestureTracker(): TouchGestureTracker {
  const activeTouches = new Map<number, { x: number; y: number }>();
  let penActive = false;
  let lastPenTime = -Infinity;
  let gestureStartTime = 0;
  let maxTouches = 0;
  let cancelled = false;

  const markPen = (now: number, down: boolean | null) => {
    lastPenTime = now;
    if (down !== null) penActive = down;
  };

  return {
    onDown(e, hasActiveDrag) {
      if (e.pointerType === 'pen') {
        markPen(e.timeStamp, true);
        return;
      }
      if (e.pointerType !== 'touch') return;
      if (activeTouches.size > 0 && e.timeStamp - gestureStartTime > MAX_TAP_DURATION_MS) activeTouches.clear();
      if (activeTouches.size === 0) {
        gestureStartTime = e.timeStamp;
        maxTouches = 0;
        cancelled = hasActiveDrag;
      } else if (hasActiveDrag) {
        cancelled = true;
      }
      activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouches.size > maxTouches) maxTouches = activeTouches.size;
      if (activeTouches.size > 3) cancelled = true;
    },

    onMove(e) {
      if (e.pointerType === 'pen') {
        markPen(e.timeStamp, null);
        return;
      }
      if (e.pointerType !== 'touch') return;
      const origin = activeTouches.get(e.pointerId);
      if (!origin) return;
      if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > MAX_TAP_MOVE_PX) {
        cancelled = true;
      }
    },

    onUp(e, hasActiveDrag) {
      if (e.pointerType === 'pen') {
        markPen(e.timeStamp, false);
        return null;
      }
      if (e.pointerType !== 'touch') return null;
      if (!activeTouches.has(e.pointerId)) return null;
      activeTouches.delete(e.pointerId);
      if (activeTouches.size > 0) return null;

      const elapsed = e.timeStamp - gestureStartTime;
      const valid = !cancelled && !hasActiveDrag && elapsed >= 0 && elapsed <= MAX_TAP_DURATION_MS;
      const count = maxTouches;
      maxTouches = 0;
      cancelled = false;
      if (!valid) return null;
      if (count === 2) return 'undo';
      if (count === 3) return 'redo';
      return null;
    },

    onCancel(e) {
      if (e.pointerType === 'pen') {
        markPen(e.timeStamp, false);
        return;
      }
      if (e.pointerType !== 'touch') return;
      activeTouches.delete(e.pointerId);
      cancelled = true;
      if (activeTouches.size === 0) {
        maxTouches = 0;
        cancelled = false;
      }
    },

    shouldRejectTouchPaint(pointerType, now) {
      if (pointerType !== 'touch') return false;
      if (penActive && now - lastPenTime <= PEN_PALM_WINDOW_MS) return true;
      penActive = false;
      return lastPenTime >= 0 && now - lastPenTime <= PEN_PALM_WINDOW_MS;
    },

    touchCount() {
      return activeTouches.size;
    },

    reset() {
      activeTouches.clear();
      penActive = false;
      lastPenTime = -Infinity;
      gestureStartTime = 0;
      maxTouches = 0;
      cancelled = false;
    },
  };
}
