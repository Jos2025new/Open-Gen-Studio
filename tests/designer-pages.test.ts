import { beforeEach, describe, expect, it } from 'vitest';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { addDoc, getDoc, undoDoc, redoDoc } from '../src/engine/design/docActions';
import {
  activePageOf, DEFAULT_PAGE_GAP, PAGE_1_ID, pageAtPoint, pageForBox, pagesBounds, pagesOf,
} from '../src/engine/design/pages';
import {
  addPage, addPageAction, deletePage, deletePageAction, duplicatePage, duplicatePageAction,
  fitPageToBox, fitPageToContent, movePage, movePageAction, renamePage, renamePageAction,
  reorderPage, resizePage, resizePageAction, selectPageAction, setPageBackground, setPageBackgroundAction,
} from '../src/engine/design/pageOps';
import { useStore } from '../src/store/store';

function seedSessionDoc() {
  const s = useStore.getState();
  const sid = s.activeSessionId || 'sess-pages';
  if (!s.sessions[sid]) {
    useStore.setState((st) => ({
      activeSessionId: sid,
      sessions: {
        ...st.sessions,
        [sid]: { id: sid, title: 'Pages', createdAt: Date.now(), updatedAt: Date.now(), messages: [], docs: [] } as never,
      },
    }));
  }
  const doc = createDoc('Test Pages', 800, 600, '#ffffff');
  doc.layers = [
    newVectorLayer('Rect on P1', [{ kind: 'rect', x: 50, y: 50, w: 120, h: 80, fill: '#3b82f6', stroke: null, strokeWidth: 0, opacity: 1 }]),
    newVectorLayer('Off-page', [{ kind: 'rect', x: -300, y: 40, w: 100, h: 100, fill: '#ef4444', stroke: null, strokeWidth: 0, opacity: 1 }]),
  ];
  addDoc(sid, doc);
  return { sid, docId: doc.id };
}

