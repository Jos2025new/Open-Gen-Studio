import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { addDoc, getDoc, sessionDocs } from '../src/engine/design/actions';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { duplicateDoc, newArtboardLike } from '../src/engine/design/docPages';
import { useStore } from '../src/store/store';
import type { VectorLayer, VectorShape } from '../src/engine/types';

const rect = { id: 'a', type: 'rect', x: 0, y: 0, w: 10, h: 10, fill: '#f00', stroke: null, strokeWidth: 0, radius: 0 } as VectorShape;
function setup() {
  const sid = useStore.getState().activeSessionId, layer = { ...newVectorLayer('S'), shapes: [rect] } as VectorLayer;
  const doc = { ...createDoc('Orig', 300, 200, '#123456'), layers: [layer], activeLayerId: layer.id };
  addDoc(sid, doc);
  return { sid, doc };
}

describe('document page actions', () => {
  it('new artboard keeps size and background, is empty and becomes active', () => {
    const { sid, doc } = setup();
    const before = sessionDocs(sid).length, art = newArtboardLike(sid, doc.id)!;
    expect([art.width, art.height, art.background, art.layers.length]).toEqual([300, 200, '#123456', 0]);
    expect(art.id).not.toBe(doc.id);
    expect(sessionDocs(sid)).toHaveLength(before + 1);
    expect(useStore.getState().sessions[sid].activeDocId).toBe(art.id);
  });
  it('duplicate has new ids, the same content and leaves the original', async () => {
    const { sid, doc } = setup();
    const copy = (await duplicateDoc(sid, doc.id))!;
    expect(copy.name).toBe('Orig copy');
    expect(copy.id).not.toBe(doc.id);
    expect(copy.layers[0].id).not.toBe(doc.layers[0].id);
    expect((copy.layers[0] as VectorLayer).shapes).toHaveLength(1);
    expect(getDoc(sid, doc.id)!.layers[0].id).toBe(doc.layers[0].id);
  });
  it('returns null for a missing document', () => {
    expect(newArtboardLike(useStore.getState().activeSessionId, 'nope')).toBeNull();
  });
});
