// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { addDoc, getDoc, mutateDoc, undoDoc } from '../src/engine/design/actions';
import { createDoc, newVectorLayer, paintBox } from '../src/engine/design/doc';
import { objectPicks, setObjectPick, useObjectSelection } from '../src/engine/design/objectSelection';
import { clearCopiedStyle, clearObjectClipboard, copyObjects, copyStyle, duplicateObjects, pasteObjects, pasteStyle, pasteSvgText } from '../src/engine/design/objectClipboard';
import { docOfShapes } from '../src/engine/design/objectMenuActions';
import { pasteFromSystemClipboard } from '../src/components/designer/designerClipboard';
import { useStore } from '../src/store/store';
import type { VectorLayer, VectorShape } from '../src/engine/types';

/* The clipboard as in Illustrator and Inkscape: the system clipboard's SVG pastes as shapes, in place or offset, Ctrl+D repeats its move, properties paste by parts, the export box holds the stroke. */

vi.stubGlobal('Path2D', class { constructor(public d?: string) {} });
afterEach(() => { useObjectSelection.setState({ byDoc: {} }); clearObjectClipboard(); clearCopiedStyle(); vi.unstubAllGlobals(); vi.stubGlobal('Path2D', class { constructor(public d?: string) {} }); useStore.setState((st) => ({ ui: { ...st.ui, toasts: [] } })); });
const toasts = () => useStore.getState().ui.toasts.map((t) => t.text);
const clipboard = (api: Partial<Clipboard>) => vi.stubGlobal('navigator', { ...navigator, clipboard: api });
const rect = (id: string, x: number, y: number, w: number, h: number, extra: Partial<VectorShape> = {}) => ({ id, type: 'rect', x, y, w, h, fill: '#f00', stroke: null, strokeWidth: 0, radius: 0, ...extra }) as VectorShape;

function setup(shapes: VectorShape[] = [rect('a', 10, 10, 50, 40), rect('b', 100, 100, 20, 20, { fill: '#0f0', stroke: '#000', strokeWidth: 4, blur: 2 })]) {
  const sid = useStore.getState().activeSessionId, doc = createDoc('Clip', 400, 400);
  const layer = { ...newVectorLayer('Shapes'), shapes } as VectorLayer;
  doc.layers = [layer]; doc.activeLayerId = layer.id;
  addDoc(sid, doc);
  return { sid, doc, layer, shapes: () => (getDoc(sid, doc.id)!.layers[0] as VectorLayer).shapes as VectorShape[] };
}
const byId = (list: VectorShape[], id: string) => list.find((s) => s.id === id)!;