describe('Designer Pages (Inkscape infinite canvas model)', () => {
  beforeEach(() => {
    useStore.setState({ sessions: {}, activeSessionId: '' });
  });

  it('keeps legacy docs without pages completely unchanged', () => {
    const legacy = createDoc('Legacy', 1080, 1080, '#f0f0f0');
    expect(legacy.pages).toBeUndefined();
    const pages = pagesOf(legacy);
    expect(pages).toEqual([{ id: PAGE_1_ID, name: 'Page 1', x: 0, y: 0, width: 1080, height: 1080, background: '#f0f0f0' }]);
    expect(activePageOf(legacy).id).toBe(PAGE_1_ID);
  });

  it('round-trips pages through JSON serialization cleanly', () => {
    const doc = createDoc('RT', 1000, 800, '#ffffff');
    const { doc: d2, page: p2 } = addPage(doc, { name: 'Cover', background: '#111111' });
    const roundTripped = JSON.parse(JSON.stringify(d2));
    const pages = pagesOf(roundTripped);
    expect(pages).toHaveLength(2);
    expect(pages[1]).toMatchObject({ id: p2.id, name: 'Cover', x: 1000 + DEFAULT_PAGE_GAP, y: 0, width: 1000, height: 800, background: '#111111' });
  });

  it('supports add, duplicate (with/without objects), delete (keeps >=1, preserves objects), rename, reorder, move, resize, fit, background', () => {
    let doc = createDoc('Ops', 800, 600, '#ffffff');
    doc.layers = [
      newVectorLayer('Box', [{ kind: 'rect', x: 100, y: 100, w: 200, h: 150, fill: '#000', stroke: null, strokeWidth: 0, opacity: 1 }]),
    ];

    // Add page (20 px to the right of page 1)
    const added = addPage(doc);
    doc = added.doc;
    expect(pagesOf(doc)).toHaveLength(2);
    expect(added.page.x).toBe(820);
    expect(added.page.y).toBe(0);

    // Duplicate page 1 with objects
    const dup = duplicatePage(doc, PAGE_1_ID, true);
    doc = dup.doc;
    expect(pagesOf(doc)).toHaveLength(3);
    expect(doc.layers).toHaveLength(2);
    const copiedLayer = doc.layers[1];
    expect(copiedLayer.type === 'vector' && copiedLayer.shapes[0].x).toBe(100 + dup.page.x);

    // Move page 1 with objects
    doc = movePage(doc, PAGE_1_ID, 40, 20, true);
    expect(pagesOf(doc)[0]).toMatchObject({ x: 40, y: 20 });
    expect(doc.layers[0].type === 'vector' && doc.layers[0].shapes[0].x).toBe(140);

    // Rename & background
    doc = renamePage(doc, added.page.id, 'Slide 2');
    doc = setPageBackground(doc, added.page.id, null);
    expect(pagesOf(doc)[1]).toMatchObject({ name: 'Slide 2', background: null });

    // Resize & fit
    doc = resizePage(doc, added.page.id, 1200, 900);
    expect(pagesOf(doc)[1]).toMatchObject({ width: 1200, height: 900 });
    doc = fitPageToBox(doc, added.page.id, { x: 10, y: 20, w: 300, h: 200 }, 10);
    expect(pagesOf(doc)[1]).toMatchObject({ x: 0, y: 10, width: 320, height: 220 });

    // Reorder
    doc = reorderPage(doc, added.page.id, 0);
    expect(pagesOf(doc)[0].name).toBe('Slide 2');
    expect(pagesOf(doc)[0].id).toBe(PAGE_1_ID);

    // Delete keeps >= 1 and keeps all layers on canvas
    const layerCount = doc.layers.length;
    doc = deletePage(doc, pagesOf(doc)[2].id);
    doc = deletePage(doc, pagesOf(doc)[1].id);
    expect(pagesOf(doc)).toHaveLength(1);
    doc = deletePage(doc, PAGE_1_ID); // guard: cannot delete last page
    expect(pagesOf(doc)).toHaveLength(1);
    expect(doc.layers).toHaveLength(layerCount);

    // Fit to content
    doc = fitPageToContent(doc, PAGE_1_ID);
    expect(pagesOf(doc)[0].width).toBeGreaterThan(0);

    // Geometry queries
    expect(pagesBounds(doc).w).toBe(pagesOf(doc)[0].width);
    expect(pageAtPoint(doc, pagesOf(doc)[0].x + 5, pagesOf(doc)[0].y + 5)?.id).toBe(PAGE_1_ID);
    expect(pageForBox(doc, { x: pagesOf(doc)[0].x + 1, y: pagesOf(doc)[0].y + 1, w: 10, h: 10 }).id).toBe(PAGE_1_ID);
  });

  it('records each page op as a single undo step in the store', () => {
    const { sid, docId } = seedSessionDoc();
    const p2 = addPageAction(sid, docId, { name: 'P2' });
    expect(p2).not.toBeNull();
    expect(pagesOf(getDoc(sid, docId)!)).toHaveLength(2);

    undoDoc(sid, docId);
    expect(pagesOf(getDoc(sid, docId)!)).toHaveLength(1);
    redoDoc(sid, docId);
    expect(pagesOf(getDoc(sid, docId)!)).toHaveLength(2);

    renamePageAction(sid, docId, p2!.id, 'Renamed');
    expect(pagesOf(getDoc(sid, docId)!)[1].name).toBe('Renamed');
    undoDoc(sid, docId);
    expect(pagesOf(getDoc(sid, docId)!)[1].name).toBe('P2');

    movePageAction(sid, docId, p2!.id, 900, 100);
    expect(pagesOf(getDoc(sid, docId)!)[1]).toMatchObject({ x: 900, y: 100 });
    undoDoc(sid, docId);
    expect(pagesOf(getDoc(sid, docId)!)[1]).toMatchObject({ x: 820, y: 0 });

    resizePageAction(sid, docId, p2!.id, 500, 500);
    expect(pagesOf(getDoc(sid, docId)!)[1]).toMatchObject({ width: 500, height: 500 });
    undoDoc(sid, docId);
    expect(pagesOf(getDoc(sid, docId)!)[1]).toMatchObject({ width: 800, height: 600 });

    setPageBackgroundAction(sid, docId, p2!.id, '#000000');
    expect(pagesOf(getDoc(sid, docId)!)[1].background).toBe('#000000');
    undoDoc(sid, docId);
    expect(pagesOf(getDoc(sid, docId)!)[1].background).toBe('#ffffff');

    duplicatePageAction(sid, docId, PAGE_1_ID, true);
    expect(pagesOf(getDoc(sid, docId)!)).toHaveLength(3);
    undoDoc(sid, docId);
    expect(pagesOf(getDoc(sid, docId)!)).toHaveLength(2);

    selectPageAction(sid, docId, PAGE_1_ID);
    expect(activePageOf(getDoc(sid, docId)!).id).toBe(PAGE_1_ID);

    deletePageAction(sid, docId, p2!.id);
    expect(pagesOf(getDoc(sid, docId)!)).toHaveLength(1);
    undoDoc(sid, docId);
    expect(pagesOf(getDoc(sid, docId)!)).toHaveLength(2);
  });
});
