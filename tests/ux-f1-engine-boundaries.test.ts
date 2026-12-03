import { describe, expect, it } from 'vitest';
import { liveGainAt, trimAndFadePcm } from '../src/lib/audioTrim';
import { createTouchGestureTracker } from '../src/components/designer/touchGestures';

describe('audio and touch boundaries', () => {
  it('keeps preview gain finite for invalid values and retains short PCM clips', () => {
    expect(liveGainAt(0, { startSec: 0, endSec: 1, volumePct: NaN, fadeSec: 0 })).toBe(0);
    expect(trimAndFadePcm([new Float32Array(320).fill(0.5)], 8000, {
      startSec: 0, endSec: 0.04, volumePct: 100, fadeSec: 0,
    })[0]).toHaveLength(320);
  });
  it('expires a lost pen and touch while preserving a later two-finger tap', () => {
    const tracker = createTouchGestureTracker();
    const event = (pointerId: number, pointerType: string, timeStamp: number) => ({ pointerId, pointerType, timeStamp, clientX: 0, clientY: 0 });
    tracker.onDown(event(1, 'pen', 1000), false);
    tracker.onDown(event(2, 'touch', 1000), false);
    expect(tracker.shouldRejectTouchPaint('touch', 5000)).toBe(false);
    tracker.onDown(event(3, 'touch', 5000), false);
    tracker.onDown(event(4, 'touch', 5010), false);
    expect(tracker.onUp(event(3, 'touch', 5050), false)).toBeNull();
    expect(tracker.onUp(event(4, 'touch', 5060), false)).toBe('undo');
  });
});
