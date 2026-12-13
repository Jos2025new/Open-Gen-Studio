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
  it('drops pages with NaN or bad sizes, keeps page 1, fixes the active page', () => {
    const sid = useStore.getState().activeSessionId;
    const doc = { ...createDoc('d', 400, 300), id: 'doc-pages-load' };
    const loaded = reload((s) => {
      const bad = { ...doc, page1: { x: null, y: 10 }, activePageId: 'gone', pages: [
        { id: 'ok', name: 'P2', x: 420, y: 0, width: 400, height: 300, background: null },
        { id: 'nan', name: 'P3', x: null, y: 0, width: 400, height: 300, background: null },
        { id: 'zero', name: 'P4', x: 0, y: 0, width: 0, height: 300, background: null },
        { id: 'ok', name: 'dup', x: 0, y: 0, width: 10, height: 10, background: null },
      ] };
      s.sessions[sid].docs = [bad];
    });
    const d = loaded.sessions[sid].docs[0];
    expect(d.pages?.map((p) => p.id)).toEqual(['ok']);
    expect(d.page1).toEqual({ y: 10 });
    expect(d.activePageId).toBeUndefined();
    const none = reload((s) => { s.sessions[sid].docs = [{ ...doc, pages: [{ id: 'x', name: 'x', x: 0, y: 0, width: -1, height: 5, background: null }] }]; });
    expect(none.sessions[sid].docs[0].pages).toBeUndefined();
  });

  it('a sound document is kept as the same object', () => {
    const doc = createDoc('ok', 100, 100);
    expect(sanitizePages(doc)).toBe(doc);
    const paged = { ...doc, pages: [{ id: 'p2', name: 'P2', x: 120, y: 0, width: 100, height: 100, background: null }], activePageId: 'p2' };
    expect(sanitizePages(paged)).toBe(paged);
  });
});
