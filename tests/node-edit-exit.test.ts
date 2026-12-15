import { describe, expect, it } from 'vitest';
import { clickExitsNodeEdit, segsBounds } from '../src/engine/design/nodeEditExit';

describe('node edit exit by clicking empty space', () => {
  const box = segsBounds([{ c: 'M', p: [[10, 10]] }, { c: 'C', p: [[20, 0], [40, 50], [50, 40]] }] as never);
  it('bounds cover handles too', () => expect(box).toEqual({ left: 10, top: 0, right: 50, bottom: 50 }));
  it('a click outside exits', () => expect(clickExitsNodeEdit({ x: 200, y: 200 }, [box])).toBe(true));
  it('a click inside the shape does not', () => expect(clickExitsNodeEdit({ x: 30, y: 30 }, [box])).toBe(false));
  it('any of several shapes keeps editing', () => expect(clickExitsNodeEdit({ x: 105, y: 105 }, [box, { left: 100, top: 100, right: 110, bottom: 110 }])).toBe(false));
  it('margin counts as inside', () => expect(clickExitsNodeEdit({ x: 53, y: 20 }, [box], 5)).toBe(false));
  it('Shift or Ctrl held on empty space never exits', () => {
    expect(clickExitsNodeEdit({ x: 200, y: 200 }, [box], 0, { shift: true })).toBe(false);
    expect(clickExitsNodeEdit({ x: 200, y: 200 }, [box], 0, { ctrl: true })).toBe(false);
    expect(clickExitsNodeEdit({ x: 200, y: 200 }, [box], 0, { shift: false, ctrl: false })).toBe(true);
  });
});
