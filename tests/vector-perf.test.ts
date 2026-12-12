// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { erasePath, insideRanges } from '../src/engine/design/vectorErase';
import { faces } from '../src/engine/design/pathBoolean';
import { parseSegs, serializeSegs, type Seg } from '../src/engine/design/pathNodes';
import { drawSolidStroke, newStroke } from '../src/engine/design/strokes';
import { DEFAULT_STROKE_STYLE } from '../src/engine/storeBindings';
import { erasePickedStrokesAlong } from '../src/engine/design/strokeEdit';
import { addDoc, getDoc, undoDoc } from '../src/engine/design/actions';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { setObjectPick } from '../src/engine/design/objectSelection';
import { MultiPathNodes } from '../src/components/designer/MultiPathNodes';
import { setShapeEdit } from '../src/engine/design/objectSelection';
import { useStore } from '../src/store/store';
import type { VectorShape } from '../src/engine/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeDenseOpenPath(count = 100): Seg[] {
  const segs: Seg[] = [{ c: 'M', p: [[0, 0]] }];
  for (let i = 0; i < count; i++) {
    const x0 = i * 10;
    if (i % 2 === 0) segs.push({ c: 'L', p: [[x0 + 10, (i % 4) * 5]] });
    else segs.push({ c: 'C', p: [[x0 + 3, 25], [x0 + 7, -15], [x0 + 10, 0]] });
  }
  return segs;
}

describe('vector-perf regression suite', () => {
  it('vectorErase rejects misses fast, handles exact lines and narrow cubic dips', () => {
    const segs = makeDenseOpenPath(200);
    let missChanged = 0;
    for (let i = 0; i < 40; i++) {
      if (erasePath(segs, [i * 40, 200], 10)[0] !== segs) missChanged++;
    }
    expect(missChanged).toBe(0);

    let splitPieces = 0;
    for (let i = 0; i < 10; i++) splitPieces += erasePath(segs, [100 + i * 150, 0], 12).length;
    expect(splitPieces).toBeGreaterThan(10);

    // Narrow cubic dip into circle
    const edge = { p0: [0, 0] as [number, number], c1: [33, 40] as [number, number], c2: [67, 40] as [number, number], p3: [100, 0] as [number, number], line: false, idx: 1 };
    const r = insideRanges(edge, [50, 32], 4);
    expect(r.length).toBe(1);
    expect(r[0][0]).toBeGreaterThan(0.3);
    expect(r[0][1]).toBeLessThan(0.7);

    // Exact analytic line intersection
    const lineEdge = { p0: [0, 0] as [number, number], c1: [0, 0] as [number, number], c2: [100, 0] as [number, number], p3: [100, 0] as [number, number], line: true, idx: 1 };
    const lr = insideRanges(lineEdge, [50, 0], 10);
    expect(lr.length).toBe(1);
    expect(lr[0][0]).toBeCloseTo(0.4, 5);
    expect(lr[0][1]).toBeCloseTo(0.6, 5);
  });

  it('drawSolidStroke reuses the cached Path2D when a stroke has no matrix', () => {
    const origPath2D = globalThis.Path2D;
    class FakePath2D { constructor(public d?: string) {} }
    (globalThis as { Path2D?: unknown }).Path2D = FakePath2D;
    try {
      const s = newStroke([[0, 0, 0.5], [20, 10, 0.5], [40, 0, 0.5]], DEFAULT_STROKE_STYLE, true);
      const filled: unknown[] = [];
      const ctx = {
        globalAlpha: 1, fillStyle: '',
        save() {}, restore() {}, transform() {},
        fill(p: unknown) { filled.push(p); },
      } as unknown as CanvasRenderingContext2D;
      drawSolidStroke(ctx, s);
      drawSolidStroke(ctx, s);
      expect(filled).toHaveLength(2);
      expect(filled[0]).toBe(filled[1]);
    } finally {
      (globalThis as { Path2D?: unknown }).Path2D = origPath2D;
    }
  });

  it('erasePickedStrokesAlong batches multiple eraser centers into one patch and one undo step', () => {
    const sid = useStore.getState().activeSessionId;
    const s = newStroke(Array.from({ length: 21 }, (_, i) => [i * 10, 50, 0.5] as [number, number, number]), DEFAULT_STROKE_STYLE, true);
    const layer = newVectorLayer('Lineart');
    layer.strokes = [s];
    const doc = { ...createDoc('t', 300, 200), layers: [layer], activeLayerId: layer.id };
    addDoc(sid, doc);
    setObjectPick(doc.id, { layerId: layer.id, ids: [s.id] });

    const changed = erasePickedStrokesAlong(sid, doc.id, layer.id, [[50, 50], [60, 50], [70, 50], [140, 50]], 8, true);
    expect(changed).toBe(true);
    const after = (getDoc(sid, doc.id)!.layers[0] as { strokes?: unknown[] }).strokes ?? [];
    expect(after.length).toBeGreaterThanOrEqual(2);

    undoDoc(sid, doc.id);
    const undone = (getDoc(sid, doc.id)!.layers[0] as { strokes?: unknown[] }).strokes ?? [];
    expect(undone).toHaveLength(1);
  });

  it('faces() with AABB pre-filtering produces exact planar faces across grid and cutters', () => {
    const areas = [];
    for (let gx = 0; gx < 4; gx++) {
      for (let gy = 0; gy < 4; gy++) {
        const x = gx * 60, y = gy * 60;
        areas.push({ segs: parseSegs(`M ${x} ${y} L ${x + 50} ${y} L ${x + 50} ${y + 50} L ${x} ${y + 50} Z`) });
      }
    }
    areas.push({ segs: parseSegs('M 40 40 L 120 40 L 120 120 L 40 120 Z') });
    const res = faces(areas, [[[0, 25], [240, 25]], [[25, 0], [25, 240]]]);
    expect(res).not.toBeNull();
    expect(res!.length).toBe(29);
  });

  it('MultiPathNodes renders memoized targets and preserves selection highlights', () => {
    const targets = Array.from({ length: 4 }, (_, k) => {
      const segs = makeDenseOpenPath(100);
      const shape: VectorShape = {
        id: `mp-${k}`, type: 'path', d: serializeSegs(segs),
        box0: { x: 0, y: -20, w: 1000, h: 50 }, x: 0, y: k * 60, w: 1000, h: 50,
        fill: null, stroke: '#000', strokeWidth: 2, radius: 0,
      } as VectorShape;
      return { layerId: 'l1', shapeId: shape.id, shape };
    });
    const sel = targets.map((t) => ({ layerId: t.layerId, shapeId: t.shapeId, nodes: [0, 2, 4] }));
    setShapeEdit('mp-doc', { layerId: 'l1', shapeId: targets[0].shapeId, paths: sel } as never);
    const baseView = { x: 0, y: 0, zoom: 1, width: 1200, height: 800 };
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      act(() => {
        root.render(createElement(MultiPathNodes, { view: baseView as never, sessionId: 's', docId: 'mp-doc', targets }));
      });
      expect(host.querySelectorAll('[data-multi-path-node]').length).toBeGreaterThanOrEqual(400);
      expect(host.querySelectorAll('.path-node.is-picked').length).toBe(12);
    } finally {
      act(() => { root.unmount(); });
      host.remove();
    }
  });
});
