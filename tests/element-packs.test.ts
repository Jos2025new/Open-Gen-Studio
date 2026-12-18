// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

const { blobs } = vi.hoisted(() => ({ blobs: new Map<string, Blob>() }));
vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  blobDb: {
    hasLocal: async (k: string) => blobs.has(k),
    get: async (k: string) => blobs.get(k),
    set: async (k: string, v: Blob) => { blobs.set(k, v); },
    del: async (k: string) => { blobs.delete(k); },
    delMany: async (ks: string[]) => { ks.forEach((k) => blobs.delete(k)); },
  },
}));

import { createDoc, newTextLayer, shapeBox } from '../src/engine/design/doc';
import { addDoc, getDoc, mutateDoc, undoDoc } from '../src/engine/design/docActions';
import {
  addSelectedToCollection,
  BASIC_SHAPES,
  createElementCollection,
  DECORATIVE_ELEMENTS,
  deleteElementCollection,
  elementSetsOf,
  importElementPack,
  importLibraryCollectionToDoc,
  insertElementItem,
  loadElementCollectionFromLibrary,
  removeElementCollectionFromLibrary,
  removeItemFromCollection,
  saveElementCollectionToLibrary,
} from '../src/engine/design/elementPacks';
import { objectPicks, setObjectPick } from '../src/engine/design/objectSelection';
import { templatesOf } from '../src/engine/libraryTemplate';
import { newSession, useStore } from '../src/store/store';

function makeSessionDoc(w = 1000, h = 800) {
  const sid = newSession();
  const doc = createDoc('Canvas', w, h);
  addDoc(sid, doc);
  return { sid, docId: doc.id };
}

