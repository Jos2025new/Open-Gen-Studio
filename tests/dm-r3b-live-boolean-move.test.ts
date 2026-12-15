import { beforeEach, describe, expect, it } from 'vitest';
import { createDoc, newVectorLayer, scaleLayer } from '../src/engine/design/doc';
import { addDoc, getDoc } from '../src/engine/design/docActions';
import { createLiveBoolean, releaseLiveBoolean } from '../src/engine/design/liveBoolean';
import { divideObjectsBelow } from '../src/engine/design/shapeBoolean';
import { nudgePicks } from '../src/engine/design/nudge';
import { alignPicks, turnPicks } from '../src/engine/design/multiObjectOps';
import { transformObjects } from '../src/engine/design/affine';
import { scaleAbout } from '../src/engine/design/matrix';
import type { VectorLayer, VectorShape } from '../src/engine/types';
import { useStore } from '../src/store/store';
import { patchShape } from '../src/components/designer/ShapeLookFields';

const sid = 'sess-r3b-live';
function seed() {
  useStore.setState({
    activeSessionId: sid,
    sessions: { [sid]: { id: sid, title: 'T', titleLocked: false, createdAt: 1, updatedAt: 1, pinned: false, feed: [], graph: { nodes: [], edges: [] }, docs: [], activeDocId: null, agents: {} } as never },
  });
  const doc = createDoc('D', 800, 600, '#fff');
  const v = newVectorLayer('V', [
    { type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#f00', stroke: null, strokeWidth: 0, radius: 0 },
    { type: 'rect', x: 50, y: 0, w: 100, h: 100, fill: '#00f', stroke: null, strokeWidth: 0, radius: 0 },
  ]);
  const live = createLiveBoolean('union', v.shapes) as VectorShape;
  doc.layers = [{ ...v, shapes: [live] }];
  addDoc(sid, doc);
  return { docId: doc.id, layerId: v.id, liveId: live.id };
}
const layerOf = (docId: string) => getDoc(sid, docId)!.layers[0] as VectorLayer;
const xs = (s: VectorShape[]) => s.map((p) => Math.round(Math.min(p.x, p.x + p.w)));

describe('live boolean sources follow every move of the outline', () => {
  beforeEach(() => useStore.setState({ sessions: {}, activeSessionId: '' }));

  it('arrow keys (nudgePicks): Release gives pieces where the outline now is', () => {
    const { docId, layerId, liveId } = seed();
    expect(nudgePicks(sid, docId, [{ layerId, ids: [liveId] }], 30, 0)).toBe(true);
    const shape = layerOf(docId).shapes[0];
    expect(xs(releaseLiveBoolean(shape))).toEqual([30, 80]);
  });

  it('align to the page right edge (alignPicks)', () => {
    const { docId, layerId, liveId } = seed();
    alignPicks(sid, docId, getDoc(sid, docId)!, [{ layerId, ids: [liveId] }], 'right', 'page');
    const shape = layerOf(docId).shapes[0];
    expect(Math.round(shape.x + shape.w)).toBe(800);
    expect(xs(releaseLiveBoolean(shape))).toEqual([650, 700]);
  });

  it('flip (turnPicks) mirrors the sources about the outline centre', () => {
    const { docId, layerId, liveId } = seed();
    turnPicks(sid, docId, getDoc(sid, docId)!, [{ layerId, ids: [liveId] }], 'flip-h');
    const r = releaseLiveBoolean(layerOf(docId).shapes[0]);
    expect(xs(r).sort((a, b) => a - b)).toEqual([0, 50]);
    // The red one (was left) is now on the right.
    expect(Math.round(Math.min(r[0].x, r[0].x + r[0].w))).toBe(50);
  });

  it('drag-scale (transformObjects) and whole-layer scale (scaleLayer) scale the sources', () => {
    const { docId } = seed();
    const l = layerOf(docId);
    const t = transformObjects(l, [l.shapes[0].id], scaleAbout(2, 1, 0, 0)) as VectorLayer;
    expect(xs(releaseLiveBoolean(t.shapes[0]))).toEqual([0, 100]);
    expect(releaseLiveBoolean(t.shapes[0]).map((s) => Math.round(s.w))).toEqual([200, 200]);
    const s = scaleLayer(l, 2, 1, 0, 0) as VectorLayer;
    expect(xs(releaseLiveBoolean(s.shapes[0]))).toEqual([0, 100]);
  });
});

describe('numeric W/H/X/Y fields carry the live sources (R4 fix 4)', () => {
  beforeEach(() => useStore.setState({ sessions: {}, activeSessionId: '' }));
  it('W field (patchShape) doubles the width; Release keeps the new size', () => {
    const { docId, layerId, liveId } = seed();
    patchShape(sid, docId, layerId, liveId, { w: 300 });
    const r = releaseLiveBoolean(layerOf(docId).shapes[0]);
    expect(xs(r)).toEqual([0, 100]);
    expect(r.map((s) => Math.round(s.w))).toEqual([200, 200]);
  });
  it('X field moves the sources with the outline', () => {
    const { docId, layerId, liveId } = seed();
    patchShape(sid, docId, layerId, liveId, { x: 40 });
    expect(xs(releaseLiveBoolean(layerOf(docId).shapes[0]))).toEqual([40, 90]);
  });
});

describe('divide objects below keeps the lot 1 guards', () => {
  const rect = (x: number, extra: Partial<VectorShape> = {}): VectorShape => ({ id: `r${x}`, type: 'rect', x, y: 0, w: 100, h: 100, fill: '#f00', stroke: null, strokeWidth: 0, radius: 0, ...extra });
  it('a clipping mask cannot be the cutter', () => {
    expect(typeof divideObjectsBelow([rect(0), rect(50, { isClip: true })], 'r50')).toBe('string');
  });
  it('locked shapes and shapes of another clipping group are left whole', () => {
    expect(divideObjectsBelow([rect(0, { locked: true }), rect(50)], 'r50')).toBe('No shapes below overlap the selected shape.');
    expect(divideObjectsBelow([rect(0, { clipBy: 'other' }), rect(50)], 'r50')).toBe('No shapes below overlap the selected shape.');
    const ok = divideObjectsBelow([rect(0), rect(50)], 'r50');
    expect(typeof ok).not.toBe('string');
  });
});
