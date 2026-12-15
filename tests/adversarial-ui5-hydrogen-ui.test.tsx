// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { DocumentMenu } from '../src/components/designer/DocumentMenu';
import { DocPageActions } from '../src/components/designer/DocPageActions';
import { PagesStrip } from '../src/components/designer/PagesStrip';
import { QuickControls } from '../src/components/designer/QuickSettings';
import { drawPagePapers } from '../src/components/designer/stagePages';
import * as stageSprites from '../src/components/designer/stageSprites';
import { drawingChoiceFirst } from '../src/components/designer/StagePaintCommit';
import { eraser as eraserTool } from '../src/components/designer/tools/paint';
import { text as textTool } from '../src/components/designer/tools/text';
import { createDoc, newRasterLayer, newVectorLayer } from '../src/engine/design/doc';
import { addDoc, getDoc, mutateDoc, trashedDocs } from '../src/engine/design/docActions';
import { addPageAction } from '../src/engine/design/pageOps';
import * as libraryVersions from '../src/engine/libraryVersions';
import { DEFAULT_TEXT_STYLE } from '../src/engine/storeBindings';
import { setUi, useStore } from '../src/store/store';
import type { TextLayer, VectorShape } from '../src/engine/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

let host: HTMLDivElement | null = null;
let root: Root | null = null;

function mount(node: React.ReactNode) {
  if (!host) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  act(() => { root!.render(node); });
  return host;
}

function seedSession() {
  const sid = 'sess-hydrogen-ui';
  useStore.setState({
    activeSessionId: sid,
    sessions: {
      [sid]: {
        id: sid, title: 'Hydrogen UI', titleLocked: false, createdAt: Date.now(), updatedAt: Date.now(),
        pinned: false, feed: [], graph: { nodes: [], edges: [] }, docs: [], activeDocId: null, agents: {},
      } as never,
    },
    library: [],
    ui: { ...useStore.getState().ui, toasts: [], text: { ...DEFAULT_TEXT_STYLE }, textColorCustom: false, tool: 'select', editingPages: false },
  });
  return sid;
}

function makeRect(id: string, x: number, y: number, w: number, h: number, fill: string): VectorShape {
  return { id, type: 'rect', x, y, w, h, radius: 0, fill, stroke: null, strokeWidth: 0 };
}

function findBtn(label: RegExp): HTMLButtonElement {
  const all = Array.from(document.body.querySelectorAll('button'));
  const found = all.find((b) => label.test(b.getAttribute('aria-label') ?? '') || label.test(b.textContent ?? ''));
  if (!found) throw new Error(`Button not found matching ${label}`);
  return found;
}

