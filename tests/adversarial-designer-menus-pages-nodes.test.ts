import { beforeEach, describe, expect, it } from 'vitest';
import { resetStore } from './library-kits-final-fixtures';
import { addVectorLayer, getDoc, newBlankDoc, patchLayer, sessionDocs } from '../src/engine/design/actions';
import { placeGuide } from '../src/engine/design/guides';
import { duplicateDoc, newArtboardLike } from '../src/engine/design/docPages';
import { clickExitsNodeEdit, segsBounds } from '../src/engine/design/nodeEditExit';
import { newDocFromTemplate, saveDocAsTemplate } from '../src/engine/libraryTemplate';
import type { ShapeSpec } from '../src/engine/shapeSpec';
import type { VectorLayer } from '../src/engine/types';

const spec = (fill: string): ShapeSpec => ({ type: 'rect', x: 0, y: 0, w: 10, h: 10, fill, stroke: null, strokeWidth: 0, radius: 0 });
const noGuides = (d: { guides?: { x?: number[]; y?: number[] } }) => [d.guides?.x ?? [], d.guides?.y ?? []];
const vectorOf = (sid: string, docId: string) => getDoc(sid, docId)!.layers.find((l) => l.type === 'vector') as VectorLayer;

describe('adversarial: document pages', () => {
  let sid: string;
  beforeEach(() => { sid = resetStore().id; });

  it('editing one shape of a duplicate leaves the original document exactly as it was', async () => {
    const doc = newBlankDoc(sid, { label: 'Orig', width: 120, height: 90 });
    addVectorLayer(sid, doc.id, [spec('#fe1010'), spec('#1020f0')]);
    const copy = (await duplicateDoc(sid, doc.id))!;
    const copyLayer = copy.layers.find((l) => l.type === 'vector') as VectorLayer;
    patchLayer(sid, copy.id, copyLayer.id, { shapes: copyLayer.shapes.map((s, i) => (i === 0 ? { ...s, fill: '#000000' } : s)) });
    expect(vectorOf(sid, copy.id).shapes[0].fill).toBe('#000000');
    expect(vectorOf(sid, doc.id).shapes.map((s) => s.fill)).toEqual(['#fe1010', '#1020f0']);
    expect(vectorOf(sid, doc.id).shapes.map((s) => s.id)).not.toEqual(copyLayer.shapes.map((s) => s.id));
  });

  it('a duplicate keeps the lock of its layers and gets a fresh artboard of its own', async () => {
    const doc = newBlankDoc(sid, { label: 'Lock', width: 60, height: 60 });
    addVectorLayer(sid, doc.id, [spec('#fe1010')]);
    patchLayer(sid, doc.id, vectorOf(sid, doc.id).id, { locked: true });
    const copy = (await duplicateDoc(sid, doc.id))!;
    expect(copy.layers.find((l) => l.type === 'vector')!.locked).toBe(true);
    expect(copy.width).toBe(60);
  });

  it('two artboards made from the same document are independent of each other and of the source', () => {
    const doc = newBlankDoc(sid, { label: 'Src', width: 300, height: 200 });
    const a = newArtboardLike(sid, doc.id)!, b = newArtboardLike(sid, doc.id)!;
    expect(new Set([doc.id, a.id, b.id]).size).toBe(3);
    expect([b.width, b.height]).toEqual([300, 200]);
    placeGuide(sid, a.id, 'x', 50);
    expect(noGuides(getDoc(sid, b.id)!)).toEqual([[], []]);
    expect(noGuides(getDoc(sid, doc.id)!)).toEqual([[], []]);
    expect(sessionDocs(sid)).toHaveLength(3);
  });
});

describe('adversarial: templates', () => {
  let sid: string;
  beforeEach(() => { sid = resetStore().id; });

  it('editing the document after saving it as a template does not change the template', async () => {
    const doc = newBlankDoc(sid, { label: 'T', width: 100, height: 100 });
    addVectorLayer(sid, doc.id, [spec('#fe1010')]);
    const saved = await saveDocAsTemplate(sid, doc.id, 'Base');
    placeGuide(sid, doc.id, 'y', 70);
    patchLayer(sid, doc.id, vectorOf(sid, doc.id).id, { shapes: [{ ...vectorOf(sid, doc.id).shapes[0], fill: '#00ff00' }] });
    const fromTemplate = await newDocFromTemplate(sid, saved.id);
    expect(noGuides(fromTemplate)).toEqual([[], []]);
    expect((fromTemplate.layers.find((l) => l.type === 'vector') as VectorLayer).shapes[0].fill).toBe('#fe1010');
  });

  it('each document made from a template is its own: editing one does not touch the next', async () => {
    const doc = newBlankDoc(sid, { label: 'T2', width: 80, height: 80 });
    addVectorLayer(sid, doc.id, [spec('#fe1010')]);
    const saved = await saveDocAsTemplate(sid, doc.id, 'Two');
    const first = await newDocFromTemplate(sid, saved.id);
    const second = await newDocFromTemplate(sid, saved.id);
    expect(second.id).not.toBe(first.id);
    patchLayer(sid, first.id, (first.layers.find((l) => l.type === 'vector') as VectorLayer).id, { locked: true });
    expect(getDoc(sid, second.id)!.layers.find((l) => l.type === 'vector')!.locked).toBeFalsy();
  });
});

describe('adversarial: node edit exit', () => {
  const box = segsBounds([{ c: 'M', p: [[10, 10]] }, { c: 'C', p: [[20, 0], [40, 50], [50, 40]] }] as never);

  it('with no edited path at all, any click on the canvas exits the editing', () => {
    expect(clickExitsNodeEdit(false, { x: 5, y: 5 }, [])).toBe(true);
  });

  it('a click exactly on the box border counts as inside and does not exit', () => {
    expect(clickExitsNodeEdit(false, { x: 10, y: 10 }, [box])).toBe(false);
    expect(clickExitsNodeEdit(false, { x: 50, y: 50 }, [box])).toBe(false);
  });

  it('a click just past the margin exits, one inside the margin does not', () => {
    expect(clickExitsNodeEdit(false, { x: 56, y: 20 }, [box], 5)).toBe(true);
    expect(clickExitsNodeEdit(false, { x: 55, y: 20 }, [box], 5)).toBe(false);
  });

  it('a drag that starts on empty space never exits, even with no shapes at all', () => {
    expect(clickExitsNodeEdit(true, { x: 999, y: 999 }, [])).toBe(false);
  });
});
