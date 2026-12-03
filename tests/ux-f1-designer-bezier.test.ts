// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { bezierPath } from '../src/components/designer/tools/bezierGeometry';

describe('Bezier pen geometry', () => {
  it('creates straight segments for clicks and cubic segments for dragged handles', () => {
    expect(bezierPath([{ x: 0, y: 0, dx: 0, dy: 0 }, { x: 10, y: 20, dx: 0, dy: 0 }], false)).toBe('M 0 0 L 10 20');
    expect(bezierPath([{ x: 0, y: 0, dx: 2, dy: 3 }, { x: 10, y: 20, dx: 4, dy: 5 }], false)).toBe('M 0 0 C 2 3 6 15 10 20');
    expect(bezierPath([{ x: 0, y: 0, dx: 0, dy: 0 }, { x: 10, y: 20, dx: 0, dy: 0 }], true)).toBe('M 0 0 L 10 20 L 0 0 Z');
  });
});

import { addBezierPoint, dragBezierPoint, shouldCloseBezier } from '../src/components/designer/tools/bezierSession';

describe('Bezier pen session', () => {
  it('adds anchors and records drag tangents without changing earlier anchors', () => {
    const first = addBezierPoint([], { x: 2, y: 3 });
    const second = addBezierPoint(first, { x: 20, y: 30 });
    expect(dragBezierPoint(second, { x: 25, y: 36 })).toEqual([
      { x: 2, y: 3, dx: 0, dy: 0 }, { x: 20, y: 30, dx: 5, dy: 6 },
    ]);
    expect(first).toHaveLength(1);
  });
  it('closes only near the first anchor after at least two anchors', () => {
    const points = addBezierPoint(addBezierPoint([], { x: 0, y: 0 }), { x: 20, y: 20 });
    expect(shouldCloseBezier(points, { x: 3, y: 0 }, 1)).toBe(true);
    expect(shouldCloseBezier(points.slice(0, 1), { x: 0, y: 0 }, 1)).toBe(false);
    expect(shouldCloseBezier(points, { x: 10, y: 0 }, 2)).toBe(false);
  });
});

import { act, createElement, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { vi } from 'vitest';
import { useBezierSession } from '../src/components/designer/tools/bezierSession';
import { useStore } from '../src/store/store';
import { parsePath } from '../src/engine/design/path';
import { DESIGN_TOOL_KEYS } from '../src/engine/shortcuts';
import { toolboxTools } from '../src/components/designer/toolboxModel';

vi.mock('../src/lib/idb', () => ({ stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined }, cacheDb: { get: async () => undefined, set: async () => undefined } }));
const draw = vi.hoisted(() => vi.fn());
vi.mock('../src/engine/design/drawShape', () => ({ drawShape: draw }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('exposes the pen and keeps Lineart in the toolbox', () => {
  expect(DESIGN_TOOL_KEYS.p).toBe('bezier');
  expect(toolboxTools()).toContain('bezier');
  expect(toolboxTools()).toContain('lineart');
});

it('completes an editable path with Enter, closes on the first anchor, and cancels with Escape', async () => {
  let session!: ReturnType<typeof useBezierSession>;
  function Harness() {
    const inside = useRef(true);
    session = useBezierSession('s', 'd', 'bezier', useStore.getState().ui.shape, inside);
    return null;
  }
  draw.mockClear();
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(async () => root.render(createElement(Harness)));
  await act(async () => { session.down({ x: 0, y: 0 }, 1); session.move({ x: 4, y: 5 }); session.down({ x: 20, y: 20 }, 1); });
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  expect(draw).toHaveBeenCalledTimes(1);
  const open = draw.mock.calls[0][2];
  expect(open.type).toBe('path');
  expect(open.d).toContain('C 4 5');
  expect(parsePath(open.d)).not.toHaveProperty('error');
  await act(async () => { session.down({ x: 0, y: 0 }, 1); session.down({ x: 20, y: 20 }, 1); session.down({ x: 1, y: 1 }, 1); });
  expect(draw).toHaveBeenCalledTimes(2);
  expect(draw.mock.calls[1][2].d).toMatch(/ Z$/);
  await act(async () => { session.down({ x: 0, y: 0 }, 1); session.down({ x: 20, y: 20 }, 1); });
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(draw).toHaveBeenCalledTimes(2);
  expect(session.points).toEqual([]);
  await act(async () => root.unmount());
});
