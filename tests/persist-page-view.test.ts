// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { setUi, useStore, type AppState } from '../src/store/store';
import { createDoc } from '../src/engine/design/doc';
import { sanitizePages } from '../src/engine/design/pages';
// The startup path: main.tsx imports storeWiring, which registers the load sanitizer explicitly.
import { showRepairs } from '../src/engine/storeWiring';

/** The store's own persist round trip: partialize (what is written), JSON, then merge (what a reload reads). */
function reload(mutateSaved?: (saved: Record<string, any>) => void): AppState {
  const o = useStore.persist.getOptions();
  const saved = JSON.parse(JSON.stringify(o.partialize!(useStore.getState())));
  mutateSaved?.(saved);
  // A fresh tab: the current UI has none of the flags until the saved copy brings them.
  const fresh = { ...useStore.getState(), ui: { ...useStore.getState().ui, clipViewToPages: undefined, hidePages: undefined, editingPages: undefined } };
  return o.merge!(saved, fresh) as AppState;
}

describe('page view flags survive a reload (A4)', () => {
  it('«Clip view to pages» and «Hide pages» are written and read back; page editing is not', () => {
    setUi({ clipViewToPages: true, hidePages: true, editingPages: true });
    const ui = reload().ui;
    expect([ui.clipViewToPages, ui.hidePages, ui.editingPages]).toEqual([true, true, undefined]);
    const saved = useStore.persist.getOptions().partialize!(useStore.getState()) as { ui: Record<string, unknown> };
    expect('editingPages' in saved.ui).toBe(false);
  });

  it('a damaged flag is dropped', () => {
    const ui = reload((s) => { s.ui.clipViewToPages = 'yes'; s.ui.hidePages = 1; }).ui;
    expect([ui.clipViewToPages, ui.hidePages]).toEqual([undefined, undefined]);
  });
});

describe('pages are sanitized on load (A4)', () => {
  it('repairs pages instead of dropping them and says so in one toast (R4 fix 6)', () => {
    const sid = useStore.getState().activeSessionId;
    const doc = { ...createDoc('Poster', 400, 300), id: 'doc-pages-load' };
    const loaded = reload((s) => {
      const bad = { ...doc, page1: { x: null, y: 10 }, activePageId: 'gone', pages: [
        { id: 'ok', name: 'P2', x: 420, y: 0, width: 400, height: 300, background: null },
        { id: 'nan', name: 'P3', x: null, y: 0, width: 400, height: 300, background: null },
        { id: 'zero', name: 'P4', x: 0, y: 0, width: 0, height: 2e7, background: null },
        { id: 'ok', name: 'dup', x: 0, y: 0, width: 10, height: 10, background: null },
        { id: 'page-1', name: 'Copy of 1', x: 900, y: 0, width: 10, height: 10, background: null },
        null,
      ] };
      s.sessions[sid].docs = [null, bad, 'garbage'];
      s.sessions[sid].trashedDocs = [null];
    });
    const [nul, d, junk] = loaded.sessions[sid].docs as unknown as [null, typeof doc, string];
    // Garbage entries are skipped without throwing and left for the store's guards.
    expect([nul, junk]).toEqual([null, 'garbage']);
    expect(loaded.sessions[sid].trashedDocs).toEqual([null]);
    // Every real page is still there, by name; ids are unique and none is page 1's.
    expect(d.pages?.map((p) => p.name)).toEqual(['P2', 'P3', 'P4', 'dup', 'Copy of 1']);
    const ids = d.pages!.map((p) => p.id);
    expect(new Set(ids).size).toBe(5);
    expect(ids).not.toContain('page-1');
    expect(ids.slice(0, 3)).toEqual(['ok', 'nan', 'zero']);
    const p3 = d.pages![1], p4 = d.pages![2];
    expect(Number.isFinite(p3.x)).toBe(true);
    expect([p4.width, p4.height]).toEqual([1, 1_000_000]);
    expect(d.page1).toEqual({ y: 10 });
    expect(d.activePageId).toBeUndefined();
    showRepairs();
    expect(useStore.getState().ui.toasts.map((t) => t.text)).toContain('Repaired 4 pages in "Poster"');
  });

  it('a sound document is kept as the same object', () => {
    const doc = createDoc('ok', 100, 100);
    expect(sanitizePages(doc)).toBe(doc);
    const paged = { ...doc, pages: [{ id: 'p2', name: 'P2', x: 120, y: 0, width: 100, height: 100, background: null }], activePageId: 'p2' };
    expect(sanitizePages(paged)).toBe(paged);
  });
});
