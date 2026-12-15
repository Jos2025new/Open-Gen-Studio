import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { addDoc, getDoc, sessionDocs, undoDoc } from '../src/engine/design/actions';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { cutDocument, documentCutLine, knifeCut } from '../src/engine/design/knifeCut';
import { setObjectPicks } from '../src/engine/design/objectSelection';
import { useStore } from '../src/store/store';
import type { VectorLayer, VectorShape } from '../src/engine/types';

const base = { stroke: null, strokeWidth: 0, radius: 0 };
const rect = (id: string, x: number, y: number, w: number, h: number, fill: string) => ({ ...base, id, type: 'rect', x, y, w, h, fill }) as VectorShape;

function setup(shapes: VectorShape[]) {
  const sid = useStore.getState().activeSessionId, layer = { ...newVectorLayer('S'), shapes } as VectorLayer;
  const doc = { ...createDoc('t', 400, 200), layers: [layer], activeLayerId: layer.id };
  addDoc(sid, doc);
  return { sid, doc, layer, now: () => (getDoc(sid, doc.id)!.layers[0] as VectorLayer).shapes as VectorShape[] };
}

describe('Knife', () => {
  it('cuts every object of the active layer the line crosses, in one undo step, and leaves the others alone', () => {
    const { sid, doc, now } = setup([rect('a', 0, 0, 100, 100, '#f00'), rect('b', 20, 20, 50, 50, '#0f0'), rect('far', 300, 0, 50, 50, '#00f')]);
    expect(knifeCut(sid, doc.id, [[50, -10], [50, 110]])).toBe(2);
    expect(now()).toHaveLength(5);
    expect(now().find((s) => s.id === 'far')).toBeTruthy();
    undoDoc(sid, doc.id);
    expect(now().map((s) => s.id)).toEqual(['a', 'b', 'far']);
  });
  it('with objects picked it cuts only those; a line that crosses nothing cuts nothing', () => {
    const { sid, doc, layer, now } = setup([rect('a', 0, 0, 100, 100, '#f00'), rect('b', 0, 0, 100, 100, '#0f0')]);
    setObjectPicks(doc.id, [{ layerId: layer.id, ids: ['a'] }]);
    expect(knifeCut(sid, doc.id, [[200, -10], [200, 110]])).toBe(0);
    expect(knifeCut(sid, doc.id, [[50, -10], [50, 110]])).toBe(1);
    expect(now()).toHaveLength(3);
    expect(now().find((s) => s.id === 'b')).toBeTruthy();
  });
  it('cuts an outline-only line', () => {
    const line = { ...base, id: 'ln', type: 'line', x: 0, y: 50, w: 100, h: 0, stroke: '#000', strokeWidth: 2 } as VectorShape;
    const { sid, doc, now } = setup([line]);
    expect(knifeCut(sid, doc.id, [[50, 0], [50, 100]])).toBe(1);
    expect(now()).toHaveLength(2);
  });
  it('cut the document: two cropped copies, the original stays', async () => {
    const { sid, doc } = setup([rect('a', 0, 0, 100, 100, '#f00')]);
    expect(documentCutLine([[100, 0], [101, 200]])).toEqual({ axis: 'x', at: 100.5 });
    expect(typeof documentCutLine([[0, 0], [100, 100]])).toBe('string');
    expect(await cutDocument(sid, doc.id, 'x', 150)).toBeNull();
    const docs = sessionDocs(sid), left = docs.find((d) => d.name.endsWith('(left)'))!, right = docs.find((d) => d.name.endsWith('(right)'))!;
    expect([left.width, left.height, right.width, right.height]).toEqual([150, 200, 250, 200]);
    expect(getDoc(sid, doc.id)!.width).toBe(400);
    expect(left.layers[0].id).not.toBe(doc.layers[0].id);
    expect(await cutDocument(sid, doc.id, 'y', 0)).toMatch(/cross/);
  });
});
