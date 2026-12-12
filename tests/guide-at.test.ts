import { describe, expect, it } from 'vitest';
import { guideAt } from '../src/engine/design/guides';

describe('guideAt (right-click on a guide)', () => {
  const g = { x: [100, 300], y: [50] };
  it('finds a vertical guide within 4 screen px', () => expect(guideAt(g, { x: 302, y: 0 }, 1)).toEqual({ axis: 'x', index: 1 }));
  it('finds a horizontal guide', () => expect(guideAt(g, { x: 0, y: 49 }, 1)).toEqual({ axis: 'y', index: 0 }));
  it('tolerance shrinks with zoom', () => expect(guideAt(g, { x: 102, y: 0 }, 4)).toBeNull());
  it('null without guides', () => expect(guideAt(undefined, { x: 1, y: 1 }, 1)).toBeNull());
});
