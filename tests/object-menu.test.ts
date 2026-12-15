// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { addDoc, getDoc, undoDoc } from '../src/engine/design/actions';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { setObjectPick, useObjectSelection } from '../src/engine/design/objectSelection';
import { clearCopiedStyle, clearObjectClipboard, copyObjects, copyStyle, fitInBox, isHeldSvg, pasteObjects, pasteStyle } from '../src/engine/design/objectClipboard';
import { docOfShapes } from '../src/engine/design/objectMenuActions';
import { useStore } from '../src/store/store';
import type { VectorLayer, VectorShape } from '../src/engine/types';

vi.stubGlobal('Path2D', class { constructor(public d?: string) {} });
afterEach(() => { useObjectSelection.setState({ byDoc: {} }); clearObjectClipboard(); clearCopiedStyle(); });
const rect = (id: string, x: number, y: number, w: number, h: number, fill: string, extra: Partial<VectorShape> = {}) => ({ id, type: 'rect', x, y, w, h, fill, stroke: null, strokeWidth: 0, radius: 0, ...extra }) as VectorShape;

function setup(ids: string[]) {
  const sid = useStore.getState().activeSessionId, doc = createDoc('Menu', 400, 400);
  const layer = { ...newVectorLayer('Shapes'), shapes: [rect('a', 10, 10, 50, 40, '#f00', { stroke: '#000', strokeWidth: 3, fillOpacity: 0.5 }), rect('b', 100, 100, 20, 20, '#0f0'), rect('c', 200, 200, 30, 30, '#00f')] } as VectorLayer;
  doc.layers = [layer]; doc.activeLayerId = layer.id;
  addDoc(sid, doc);
  setObjectPick(doc.id, { layerId: layer.id, ids });
  return { sid, doc, layer, shapes: () => (getDoc(sid, doc.id)!.layers[0] as VectorLayer).shapes as VectorShape[] };
}

describe('object menu: copy and paste objects', () => {
  it('copies picked shapes as SVG text and pastes offset copies with new ids, one undo step', () => {
    const { sid, doc, layer, shapes } = setup(['a', 'b']);
    const svg = copyObjects(sid, doc.id)!;
    expect(svg).toContain('<svg');
    expect(isHeldSvg(svg)).toBe(true);
    expect(isHeldSvg('other text')).toBe(false);
    const ids = pasteObjects(sid, doc.id)!;
    expect(ids).toHaveLength(2);
    expect(shapes()).toHaveLength(5);
    const copy = shapes().find((s) => s.id === ids[0])!;
    expect([copy.x, copy.y]).toEqual([22, 22]);
    expect(useObjectSelection.getState().byDoc[doc.id]).toEqual([{ layerId: layer.id, ids }]);
    undoDoc(sid, doc.id);
    expect(shapes().map((s) => s.id)).toEqual(['a', 'b', 'c']);
  });
  it('a second paste offsets further; nothing copied pastes nothing', () => {
    const { sid, doc, shapes } = setup(['c']);
    expect(pasteObjects(sid, doc.id)).toBeNull();
    copyObjects(sid, doc.id);
    pasteObjects(sid, doc.id);
    const second = pasteObjects(sid, doc.id)!;
    expect(shapes().find((s) => s.id === second[0])!.x).toBe(224);
  });
});

describe('object menu: copy and paste properties', () => {
  it('gives every picked shape the look of the first one, keeps geometry, one undo step', () => {
    const { sid, doc, shapes } = setup(['a']);
    expect(copyStyle(sid, doc.id)).toBe(true);
    setObjectPick(doc.id, { layerId: getDoc(sid, doc.id)!.layers[0].id, ids: ['b', 'c'] });
    expect(pasteStyle(sid, doc.id)).toBe(2);
    for (const id of ['b', 'c']) {
      const s = shapes().find((x) => x.id === id)!;
      expect([s.fill, s.stroke, s.strokeWidth, s.fillOpacity]).toEqual(['#f00', '#000', 3, 0.5]);
    }
    expect(shapes().find((s) => s.id === 'b')!.x).toBe(100);
    undoDoc(sid, doc.id);
    expect(shapes().find((s) => s.id === 'b')!.fill).toBe('#0f0');
  });
});

describe('object menu: replace and save geometry', () => {
  it('fits an image into the box without distortion, centered', () => {
    expect(fitInBox({ x: 10, y: 20, w: 100, h: 50 }, 200, 200)).toEqual({ x: 35, y: 20, width: 50, height: 50 });
    expect(fitInBox({ x: 0, y: 0, w: 100, h: 50 }, 400, 100)).toEqual({ x: 0, y: 12.5, width: 100, height: 25 });
  });
  it('the asset document holds the shapes at the origin, sized to their box', () => {
    const d = docOfShapes([rect('a', 10, 20, 30, 40, '#f00'), rect('b', 50, 70, 10, 10, '#0f0')], 'Object')!;
    expect([d.width, d.height]).toEqual([50, 60]);
    const shapes = (d.layers[0] as VectorLayer).shapes;
    expect([shapes[0].x, shapes[0].y, shapes[1].x, shapes[1].y]).toEqual([0, 0, 40, 50]);
  });
});