describe('Hydrogen Adversarial QA — UI5 React UI, Tools, Canvas & Sidebar CSS', () => {
  let sid: string;
  beforeEach(() => { sid = seedSession(); });
  afterEach(() => {
    vi.restoreAllMocks();
    if (root) { act(() => root!.unmount()); root = null; }
    if (host) { host.remove(); host = null; }
  });

  describe('DocPageActions template confirmation', () => {
    function seedTemplate() {
      const tplDoc = createDoc('Tpl', 500, 500, '#ffffff');
      const tplLayer = newVectorLayer('TplLayer');
      tplLayer.shapes = [makeRect('t1', 10, 10, 60, 60, '#2266ff')];
      tplDoc.layers = [tplLayer];
      tplDoc.activeLayerId = tplLayer.id;
      vi.spyOn(libraryVersions, 'readKitVersion').mockResolvedValue({ doc: tplDoc, kind: 'moodboard' } as never);
      vi.spyOn(libraryVersions, 'copyDocPixels').mockResolvedValue({ map: new Map(), written: [] } as never);
      useStore.setState({
        library: [{
          id: 'tpl-1', name: 'Hero Card', kind: 'moodboard', space: 'designer', template: true,
          versionId: 'v-1', createdAt: Date.now(), updatedAt: Date.now(),
        } as never],
      });
    }

    it('uses singular "1 object" vs plural "2 objects", Cancel leaves doc untouched, and empty page applies immediately without confirm', async () => {
      seedTemplate();

      // 1 object -> singular "1 object" + Cancel leaves doc untouched
      const doc1 = createDoc('OneObj', 400, 400, '#ffffff');
      addDoc(sid, doc1);
      const l1 = newVectorLayer('L1');
      l1.shapes = [makeRect('o1', 20, 20, 50, 50, '#ff0000')];
      mutateDoc(sid, doc1.id, (d) => ({ ...d, layers: [l1], activeLayerId: l1.id }));

      mount(createElement(DocPageActions, { sessionId: sid, doc: getDoc(sid, doc1.id)!, view: { x: 0, y: 0, zoom: 1 }, size: { w: 800, h: 600 } }));
      act(() => { findBtn(/Page actions/i).click(); });
      act(() => { findBtn(/Size, preset & template/i).click(); });
      await act(async () => { findBtn(/Hero Card/i).click(); await Promise.resolve(); });
      expect(document.body.textContent).toMatch(/Replace 1 object on Page 1 with “Hero Card”/i);

      act(() => { findBtn(/^Cancel$/i).click(); });
      expect(getDoc(sid, doc1.id)!.layers[0].type).toBe('vector');
      expect((getDoc(sid, doc1.id)!.layers[0] as { shapes: VectorShape[] }).shapes[0].fill).toBe('#ff0000');

      // 2 objects -> plural "2 objects"
      const doc2 = createDoc('TwoObj', 400, 400, '#ffffff');
      addDoc(sid, doc2);
      const l2 = newVectorLayer('L2');
      l2.shapes = [makeRect('a', 10, 10, 40, 40, '#111'), makeRect('b', 80, 80, 40, 40, '#222')];
      mutateDoc(sid, doc2.id, (d) => ({ ...d, layers: [l2], activeLayerId: l2.id }));

      mount(createElement(DocPageActions, { sessionId: sid, doc: getDoc(sid, doc2.id)!, view: { x: 0, y: 0, zoom: 1 }, size: { w: 800, h: 600 } }));
      await act(async () => { findBtn(/Hero Card/i).click(); await Promise.resolve(); });
      expect(document.body.textContent).toMatch(/Replace 2 objects on Page 1 with “Hero Card”/i);

      // Empty page -> applies immediately with NO confirmation dialog
      const emptyDoc = createDoc('EmptyDoc', 400, 400, '#ffffff');
      addDoc(sid, emptyDoc);
      mount(createElement(DocPageActions, { sessionId: sid, doc: getDoc(sid, emptyDoc.id)!, view: { x: 0, y: 0, zoom: 1 }, size: { w: 800, h: 600 } }));
      act(() => { findBtn(/^Cancel$/i).click(); }); // back to size panel
      await act(async () => {
        findBtn(/Hero Card/i).click();
        await new Promise((r) => setTimeout(r, 20));
      });
      expect(document.body.textContent).not.toMatch(/Replace \d+ object/i);
      const applied = getDoc(sid, emptyDoc.id)!;
      expect(applied.width).toBe(500);
      expect(applied.layers.some((l) => l.type === 'vector' && l.shapes.some((s) => s.fill === '#2266ff'))).toBe(true);
    });

    it('multi-page template asks confirmation even on empty page with "Page 1 only" and "Add as new pages"', async () => {
      const tplDoc = createDoc('Brochure', 500, 500, '#ffffff');
      tplDoc.pages = [{ id: 'tpl-p2', name: 'Page 2', x: 520, y: 0, width: 500, height: 500, background: '#ffffff' }];
      useStore.setState({
        library: [{ id: 'tpl-multi', name: 'Brochure 2P', kind: 'moodboard', template: true, versionId: 'v-multi', description: '', createdAt: Date.now(), updatedAt: Date.now() } as never],
      });
      vi.spyOn(libraryVersions, 'readKitVersion').mockResolvedValue({ doc: tplDoc } as never);
      vi.spyOn(libraryVersions, 'copyDocPixels').mockResolvedValue({ map: new Map() } as never);

      const doc = createDoc('Blank', 400, 400, '#ffffff');
      addDoc(sid, doc);
      mount(createElement(DocPageActions, { sessionId: sid, doc: getDoc(sid, doc.id)!, view: { x: 0, y: 0, zoom: 1 }, size: { w: 800, h: 600 } }));

      act(() => { findBtn(/Page actions/i).click(); });
      act(() => { findBtn(/Size, preset & template/i).click(); });
      await act(async () => { findBtn(/Brochure 2P/i).click(); await Promise.resolve(); });

      expect(document.body.textContent).toMatch(/has 2 pages/i);
      expect(findBtn(/Page 1 only/i)).toBeTruthy();
      expect(findBtn(/Add as new pages/i)).toBeTruthy();

      // Choosing "Page 1 only" keeps 1 page (never silently adds page 2)
      await act(async () => { findBtn(/Page 1 only/i).click(); await new Promise((r) => setTimeout(r, 20)); });
      expect(getDoc(sid, doc.id)!.pages ?? []).toHaveLength(0);
      expect(getDoc(sid, doc.id)!.width).toBe(500);
    });
  });

  describe('DocumentMenu adversarial cases', () => {
    it('handles quotes & special chars in doc name on Delete confirm, Cancel vs Move to Trash, and hides doc-dependent entries when doc is undefined', () => {
      // Undefined doc: restored entries must NOT render
      mount(createElement(DocumentMenu, { sessionId: sid, doc: undefined, busy: false, setBusy: () => undefined }));
      act(() => { findBtn(/Document menu/i).click(); });
      const labelsWhenNoDoc = Array.from(document.body.querySelectorAll('[role="menuitem"]')).map((el) => el.textContent ?? '');
      expect(labelsWhenNoDoc.some((t) => /New document…/i.test(t))).toBe(true);
      expect(labelsWhenNoDoc.some((t) => /New document like this/i.test(t))).toBe(false);
      expect(labelsWhenNoDoc.some((t) => /^Properties$/i.test(t.trim()))).toBe(false);
      expect(labelsWhenNoDoc.some((t) => /Copy document/i.test(t))).toBe(false);
      expect(labelsWhenNoDoc.some((t) => /Delete document/i.test(t))).toBe(false);

      // Defined doc with quotes and special chars
      const specialName = `Poster "2026" <Alpha> & 'Beta'`;
      const doc = createDoc(specialName, 600, 600, '#ffffff');
      addDoc(sid, doc);
      mount(createElement(DocumentMenu, { sessionId: sid, doc, busy: false, setBusy: () => undefined }));

      const labelsWhenDoc = Array.from(document.body.querySelectorAll('[role="menuitem"]')).map((el) => el.textContent ?? '');
      expect(labelsWhenDoc.some((t) => /New document like this/i.test(t))).toBe(true);
      expect(labelsWhenDoc.some((t) => /Properties/i.test(t))).toBe(true);
      expect(labelsWhenDoc.some((t) => /Copy document/i.test(t))).toBe(true);

      act(() => { findBtn(/Delete document/i).click(); });
      expect(document.body.textContent).toContain(`Move “${specialName}” to Trash?`);
      expect(getDoc(sid, doc.id)).toBeDefined();

      // Cancel keeps doc intact
      act(() => { findBtn(/^Cancel$/i).click(); });
      expect(getDoc(sid, doc.id)).toBeDefined();
      expect(trashedDocs(sid)).toHaveLength(0);

      // Confirm moves to Trash
      act(() => { findBtn(/Delete document/i).click(); });
      act(() => { findBtn(/Move to Trash/i).click(); });
      expect(getDoc(sid, doc.id)).toBeUndefined();
      expect(trashedDocs(sid)).toHaveLength(1);
    });
  });

  describe('New text color & textColorCustom', () => {
    it('flips untouched default on white page, keeps light on dark/transparent page, preserves explicit custom white/black, and fontSize change does NOT set textColorCustom', () => {
      const whiteDoc = createDoc('White', 500, 500, '#ffffff');
      const darkDoc = createDoc('Dark', 500, 500, '#111111');
      const transpDoc = createDoc('Transp', 500, 500, null);
      addDoc(sid, whiteDoc);
      addDoc(sid, darkDoc);
      addDoc(sid, transpDoc);

      // 1. Default (#ffffff, textColorCustom: false) on white -> flips dark
      textTool.down({
        state: { sessionId: sid, doc: whiteDoc, setEditingText: () => undefined, textStyle: { ...DEFAULT_TEXT_STYLE, color: '#ffffff' } } as never,
        current: getDoc(sid, whiteDoc.id)!,
        p: { x: 50, y: 50 },
      } as never);
      expect((getDoc(sid, whiteDoc.id)!.layers[0] as TextLayer).color).toBe('#141418');

      // 2. Default on dark page -> stays light
      textTool.down({
        state: { sessionId: sid, doc: darkDoc, setEditingText: () => undefined, textStyle: { ...DEFAULT_TEXT_STYLE, color: '#ffffff' } } as never,
        current: getDoc(sid, darkDoc.id)!,
        p: { x: 50, y: 50 },
      } as never);
      expect((getDoc(sid, darkDoc.id)!.layers[0] as TextLayer).color).toBe('#ffffff');

      // 3. Default on transparent page -> stays light
      textTool.down({
        state: { sessionId: sid, doc: transpDoc, setEditingText: () => undefined, textStyle: { ...DEFAULT_TEXT_STYLE, color: '#ffffff' } } as never,
        current: getDoc(sid, transpDoc.id)!,
        p: { x: 50, y: 50 },
      } as never);
      expect((getDoc(sid, transpDoc.id)!.layers[0] as TextLayer).color).toBe('#ffffff');

      // 4. Changing fontSize alone via QuickControls does NOT set textColorCustom
      mount(createElement(QuickControls, { tool: 'text', sessionId: sid, doc: whiteDoc }));
      const sizeInput = document.body.querySelector('input[type="range"], input[type="number"]') as HTMLInputElement | null;
      expect(sizeInput).toBeTruthy();
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        setter.call(sizeInput!, '72');
        sizeInput!.dispatchEvent(new Event('input', { bubbles: true }));
        sizeInput!.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(useStore.getState().ui.textColorCustom).toBe(false);

      // 5. Explicit custom white stays white on white page
      setUi({ text: { ...DEFAULT_TEXT_STYLE, color: '#ffffff' }, textColorCustom: true });
      const whiteDoc2 = createDoc('White2', 500, 500, '#ffffff');
      addDoc(sid, whiteDoc2);
      textTool.down({
        state: { sessionId: sid, doc: whiteDoc2, setEditingText: () => undefined, textStyle: { ...DEFAULT_TEXT_STYLE, color: '#ffffff' } } as never,
        current: getDoc(sid, whiteDoc2.id)!,
        p: { x: 80, y: 80 },
      } as never);
      expect((getDoc(sid, whiteDoc2.id)!.layers[0] as TextLayer).color).toBe('#ffffff');

      // 6. Explicit custom black stays black on dark page
      setUi({ text: { ...DEFAULT_TEXT_STYLE, color: '#000000' }, textColorCustom: true });
      const darkDoc2 = createDoc('Dark2', 500, 500, '#111111');
      addDoc(sid, darkDoc2);
      textTool.down({
        state: { sessionId: sid, doc: darkDoc2, setEditingText: () => undefined, textStyle: { ...DEFAULT_TEXT_STYLE, color: '#000000' } } as never,
        current: getDoc(sid, darkDoc2.id)!,
        p: { x: 80, y: 80 },
      } as never);
      expect((getDoc(sid, darkDoc2.id)!.layers[0] as TextLayer).color).toBe('#000000');
    });
  });

  describe('Eraser & drawingChoiceFirst across pages', () => {
    it('eraser on Page 2 with only a locked/hidden raster layer refuses with toast and leaves Page 1 active layer untouched', () => {
      const doc = createDoc('EraseUI', 400, 400, '#ffffff');
      addDoc(sid, doc);
      const p2 = addPageAction(sid, doc.id, { x: 440, y: 0, width: 400, height: 400 })!;

      const r1 = newRasterLayer('P1 Paint', { x: 0, y: 0, width: 400, height: 400 }, { width: 400, height: 400 });
      const r2Locked = newRasterLayer('P2 Locked', { x: p2.x, y: p2.y, width: 400, height: 400 }, { width: 400, height: 400 });
      r2Locked.locked = true;
      mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [r1, r2Locked], activeLayerId: r1.id }));

      const drag = { current: null };
      eraserTool.down({
        state: { sessionId: sid, doc: getDoc(sid, doc.id)!, blocked: null, drag, brush: useStore.getState().ui.brush } as never,
        current: getDoc(sid, doc.id)!,
        act: r1,
        p: { x: p2.x + 100, y: 100 },
        e: { clientX: 540, clientY: 100, shiftKey: false, timeStamp: 10 } as never,
      } as never);

      expect(drag.current).toBeNull();
      expect(getDoc(sid, doc.id)!.activeLayerId).toBe(r1.id);
      const toasts = useStore.getState().ui.toasts;
      expect(toasts.some((t) => /No raster layer to erase on Page 2/i.test(t.text))).toBe(true);
    });

    it('BUG: drawingChoiceFirst must check the target layer at the clicked page, not Page 1 active layer when painting/erasing on Page 2', () => {
      const doc = createDoc('DrawModeP2', 400, 400, '#ffffff');
      doc.paintMode = 'drawing';
      addDoc(sid, doc);
      const p2 = addPageAction(sid, doc.id, { x: 440, y: 0, width: 400, height: 400 })!;

      const p1Editable = newRasterLayer('P1 Editable', { x: 0, y: 0, width: 400, height: 400 }, { width: 400, height: 400 });
      p1Editable.paintStrokes = [{
        id: 'st-1', x: 0, y: 0, color: '#000', opacity: 1, erase: false,
        segments: [[10, 10, 20, 20, 5]],
      }];
      const p2Clean = newRasterLayer('P2 Clean', { x: p2.x, y: p2.y, width: 400, height: 400 }, { width: 400, height: 400 });
      mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [p1Editable, p2Clean], activeLayerId: p1Editable.id }));

      // Clicking on Page 2 (where p2Clean has NO editable strokes) must NOT be refused by drawingChoiceFirst!
      const refused = drawingChoiceFirst(sid, doc.id, getDoc(sid, doc.id)!, false, { x: p2.x + 100, y: 100 });
      expect(refused).toBe(false);
    });
  });

  describe('PagesStrip wheel handling', () => {
    it('passes ctrlKey/metaKey zoom through even when overflowing, passes non-overflowing through, and handles deltaX vs deltaY when overflowing', () => {
      const doc = createDoc('WheelAdv', 400, 400, '#ffffff');
      addDoc(sid, doc);
      addPageAction(sid, doc.id, { x: 420, y: 0, width: 400, height: 400 });

      const container = mount(createElement(PagesStrip, { sessionId: sid, doc: getDoc(sid, doc.id)! }));
      const strip = container.querySelector('.pages-strip') as HTMLDivElement;
      const parentWheel = vi.fn();
      container.addEventListener('wheel', parentWheel);

      // Overflowing strip
      Object.defineProperty(strip, 'scrollWidth', { configurable: true, value: 900 });
      Object.defineProperty(strip, 'clientWidth', { configurable: true, value: 300 });
      strip.scrollLeft = 0;

      // ctrlKey zoom passes through even when overflowing
      const evCtrl = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100, ctrlKey: true });
      strip.dispatchEvent(evCtrl);
      expect(parentWheel).toHaveBeenCalledTimes(1);
      expect(evCtrl.defaultPrevented).toBe(false);
      expect(strip.scrollLeft).toBe(0);

      // metaKey zoom passes through even when overflowing
      const evMeta = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100, metaKey: true });
      strip.dispatchEvent(evMeta);
      expect(parentWheel).toHaveBeenCalledTimes(2);
      expect(evMeta.defaultPrevented).toBe(false);
      expect(strip.scrollLeft).toBe(0);

      // Horizontal deltaX wins when |deltaX| > |deltaY|
      const evX = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 85, deltaY: 12 });
      strip.dispatchEvent(evX);
      expect(parentWheel).toHaveBeenCalledTimes(2);
      expect(evX.defaultPrevented).toBe(true);
      expect(strip.scrollLeft).toBe(85);

      // Vertical deltaY wins when |deltaY| >= |deltaX|
      const evY = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 5, deltaY: 40 });
      strip.dispatchEvent(evY);
      expect(parentWheel).toHaveBeenCalledTimes(2);
      expect(evY.defaultPrevented).toBe(true);
      expect(strip.scrollLeft).toBe(125);

      // Non-overflowing passes through
      Object.defineProperty(strip, 'scrollWidth', { configurable: true, value: 300 });
      const evNoOverflow = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 50 });
      strip.dispatchEvent(evNoOverflow);
      expect(parentWheel).toHaveBeenCalledTimes(3);
      expect(evNoOverflow.defaultPrevented).toBe(false);
    });
  });

  describe('drawPagePapers extreme zoom-out & transparent page', () => {
    it('keeps tight screen-space shadow at zoom=0.05, dpr=2 and never fills #ffffff on a transparent page', () => {
      const doc = createDoc('TransparentDoc', 1000, 1000, null);
      const fills: string[] = [];
      const blurs: number[] = [];
      const offsetsY: number[] = [];
      let currentFill = '';
      let currentBlur = 0;
      let currentOffsetY = 0;

      const fakePattern = { setTransform: vi.fn() };
      vi.spyOn(stageSprites, 'checkerTile').mockReturnValue(document.createElement('canvas'));
      if (typeof globalThis.DOMMatrix === 'undefined') {
        globalThis.DOMMatrix = class { translate() { return this; } } as unknown as typeof DOMMatrix;
      }

      const ctx = {
        save: vi.fn(),
        restore: vi.fn(),
        beginPath: vi.fn(),
        rect: vi.fn(),
        clip: vi.fn(),
        setTransform: vi.fn(),
        createPattern: vi.fn(() => fakePattern),
        get fillStyle() { return currentFill; },
        set fillStyle(v: string) { currentFill = v; },
        get shadowBlur() { return currentBlur; },
        set shadowBlur(v: number) { currentBlur = v; },
        get shadowOffsetY() { return currentOffsetY; },
        set shadowOffsetY(v: number) { currentOffsetY = v; },
        shadowColor: '',
        shadowOffsetX: 0,
        fillRect: vi.fn(() => {
          fills.push(String(currentFill));
          blurs.push(currentBlur);
          offsetsY.push(currentOffsetY);
        }),
      } as unknown as CanvasRenderingContext2D;

      drawPagePapers(ctx, doc, { x: 0, y: 0, zoom: 0.05 }, { dpr: 2, off: 0 });

      expect(blurs[0]).toBe(20); // 10 * dpr (never 10 * dpr / 0.05 = 400!)
      expect(offsetsY[0]).toBe(6); // 3 * dpr
      expect(fills).not.toContain('#ffffff');
      expect(fills).not.toContain('#fff');
      expect(fills[0]).toBe('#26262b');
    });
  });

  describe('Sidebar CSS rules (sidebar-nav.css + tablet-layout.css)', () => {
    it('ensures .sidebar.is-wide, :root .sidebar.is-peek.is-wide have explicit width and .sidebar.is-tablet-overlay::before has opaque background', () => {
      const navCss = readFileSync('src/styles/sidebar-nav.css', 'utf8');
      const tabletCss = readFileSync('src/styles/tablet-layout.css', 'utf8');

      expect(navCss).toMatch(/\.sidebar\.is-wide\s*\{[^}]*width:\s*13rem;/);
      expect(navCss).toMatch(/\.sidebar\.is-wide\s+\.side-collapse\s*\{[^}]*position:\s*static;/);
      expect(navCss).toMatch(/:root\s+\.sidebar\.is-peek\.is-wide\s*\{[^}]*width:\s*13\.375rem;/);
      expect(tabletCss).toMatch(/\.sidebar\.is-tablet-overlay\s*\{[^}]*z-index:\s*80;/);
      expect(tabletCss).toMatch(/\.sidebar\.is-tablet-overlay::before\s*\{[^}]*background:\s*var\(--surface\);/);
    });
  });
});