describe('elementPacks', () => {
  it('provides 12 basic shapes and 6 decorative elements and inserts in 1 undo step centered on active page', () => {
    expect(BASIC_SHAPES).toHaveLength(12);
    expect(DECORATIVE_ELEMENTS).toHaveLength(6);

    const { sid, docId } = makeSessionDoc(1000, 800);
    const star = BASIC_SHAPES.find((s) => s.name === 'Star')!;
    const layerId = insertElementItem(sid, docId, star);
    expect(layerId).toBeTruthy();

    let doc = getDoc(sid, docId)!;
    expect(doc.layers).toHaveLength(1);
    const layer = doc.layers[0];
    expect(layer.type).toBe('vector');
    expect(layer.name).toBe('Star');
    if (layer.type === 'vector') {
      const box = shapeBox(layer.shapes[0]);
      const cx = box.x + box.w / 2;
      const cy = box.y + box.h / 2;
      expect(Math.abs(cx - 500)).toBeLessThan(2);
      expect(Math.abs(cy - 400)).toBeLessThan(2);
      expect(objectPicks(docId)).toEqual([{ layerId: layer.id, ids: [layer.shapes[0].id] }]);
    }

    const ribbon = DECORATIVE_ELEMENTS.find((d) => d.name === 'Ribbon')!;
    insertElementItem(sid, docId, ribbon);
    doc = getDoc(sid, docId)!;
    expect(doc.layers).toHaveLength(2);
    expect(doc.layers[1].name).toBe('Ribbon');

    undoDoc(sid, docId);
    expect(getDoc(sid, docId)!.layers).toHaveLength(1);
    undoDoc(sid, docId);
    expect(getDoc(sid, docId)!.layers).toHaveLength(0);
  });

  it('creates empty collection, captures selected vector shapes, removes item, and deletes collection', () => {
    const { sid, docId } = makeSessionDoc(1000, 1000);
    expect(createElementCollection(sid, docId, '   ')).toBeNull();

    const col = createElementCollection(sid, docId, 'Icons')!;
    expect(col.name).toBe('Icons');
    expect(col.items).toHaveLength(0);

    // No vector shapes selected -> false
    mutateDoc(sid, docId, (d) => ({ ...d, layers: [newTextLayer('Txt', 'Hi', { x: 10, y: 10, width: 100 })] }));
    setObjectPick(docId, null);
    expect(addSelectedToCollection(sid, docId, col.id)).toBe(false);

    // Insert a vector shape (auto-selected) and capture into collection
    insertElementItem(sid, docId, BASIC_SHAPES[0]);
    expect(addSelectedToCollection(sid, docId, col.id, 'My Rect')).toBe(true);

    let updated = getDoc(sid, docId)!.elementPacks!.find((c) => c.id === col.id)!;
    expect(updated.items).toHaveLength(1);
    expect(updated.items[0].name).toBe('My Rect');
    expect(updated.items[0].shapes).toHaveLength(1);

    expect(removeItemFromCollection(sid, docId, col.id, updated.items[0].id)).toBe(true);
    updated = getDoc(sid, docId)!.elementPacks!.find((c) => c.id === col.id)!;
    expect(updated.items).toHaveLength(0);

    expect(deleteElementCollection(sid, docId, col.id)).toBe(true);
    expect(getDoc(sid, docId)!.elementPacks).toHaveLength(0);
  });

  it('saves empty & populated collections to Library (excluded from templatesOf) and loads them into another doc', async () => {
    const { sid, docId } = makeSessionDoc(800, 800);
    const col = createElementCollection(sid, docId, 'Brand Stickers')!;
    const savedEmpty = await saveElementCollectionToLibrary(sid, col);
    expect(savedEmpty).toBeTruthy();
    expect(savedEmpty!.template).toBe('elements');

    const lib = useStore.getState().library;
    expect(elementSetsOf(lib).some((s) => s.id === savedEmpty!.id)).toBe(true);
    expect(templatesOf(lib).some((s) => s.id === savedEmpty!.id)).toBe(false);

    insertElementItem(sid, docId, BASIC_SHAPES[7]); // Star
    addSelectedToCollection(sid, docId, col.id, 'Brand Star');
    const populated = getDoc(sid, docId)!.elementPacks!.find((c) => c.id === col.id)!;
    await saveElementCollectionToLibrary(sid, populated);

    const loaded = await loadElementCollectionFromLibrary(savedEmpty!.id);
    expect(loaded?.name).toBe('Brand Stickers');
    expect(loaded?.items).toHaveLength(1);
    expect(loaded?.items[0].name).toBe('Brand Star');

    const other = createDoc('Other', 600, 600);
    addDoc(sid, other);
    expect(await importLibraryCollectionToDoc(sid, other.id, savedEmpty!.id)).toBe(true);
    expect(getDoc(sid, other.id)!.elementPacks).toHaveLength(1);

    await removeElementCollectionFromLibrary(savedEmpty!.id);
    expect(elementSetsOf(useStore.getState().library).some((s) => s.id === savedEmpty!.id)).toBe(false);
  });

  it('imports .svg and .json element packs into doc.elementPacks', () => {
    const { sid, docId } = makeSessionDoc(800, 800);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#ff0000"/><rect x="10" y="10" width="20" height="20" fill="#00ff00"/></svg>`;
    const svgRes = importElementPack(sid, docId, 'badge.svg', svg);
    expect(svgRes.ok).toBe(true);
    if (svgRes.ok) {
      expect(svgRes.collection.name).toBe('badge');
      expect(svgRes.collection.items).toHaveLength(1);
      expect(svgRes.collection.items[0].shapes).toHaveLength(2);
    }

    const json = JSON.stringify({
      name: 'UI Kit',
      items: [{ id: 'i1', name: 'Chip', shapes: [{ id: 's1', type: 'rect', x: 0, y: 0, w: 100, h: 40, fill: '#334155', stroke: null, strokeWidth: 0, radius: 20 }] }],
    });
    const jsonRes = importElementPack(sid, docId, 'kit.json', json);
    expect(jsonRes.ok).toBe(true);
    if (jsonRes.ok) {
      expect(jsonRes.collection.name).toBe('UI Kit');
      expect(jsonRes.collection.items).toHaveLength(1);
    }

    const badJson = importElementPack(sid, docId, 'broken.json', '{not json');
    expect(badJson.ok).toBe(false);
    expect(getDoc(sid, docId)!.elementPacks).toHaveLength(2);
  });

  it('rejects non-whitelisted shape types, non-finite geometry, and invalid viewBox in JSON packs', () => {
    const { sid, docId } = makeSessionDoc(800, 800);
    const badType = JSON.stringify({ items: [{ name: 'Bad', shapes: [{ type: 'script', x: 0, y: 0, w: 10, h: 10 }] }] });
    expect(importElementPack(sid, docId, 'bad-type.json', badType).ok).toBe(false);

    const badGeom = JSON.stringify({ items: [{ name: 'NaN', shapes: [{ type: 'rect', x: '10', y: 0, w: 20, h: 20 }] }] });
    expect(importElementPack(sid, docId, 'bad-geom.json', badGeom).ok).toBe(false);

    const infGeom = '{"items":[{"name":"Inf","shapes":[{"type":"rect","x":0,"y":0,"w":20,"h":20}],"viewBox":{"w":1e999,"h":100}}]}';
    expect(importElementPack(sid, docId, 'inf-vb.json', infGeom).ok).toBe(false);
  });

  it('rejects empty/malformed SVGs and sanitizes scripts while keeping safe vector shapes', () => {
    const { sid, docId } = makeSessionDoc(800, 800);
    expect(importElementPack(sid, docId, 'empty.svg', '<svg xmlns="http://www.w3.org/2000/svg"></svg>').ok).toBe(false);
    expect(importElementPack(sid, docId, 'malformed.svg', '<svg><rect').ok).toBe(false);

    const xssSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><script>alert(1)</script><rect width="50" height="50" fill="#123456"/></svg>';
    const res = importElementPack(sid, docId, 'xss.svg', xssSvg);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.collection.items).toHaveLength(1);
      expect(res.collection.items[0].shapes).toHaveLength(1);
      expect(res.collection.items[0].shapes[0].type).toBe('rect');
    }
  });

  it('rejects empty JSON structures and handles __proto__ safely without polluting Object.prototype', () => {
    const { sid, docId } = makeSessionDoc(800, 800);
    expect(importElementPack(sid, docId, 'empty.json', '{}').ok).toBe(false);
    expect(importElementPack(sid, docId, 'empty-items.json', '{"items":[]}').ok).toBe(false);
    expect(importElementPack(sid, docId, 'empty-shapes.json', '{"items":[{"shapes":[]}]}').ok).toBe(false);

    const protoPayload = '{"name":"Safe","items":[{"name":"Box","shapes":[{"type":"rect","x":0,"y":0,"w":20,"h":20,"__proto__":{"polluted":true}}]}]}';
    const res = importElementPack(sid, docId, 'proto.json', protoPayload);
    expect(res.ok).toBe(true);
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
  });

  it('saveElementCollectionToLibrary never mutates activeDocId during save', async () => {
    const { sid, docId } = makeSessionDoc(800, 800);
    const col = createElementCollection(sid, docId, 'Stable Doc')!;
    const seenActiveIds: Array<string | null | undefined> = [];
    const unsub = useStore.subscribe((state) => {
      seenActiveIds.push(state.sessions[sid]?.activeDocId);
    });
    try {
      const saved = await saveElementCollectionToLibrary(sid, col);
      expect(saved).toBeTruthy();
      expect(seenActiveIds.every((id) => id === docId)).toBe(true);
      expect(useStore.getState().sessions[sid]?.activeDocId).toBe(docId);
    } finally {
      unsub();
    }
  });

  it('importElementPack falls back to "Imported pack" on blank filename and accepts SVG without .svg extension', () => {
    const { sid, docId } = makeSessionDoc(800, 800);
    const res = importElementPack(sid, docId, '   ', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><circle cx="20" cy="20" r="10"/></svg>');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.collection.name).toBe('Imported pack');
      expect(res.collection.items[0].shapes).toHaveLength(1);
    }
  });
});
