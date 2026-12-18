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

import { createDoc, newTextLayer } from '../src/engine/design/doc';
import { addDoc, getDoc, mutateDoc } from '../src/engine/design/docActions';
import { listPlaceholders } from '../src/engine/design/placeholders';
import { addLayoutGrid, DEFAULT_LAYOUT_GRID_COLOR } from '../src/engine/design/layoutGrid';
import { applyLayoutSet, applyLayoutSlots, clearLayoutSlots, gridToLayoutSlots, guidesToLayoutSlots, LAYOUT_PRESETS, layoutSetsOf, removeLayoutSet, saveLayoutSet, sliceGridToLayout, sliceGuidesToLayout } from '../src/engine/design/layoutTemplates';
import { templatesOf } from '../src/engine/libraryTemplate';
import { newSession, useStore } from '../src/store/store';

function makeSessionDoc(w: number, h: number) {
  const sid = newSession();
  const doc = createDoc('Canvas', w, h);
  addDoc(sid, doc);
  return { sid, docId: doc.id };
}

describe('layoutTemplates', () => {
  it('applyLayoutSlots creates exact placeholder count and replaces previous layout layer without deleting user layers', () => {
    const { sid, docId } = makeSessionDoc(1000, 1000);
    mutateDoc(sid, docId, (d) => ({ ...d, layers: [...d.layers, newTextLayer('Headline', 'Hello', { x: 40, y: 40, width: 200 })] }));
    const twoCols = LAYOUT_PRESETS.find((p) => p.id === 'cols-2')!;
    applyLayoutSlots(sid, docId, twoCols.slots, 20, 0);
    let doc = getDoc(sid, docId)!;
    expect(listPlaceholders(doc)).toHaveLength(2);
    expect(doc.layers.some((l) => l.name === 'Headline')).toBe(true);

    const grid2x2 = LAYOUT_PRESETS.find((p) => p.id === 'grid-2x2')!;
    applyLayoutSlots(sid, docId, grid2x2.slots, 20, 0);
    doc = getDoc(sid, docId)!;
    expect(listPlaceholders(doc)).toHaveLength(4);
    expect(doc.layers.filter((l) => l.name === 'Layout')).toHaveLength(1);
    expect(doc.layers.some((l) => l.name === 'Headline')).toBe(true);
  });

  it('clearLayoutSlots removes auto-generated layout layers while keeping user layers', () => {
    const { sid, docId } = makeSessionDoc(800, 600);
    mutateDoc(sid, docId, (d) => ({ ...d, layers: [...d.layers, newTextLayer('Keep', 'Yes', { x: 20, y: 20, width: 100 })] }));
    applyLayoutSlots(sid, docId, LAYOUT_PRESETS[0].slots, 12, 0);
    expect(listPlaceholders(getDoc(sid, docId)!)).toHaveLength(1);
    clearLayoutSlots(sid, docId);
    const after = getDoc(sid, docId)!;
    expect(listPlaceholders(after)).toHaveLength(0);
    expect(after.layers.some((l) => l.name === 'Keep')).toBe(true);
  });

  it('saveLayoutSet rejects when doc has 0 placeholders or empty name', async () => {
    const { sid, docId } = makeSessionDoc(800, 600);
    const blank = getDoc(sid, docId)!;
    expect(await saveLayoutSet(sid, blank, 'My Layout')).toBe(false);
    applyLayoutSlots(sid, docId, LAYOUT_PRESETS[1].slots, 12, 0);
    expect(await saveLayoutSet(sid, getDoc(sid, docId)!, '   ')).toBe(false);
  });

  it('saveLayoutSet + applyLayoutSet scales slots to a new canvas size and templatesOf excludes "layout"', async () => {
    const { sid, docId } = makeSessionDoc(1000, 500);
    applyLayoutSlots(sid, docId, LAYOUT_PRESETS.find((p) => p.id === 'cols-2')!.slots, 0, 0);
    const ok = await saveLayoutSet(sid, getDoc(sid, docId)!, 'Split 50/50');
    expect(ok).toBe(true);

    const saved = layoutSetsOf(useStore.getState().library);
    expect(saved.some((s) => s.name === 'Split 50/50')).toBe(true);
    expect(templatesOf(useStore.getState().library).some((s) => s.name === 'Split 50/50')).toBe(false);

    const target = makeSessionDoc(400, 800);
    const entry = saved.find((s) => s.name === 'Split 50/50')!;
    const applied = await applyLayoutSet(target.sid, target.docId, entry.id, 0);
    expect(applied).toBe(true);
    const targetDoc = getDoc(target.sid, target.docId)!;
    const ph = listPlaceholders(targetDoc);
    expect(ph).toHaveLength(2);
    const layer = targetDoc.layers.find((l) => l.type === 'vector')!;
    expect(layer.type === 'vector' && layer.shapes[1].x).toBeCloseTo(200, 1);
    expect(layer.type === 'vector' && layer.shapes[1].h).toBeCloseTo(800, 1);

    await removeLayoutSet(entry.id);
    expect(layoutSetsOf(useStore.getState().library).some((s) => s.id === entry.id)).toBe(false);
  });

  it('gridToLayoutSlots converts columns, rows, and col×row intersections', () => {
    const base = createDoc('GridDoc', 1000, 500);
    const withCols = addLayoutGrid(base, { kind: 'columns', count: 2, gutter: 0, margin: 0, color: DEFAULT_LAYOUT_GRID_COLOR }).doc;
    expect(gridToLayoutSlots(withCols)).toEqual([
      { x: 0, y: 0, w: 0.5, h: 1 },
      { x: 0.5, y: 0, w: 0.5, h: 1 },
    ]);
    const withRows = addLayoutGrid(base, { kind: 'rows', count: 2, gutter: 0, margin: 0, color: DEFAULT_LAYOUT_GRID_COLOR }).doc;
    expect(gridToLayoutSlots(withRows)).toEqual([
      { x: 0, y: 0, w: 1, h: 0.5 },
      { x: 0, y: 0.5, w: 1, h: 0.5 },
    ]);
    const withBoth = addLayoutGrid(withCols, { kind: 'rows', count: 2, gutter: 0, margin: 0, color: DEFAULT_LAYOUT_GRID_COLOR }).doc;
    expect(gridToLayoutSlots(withBoth)).toHaveLength(4);
  });

  it('guidesToLayoutSlots handles 1 vertical, 1×1, 0 inner guides, and edge deduplication', () => {
    const blank = createDoc('GuideDoc', 1000, 800);
    expect(guidesToLayoutSlots(blank)).toEqual([]);
    expect(guidesToLayoutSlots({ ...blank, guides: { x: [0, 1000], y: [0, 800] } })).toEqual([]);
    expect(guidesToLayoutSlots({ ...blank, guides: { x: [500, 500, 0, 1000], y: [] } })).toEqual([
      { x: 0, y: 0, w: 0.5, h: 1 },
      { x: 0.5, y: 0, w: 0.5, h: 1 },
    ]);
    expect(guidesToLayoutSlots({ ...blank, guides: { x: [500], y: [400] } })).toHaveLength(4);

    const { sid, docId } = makeSessionDoc(1000, 800);
    mutateDoc(sid, docId, (d) => ({ ...d, guides: { x: [500], y: [400] } }));
    expect(sliceGuidesToLayout(sid, docId)).toBe(true);
    expect(listPlaceholders(getDoc(sid, docId)!)).toHaveLength(4);
    mutateDoc(sid, docId, (d) => addLayoutGrid(d, { kind: 'columns', count: 3, gutter: 24, margin: 0, color: DEFAULT_LAYOUT_GRID_COLOR }).doc);
    expect(sliceGridToLayout(sid, docId)).toBe(true);
    expect(listPlaceholders(getDoc(sid, docId)!)).toHaveLength(3);
  });
});
