import { beforeEach, describe, expect, it } from 'vitest';
import { createDoc, newRasterLayer, newVectorLayer } from '../src/engine/design/doc';
import { addDoc, getDoc } from '../src/engine/design/docActions';
import { PAGE_1_ID } from '../src/engine/design/pages';
import { duplicatePageAction, movePageAction } from '../src/engine/design/pageOps';
import type { VectorLayer } from '../src/engine/types';
import { useStore } from '../src/store/store';

const sid = 'sess-r3b-pages';
function seed() {
  useStore.setState({
    activeSessionId: sid,
    sessions: { [sid]: { id: sid, title: 'T', titleLocked: false, createdAt: 1, updatedAt: 1, pinned: false, feed: [], graph: { nodes: [], edges: [] }, docs: [], activeDocId: null, agents: {} } as never },
  });
  const doc = createDoc('D', 400, 300, '#fff');
  // One vector layer with a shape on page 1 and one far outside it (on the canvas): the layer box is not inside.
  const v = newVectorLayer('V', [
    { type: 'rect', x: 10, y: 10, w: 50, h: 50, fill: '#f00', stroke: null, strokeWidth: 0, radius: 0 },
    { type: 'rect', x: 900, y: 10, w: 50, h: 50, fill: '#00f', stroke: null, strokeWidth: 0, radius: 0 },
  ]);
  const inImg = newRasterLayer('In', { x: 100, y: 100, width: 50, height: 50 }, { width: 50, height: 50 });
  const outImg = newRasterLayer('Out', { x: 380, y: 100, width: 50, height: 50 }, { width: 50, height: 50 });
  doc.layers = [v, inImg, outImg];
  addDoc(sid, doc);
  return { docId: doc.id, v, inImg, outImg };
}

describe('page move / duplicate act per object inside the page', () => {
  beforeEach(() => useStore.setState({ sessions: {}, activeSessionId: '' }));

  it('moving the page (default, as the overlay and the command) moves only the shapes and layers fully inside', () => {
    const { docId, v, inImg, outImg } = seed();
    movePageAction(sid, docId, PAGE_1_ID, 0, 500);
    const d = getDoc(sid, docId)!;
    const vl = d.layers.find((l) => l.id === v.id) as VectorLayer;
    expect(vl.shapes.map((s) => s.y)).toEqual([510, 10]);
    expect(d.layers.find((l) => l.id === inImg.id)).toMatchObject({ y: 600 });
    expect(d.layers.find((l) => l.id === outImg.id)).toMatchObject({ y: 100 });
  });

  it('duplicate with objects copies the inside shapes, not the whole layer', () => {
    const { docId, v } = seed();
    const page = duplicatePageAction(sid, docId, PAGE_1_ID, true)!;
    const d = getDoc(sid, docId)!;
    const copies = d.layers.slice(3);
    expect(copies).toHaveLength(2); // the vector part and the inside image
    const vc = copies[0] as VectorLayer;
    expect(vc.shapes).toHaveLength(1);
    expect(vc.shapes[0].id).not.toBe(v.shapes[0].id);
    expect(vc.shapes[0].x).toBe(10 + page.x);
  });
});