describe('paste from the system clipboard', () => {
  it('an SVG from another app becomes shapes, centred in the view, one undo step', async () => {
    const { sid, doc, shapes } = setup();
    const svg = '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect x="0" y="0" width="40" height="20" fill="#00f"/></svg>\n';
    const ids = (await pasteSvgText(sid, doc.id, svg, { view: { x: 200, y: 200, w: 100, h: 100 } }))!;
    expect(ids).toHaveLength(1);
    const s = byId(shapes(), ids[0]);
    expect([s.type, s.x, s.y, s.w, s.h]).toEqual(['rect', 230, 240, 40, 20]);
    undoDoc(sid, doc.id);
    expect(shapes().map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('an SVG the importer refuses throws its reason', async () => {
    const { sid, doc, shapes } = setup();
    await expect(pasteSvgText(sid, doc.id, '<svg xmlns="http://www.w3.org/2000/svg"><rect></svg>')).rejects.toThrow(/not valid SVG/);
    expect(shapes()).toHaveLength(2);
  });

  it('plain text does nothing', async () => {
    const { sid, doc, shapes } = setup();
    expect(await pasteSvgText(sid, doc.id, 'hello <svg> world')).toBeNull();
    expect(shapes()).toHaveLength(2);
  });

  it('the SVG OGS copied pastes the held shapes with every field', async () => {
    const { sid, doc, layer, shapes } = setup();
    setObjectPick(doc.id, { layerId: layer.id, ids: ['b'] });
    const svg = copyObjects(sid, doc.id)!;
    const [id] = (await pasteSvgText(sid, doc.id, svg))!;
    expect(byId(shapes(), id)).toMatchObject({ x: 112, y: 112, blur: 2, strokeWidth: 4 });
  });
});

describe('where a paste goes', () => {
  it('in place keeps the position; a paste offsets 12 px; an original off screen goes to the view centre', () => {
    const { sid, doc, layer, shapes } = setup();
    setObjectPick(doc.id, { layerId: layer.id, ids: ['a'] });
    copyObjects(sid, doc.id);
    const [inPlace] = pasteObjects(sid, doc.id, { inPlace: true })!;
    expect([byId(shapes(), inPlace).x, byId(shapes(), inPlace).y]).toEqual([10, 10]);
    const [offset] = pasteObjects(sid, doc.id, { view: { x: 0, y: 0, w: 400, h: 400 } })!;
    expect([byId(shapes(), offset).x, byId(shapes(), offset).y]).toEqual([22, 22]);
    const [centred] = pasteObjects(sid, doc.id, { view: { x: 1000, y: 1000, w: 200, h: 100 } })!;
    expect([byId(shapes(), centred).x, byId(shapes(), centred).y]).toEqual([1075, 1030]);
  });

  it('the step count restarts in another document', () => {
    const { sid, doc, layer } = setup();
    setObjectPick(doc.id, { layerId: layer.id, ids: ['a'] });
    copyObjects(sid, doc.id);
    pasteObjects(sid, doc.id);
    pasteObjects(sid, doc.id);
    const other = createDoc('Other', 400, 400);
    addDoc(sid, other);
    const [id] = pasteObjects(sid, other.id)!;
    const pasted = getDoc(sid, other.id)!.layers.flatMap((l) => (l.type === 'vector' ? l.shapes : []));
    expect(byId(pasted, id).x).toBe(22);
  });
});

describe('Ctrl+D duplicate', () => {
  it('offsets 12 px, then repeats the move the user gave the copy', () => {
    const { sid, doc, layer, shapes } = setup();
    setObjectPick(doc.id, { layerId: layer.id, ids: ['a'] });
    const [first] = duplicateObjects(sid, doc.id)!;
    expect(byId(shapes(), first).x).toBe(22);
    expect(objectPicks(doc.id)).toEqual([{ layerId: layer.id, ids: [first] }]);
    // The user drags the copy 30 px further right.
    mutateDoc(sid, doc.id, (d) => ({ ...d, layers: d.layers.map((l) => (l.type === 'vector' ? { ...l, shapes: l.shapes.map((s) => (s.id === first ? { ...s, x: 52 } : s)) } : l)) }));
    const [second] = duplicateObjects(sid, doc.id)!;
    expect([byId(shapes(), second).x, byId(shapes(), second).y]).toEqual([94, 34]);
    const [third] = duplicateObjects(sid, doc.id)!;
    expect(byId(shapes(), third).x).toBe(136);
  });
});

describe('paste properties by part', () => {
  it('Fill takes only the fill; the stroke and blur stay', () => {
    const { sid, doc, layer, shapes } = setup();
    setObjectPick(doc.id, { layerId: layer.id, ids: ['b'] });
    copyStyle(sid, doc.id);
    setObjectPick(doc.id, { layerId: layer.id, ids: ['a'] });
    expect(pasteStyle(sid, doc.id, 'fill')).toBe(1);
    expect(byId(shapes(), 'a')).toMatchObject({ fill: '#0f0', stroke: null, strokeWidth: 0 });
    expect(byId(shapes(), 'a').blur).toBeUndefined();
    pasteStyle(sid, doc.id, 'effects');
    expect(byId(shapes(), 'a')).toMatchObject({ blur: 2, strokeWidth: 0 });
  });
});

describe('the export box', () => {
  it('holds the stroke and the blur, so Save to Assets and Copy as PNG do not crop', () => {
    const stroked = rect('s', 10, 10, 20, 20, { stroke: '#000', strokeWidth: 4 });
    expect(paintBox(stroked)).toEqual({ x: 8, y: 8, w: 24, h: 24 });
    expect(paintBox({ ...stroked, strokeAlign: 'outside' })).toEqual({ x: 6, y: 6, w: 28, h: 28 });
    expect(paintBox({ ...stroked, blur: 1 })).toEqual({ x: 5, y: 5, w: 30, h: 30 });
    const d = docOfShapes([stroked], 'Object')!;
    expect([d.width, d.height]).toEqual([24, 24]);
    expect((d.layers[0] as VectorLayer).shapes[0]).toMatchObject({ x: 2, y: 2 });
  });
});

describe('Paste object from the menu', () => {
  const held = () => { const ctx = setup(); setObjectPick(ctx.doc.id, { layerId: ctx.layer.id, ids: ['a'] }); copyObjects(ctx.sid, ctx.doc.id); return ctx; };
  it('a refused read pastes the shapes OGS copied', async () => {
    const { sid, doc, shapes } = held();
    clipboard({ read: () => Promise.reject(new DOMException('no', 'NotAllowedError')) });
    await pasteFromSystemClipboard(sid, doc.id);
    expect(shapes()).toHaveLength(3);
  });
  it('plain text in the clipboard pastes nothing, not even the held shapes', async () => {
    const { sid, doc, shapes } = held();
    clipboard({ read: async () => [{ types: ['text/plain'], getType: async () => ({ text: async () => 'hello' }) }] as unknown as ClipboardItems });
    await pasteFromSystemClipboard(sid, doc.id);
    expect(shapes()).toHaveLength(2);
    expect(toasts()).toEqual([]);
  });
  it('a paste that fails says so once and does not fall back to the held shapes', async () => {
    const { sid, doc, shapes } = held();
    clipboard({ readText: async () => '<svg xmlns="http://www.w3.org/2000/svg"><rect></svg>' });
    await pasteFromSystemClipboard(sid, doc.id);
    expect(shapes()).toHaveLength(2);
    expect(toasts()).toEqual(['Could not paste the SVG: The file is not valid SVG.']);
  });
});

describe('the export box: joins and markers', () => {
  it('a miter join reaches miterLimit × half the width; a marker three stroke widths', () => {
    const stroked = rect('s', 10, 10, 20, 20, { stroke: '#000', strokeWidth: 4, join: 'miter', miter: 3 });
    expect(paintBox(stroked)).toEqual({ x: 4, y: 4, w: 32, h: 32 });
    expect(paintBox({ ...stroked, join: 'round', markerEnd: 'triangle' })).toEqual({ x: -4, y: -4, w: 48, h: 48 });
  });
});
