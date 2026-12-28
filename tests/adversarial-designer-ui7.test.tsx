// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';

vi.mock('../src/lib/idb', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/idb')>();
  return {
    ...actual,
    stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
    cacheDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  };
});

import { createDoc, newRasterLayer, newTextLayer, newVectorLayer } from '../src/engine/design/doc';
import { addDoc, getDoc, undoDoc } from '../src/engine/design/docActions';
import { addPage, isPageVectorOnly, resizePage, resizePageAction } from '../src/engine/design/pageOps';
import { boxInsideBox, PAGE_1_ID, pageBox, pagesOf } from '../src/engine/design/pages';
import { DEFAULT_STROKE_STYLE, newStroke, strokeBox } from '../src/engine/design/strokes';
import { ThumbQuickRail } from '../src/components/designer/ThumbQuickRail';
import {
  ALL_MODULE_IDS,
  DEFAULT_PANEL_LAYOUT,
  reorderRailModule,
  type PanelLayout,
} from '../src/components/designer/panelModules';
import { EditModeToggle } from '../src/components/designer/ToolSettingsFields';
import { DesignerCorner } from '../src/components/designer/DesignerSideFrame';
import { openCorner, useCorner } from '../src/components/node/NodeSide';
import { ViewportDisplayBar } from '../src/components/designer/ViewportDisplayBar';
import { getViewportDisplay, resetViewportDisplay } from '../src/lib/viewportDisplay';
import { useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const initialState = useStore.getState();

function seedDocInStore(doc: ReturnType<typeof createDoc>) {
  const sid = useStore.getState().activeSessionId || 'sess-adv';
  if (!useStore.getState().sessions[sid]) {
    useStore.setState((st) => ({
      activeSessionId: sid,
      sessions: {
        ...st.sessions,
        [sid]: {
          id: sid,
          title: 'Adversarial',
          createdAt: Date.now(),
          updatedAt: Date.now(),
          messages: [],
          feed: [],
          docs: [],
        } as never,
      },
    }));
  }
  addDoc(sid, doc);
  return sid;
}

function mountEl(el: React.ReactElement) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(el);
  });
  return {
    host,
    root,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      host.remove();
    },
  };
}

function setViewportWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => {
      let matches = false;
      const maxOnly = query.match(/\(max-width:\s*(\d+)px\)/);
      const range = query.match(/\(min-width:\s*(\d+)px\)\s*and\s*\(max-width:\s*(\d+)px\)/);
      if (range) {
        matches = width >= Number(range[1]) && width <= Number(range[2]);
      } else if (maxOnly) {
        matches = width <= Number(maxOnly[1]);
      }
      return {
        matches,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      };
    }),
  );
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  localStorage.clear();
  sessionStorage.clear();
  resetViewportDisplay();
  useCorner.setState({ open: false, view: 'create' });
  useStore.setState(initialState, true);
});

afterEach(() => {
  document.body.innerHTML = '';
  resetViewportDisplay();
  useCorner.setState({ open: false, view: 'create' });
  useStore.setState(initialState, true);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Adversarial QA suite for task/designer-ui7', () => {
  describe('1. isPageVectorOnly & resizePage(..., scaleContent = true)', () => {
    it('scales vector shapes, pressure strokes, and text proportionally within the new page and undoes in 1 step', () => {
      const doc = createDoc('VectorOnly', 800, 600, '#ffffff');
      const vec = newVectorLayer('Vec', [
        { type: 'rect', x: 100, y: 100, w: 200, h: 100, fill: '#2563eb', stroke: null, strokeWidth: 0, radius: 0 },
      ]);
      vec.strokes = [
        newStroke(
          [
            [400, 120, 0.5],
            [520, 120, 0.6],
            [520, 220, 0.7],
            [400, 220, 0.5],
          ],
          DEFAULT_STROKE_STYLE,
          false,
        ),
      ];
      const txt = newTextLayer('Heading', 'Hello', { x: 120, y: 360, width: 240 }, { fontSize: 40 });
      doc.layers = [vec, txt];

      expect(isPageVectorOnly(doc, PAGE_1_ID)).toBe(true);

      const sid = seedDocInStore(doc);
      // Resize 800x600 -> 400x600: scale = min(400/800, 600/600) = 0.5, dy = (600 - 300)/2 = 150
      resizePageAction(sid, doc.id, PAGE_1_ID, 400, 600, undefined, undefined, true);

      const resized = getDoc(sid, doc.id)!;
      const newPage = pagesOf(resized)[0];
      expect(newPage).toMatchObject({ width: 400, height: 600 });
      const newPageRect = pageBox(newPage);

      const rVec = resized.layers[0];
      expect(rVec.type).toBe('vector');
      if (rVec.type === 'vector') {
        const s = rVec.shapes[0];
        expect(s.x).toBeCloseTo(50);
        expect(s.y).toBeCloseTo(200);
        expect(s.w).toBeCloseTo(100);
        expect(s.h).toBeCloseTo(50);
        expect(boxInsideBox({ x: s.x, y: s.y, w: s.w, h: s.h }, newPageRect)).toBe(true);

        const st = rVec.strokes![0];
        expect(st.size).toBeCloseTo(DEFAULT_STROKE_STYLE.size * 0.5);
        const sb = strokeBox(st)!;
        expect(boxInsideBox(sb, newPageRect)).toBe(true);
      }

      const rTxt = resized.layers[1];
      expect(rTxt.type).toBe('text');
      if (rTxt.type === 'text') {
        expect(rTxt.x).toBeCloseTo(60);
        expect(rTxt.y).toBeCloseTo(330);
        expect(rTxt.width).toBeCloseTo(120);
        expect(rTxt.fontSize).toBeCloseTo(20);
      }

      // Single undo step reverts page size AND all scaled layers (shape, stroke, text)
      undoDoc(sid, doc.id);
      const undone = getDoc(sid, doc.id)!;
      expect(pagesOf(undone)[0]).toMatchObject({ width: 800, height: 600 });
      const uVec = undone.layers[0];
      expect(uVec.type === 'vector' && uVec.shapes[0]).toMatchObject({ x: 100, y: 100, w: 200, h: 100 });
      expect(uVec.type === 'vector' && uVec.strokes![0].size).toBeCloseTo(DEFAULT_STROKE_STYLE.size);
      const uTxt = undone.layers[1];
      expect(uTxt.type === 'text' && uTxt).toMatchObject({ x: 120, y: 360, width: 240, fontSize: 40 });
    });

    it('returns false for raster pages and masked vectors, keeps layers unscaled when scaleContent=false, and scales proportionally when scaleContent=true', () => {
      // Case A: vector + raster on same page
      const docRaster = createDoc('WithRaster', 800, 600);
      const vec = newVectorLayer('Rect', [{ type: 'rect', x: 100, y: 100, w: 200, h: 100, fill: '#000', stroke: null, strokeWidth: 0, radius: 0 }]);
      const ras = newRasterLayer('Img', { x: 50, y: 50, width: 300, height: 200 }, { width: 300, height: 200 });
      docRaster.layers = [vec, ras];

      expect(isPageVectorOnly(docRaster, PAGE_1_ID)).toBe(false);
      // With scaleContent=false, nothing scales
      const unscaled = resizePage(docRaster, PAGE_1_ID, 400, 300, undefined, undefined, false);
      expect(unscaled.layers[0].type === 'vector' && unscaled.layers[0].shapes[0]).toMatchObject({ x: 100, y: 100, w: 200, h: 100 });
      expect(unscaled.layers[1].type === 'raster' && unscaled.layers[1]).toMatchObject({ x: 50, y: 50, width: 300, height: 200 });
      // With scaleContent=true, both vector and raster scale 0.5x cleanly
      const scaled = resizePage(docRaster, PAGE_1_ID, 400, 300, undefined, undefined, true);
      expect(scaled.layers[0].type === 'vector' && scaled.layers[0].shapes[0]).toMatchObject({ x: 50, y: 50, w: 100, h: 50 });
      expect(scaled.layers[1].type === 'raster' && scaled.layers[1]).toMatchObject({ x: 25, y: 25, width: 150, height: 100 });

      // Case B: vector layer with pixelMask
      const docMasked = createDoc('WithMask', 800, 600);
      const maskedVec = newVectorLayer('Masked', [{ type: 'rect', x: 80, y: 80, w: 150, h: 120, fill: '#f00', stroke: null, strokeWidth: 0, radius: 0 }]);
      maskedVec.pixelMask = newRasterLayer('Mask', { x: 80, y: 80, width: 150, height: 120 }, { width: 150, height: 120 });
      docMasked.layers = [maskedVec];

      expect(isPageVectorOnly(docMasked, PAGE_1_ID)).toBe(false);
      const afterMasked = resizePage(docMasked, PAGE_1_ID, 400, 300, undefined, undefined, true);
      expect(afterMasked.layers[0].type === 'vector' && afterMasked.layers[0].shapes[0]).toMatchObject({ x: 40, y: 40, w: 75, h: 60 });
    });

    it('returns false for an empty page', () => {
      const emptyDoc = createDoc('Empty', 800, 600);
      expect(isPageVectorOnly(emptyDoc, PAGE_1_ID)).toBe(false);
    });

    it('multipage: resizing Page 2 with scaleContent=true does not touch separate layers on Page 1', () => {
      let doc = createDoc('MultiSeparate', 800, 600);
      const added = addPage(doc, { name: 'Page 2' });
      doc = added.doc;
      const p2 = added.page;

      const l1 = newVectorLayer('OnP1', [{ type: 'rect', x: 100, y: 100, w: 160, h: 120, fill: '#111', stroke: null, strokeWidth: 0, radius: 0 }]);
      const l2 = newVectorLayer('OnP2', [{ type: 'rect', x: p2.x + 100, y: 100, w: 200, h: 100, fill: '#222', stroke: null, strokeWidth: 0, radius: 0 }]);
      doc.layers = [l1, l2];

      const out = resizePage(doc, p2.id, 400, 300, undefined, undefined, true);
      expect(out.layers[0].type === 'vector' && out.layers[0].shapes[0]).toMatchObject({ x: 100, y: 100, w: 160, h: 120 });
      expect(out.layers[1].type === 'vector' && out.layers[1].shapes[0]).toMatchObject({ x: p2.x + 50, y: 50, w: 100, h: 50 });
    });

    it('multipage adversarial: resizing Page 2 with scaleContent=true does not mutate Page 1 shapes inside a shared vector layer', () => {
      let doc = createDoc('MultiSharedLayer', 800, 600);
      const added = addPage(doc, { name: 'Page 2' });
      doc = added.doc;
      const p2 = added.page;

      // Single vector layer containing shapes on Page 1 AND shapes on Page 2
      const shared = newVectorLayer('SharedVec', [
        { type: 'rect', x: 100, y: 100, w: 160, h: 120, fill: '#111', stroke: null, strokeWidth: 0, radius: 0 },
        { type: 'rect', x: p2.x + 100, y: 100, w: 200, h: 100, fill: '#222', stroke: null, strokeWidth: 0, radius: 0 },
      ]);
      doc.layers = [shared];

      const out = resizePage(doc, p2.id, 400, 300, undefined, undefined, true);
      const outLayer = out.layers[0];
      expect(outLayer.type).toBe('vector');
      if (outLayer.type === 'vector') {
        // Shape on Page 1 MUST stay untouched!
        expect(outLayer.shapes[0]).toMatchObject({ x: 100, y: 100, w: 160, h: 120 });
        // Shape on Page 2 MUST scale proportionally!
        expect(outLayer.shapes[1]).toMatchObject({ x: p2.x + 50, y: 50, w: 100, h: 50 });
      }
    });
  });

  describe('2. ThumbQuickRail', () => {
    it('returns null in tablet tier for move and text tools without forceVisible', () => {
      setViewportWidth(900); // tablet tier (768..1099)
      for (const tool of ['move', 'text'] as const) {
        act(() => {
          useStore.setState((s) => ({ ui: { ...s.ui, tool } }));
        });
        const { host, unmount } = mountEl(createElement(ThumbQuickRail, { canUndo: true, onUndo: () => {} }));
        expect(host.querySelector('.thumb-quick-rail')).toBeNull();
        unmount();
      }
    });

    it('renders for brush in tablet tier, exposes [data-tqr-action="close"], and disappears when closed', () => {
      setViewportWidth(900);
      act(() => {
        useStore.setState((s) => ({ ui: { ...s.ui, tool: 'brush' } }));
      });
      const { host, unmount } = mountEl(createElement(ThumbQuickRail, { canUndo: true, onUndo: () => {} }));
      expect(host.querySelector('.thumb-quick-rail')).not.toBeNull();
      const closeBtn = host.querySelector<HTMLButtonElement>('[data-tqr-action="close"]');
      expect(closeBtn).not.toBeNull();

      act(() => {
        closeBtn!.click();
      });
      expect(host.querySelector('.thumb-quick-rail')).toBeNull();
      expect(sessionStorage.getItem('ogs:thumb-rail-dismissed')).toBe('1');
      unmount();
    });
  });

  describe('3. reorderRailModule', () => {
    it('resynchronizes dockedOrder to match railOrder even if previously desynchronized', () => {
      const desynced: PanelLayout = {
        ...DEFAULT_PANEL_LAYOUT,
        railOrder: [...ALL_MODULE_IDS],
        dockedOrder: [...ALL_MODULE_IDS].reverse(),
      };
      expect(desynced.dockedOrder).not.toEqual(desynced.railOrder);

      const movedBefore = reorderRailModule(desynced, 'layers', 'navigator', 'before');
      expect(movedBefore.railOrder[0]).toBe('layers');
      expect(movedBefore.railOrder[1]).toBe('navigator');
      expect(movedBefore.dockedOrder).toEqual(movedBefore.railOrder);
      expect(movedBefore.dockedOrder).not.toBe(movedBefore.railOrder);

      const movedAfter = reorderRailModule(movedBefore, 'navigator', 'frames', 'after');
      expect(movedAfter.dockedOrder).toEqual(movedAfter.railOrder);
    });
  });

  describe('4. EditModeToggle / EditModeOptions', () => {
    it('switches editingPages and selectMode accurately when selecting Page, Layer, and Object', () => {
      act(() => {
        useStore.setState((s) => ({ ui: { ...s.ui, selectMode: 'objects', editingPages: false } }));
      });
      const { host, unmount } = mountEl(createElement(EditModeToggle));

      const choose = (label: 'Page' | 'Layer' | 'Object') => {
        const trigger = host.querySelector<HTMLButtonElement>('button.opt-pick')!;
        act(() => {
          trigger.click();
        });
        const opts = [...document.body.querySelectorAll<HTMLButtonElement>('.popover [role="option"]')];
        const target = opts.find((b) => b.textContent?.includes(label));
        expect(target).toBeDefined();
        act(() => {
          target!.click();
        });
      };

      choose('Page');
      expect(useStore.getState().ui.editingPages).toBe(true);

      choose('Layer');
      expect(useStore.getState().ui.editingPages).toBe(false);
      expect(useStore.getState().ui.selectMode).toBe('layers');

      choose('Object');
      expect(useStore.getState().ui.editingPages).toBe(false);
      expect(useStore.getState().ui.selectMode).toBe('objects');

      unmount();
    });
  });

  describe('5. SideContent / DesignerSideFrame (portaled & collapsible Create and Chat)', () => {
    it('collapses/expands .side-body and .is-folded, and preserves independent folded state between Create and Chat', () => {
      const doc = createDoc('SideTest', 800, 600);
      const sid = seedDocInStore(doc);

      act(() => {
        useCorner.setState({ open: true, view: 'create' });
      });
      const { host, unmount } = mountEl(createElement(DesignerCorner, { sessionId: sid }));

      // Portaled to document.body, not inside host
      expect(host.querySelector('.designer-corner')).toBeNull();
      const createPanel = () => document.body.querySelector<HTMLElement>('.designer-corner.is-create-movable');
      const chatPanel = () => document.body.querySelector<HTMLElement>('.designer-corner.is-chat-float');

      expect(createPanel()).not.toBeNull();
      expect(createPanel()!.classList.contains('is-folded')).toBe(false);
      expect(createPanel()!.querySelector('.side-body')).not.toBeNull();

      // Collapse Create
      act(() => {
        createPanel()!.querySelector<HTMLButtonElement>('button[aria-label="Collapse panel"]')!.click();
      });
      expect(createPanel()!.classList.contains('is-folded')).toBe(true);
      expect(createPanel()!.querySelector('.side-body')).toBeNull();
      expect(createPanel()!.querySelector('button[aria-label="Expand panel"]')).not.toBeNull();

      // Switch to Chat: Chat should still be expanded independently
      act(() => {
        openCorner('chat');
      });
      expect(chatPanel()).not.toBeNull();
      expect(chatPanel()!.classList.contains('is-folded')).toBe(false);
      expect(chatPanel()!.querySelector('.side-body')).not.toBeNull();

      // Switch back to Create: Create remembers it was collapsed
      act(() => {
        useCorner.setState({ open: true, view: 'create' });
      });
      expect(createPanel()!.classList.contains('is-folded')).toBe(true);
      expect(createPanel()!.querySelector('.side-body')).toBeNull();

      // Expand Create: restores .side-body and removes .is-folded
      act(() => {
        createPanel()!.querySelector<HTMLButtonElement>('button[aria-label="Expand panel"]')!.click();
      });
      expect(createPanel()!.classList.contains('is-folded')).toBe(false);
      expect(createPanel()!.querySelector('.side-body')).not.toBeNull();

      unmount();
    });
  });

  describe('6. ViewportDisplayBar', () => {
    it('opens popover with all 6 display toggles, marks .is-overridden and shows Reset when Wireframe is enabled', () => {
      const { host, unmount } = mountEl(createElement(ViewportDisplayBar));
      const flatBtn = host.querySelector<HTMLButtonElement>('.viewport-display-flat .viewport-mobile-btn')!;
      expect(flatBtn).not.toBeNull();
      expect(flatBtn.classList.contains('is-overridden')).toBe(false);

      act(() => {
        flatBtn.click();
      });

      const dialog = document.body.querySelector<HTMLElement>('.popover[aria-label="Viewport display"]')!;
      expect(dialog).not.toBeNull();
      const text = dialog.textContent ?? '';
      for (const label of ['Wireframe', 'Effects (FX)', 'Overlays', 'Show rulers', 'Show guides', 'Snap']) {
        expect(text).toContain(label);
      }
      expect(dialog.querySelector('.viewport-pop-reset')).toBeNull();

      // Enable Wireframe
      const wireframeSwitch = dialog.querySelector<HTMLButtonElement>('button[role="switch"][aria-label="Wireframe"]')!;
      act(() => {
        wireframeSwitch.click();
      });
      expect(getViewportDisplay().wireframe).toBe(true);
      expect(flatBtn.classList.contains('is-overridden')).toBe(true);

      const resetBtn = dialog.querySelector<HTMLButtonElement>('.viewport-pop-reset')!;
      expect(resetBtn).not.toBeNull();
      expect(resetBtn.textContent).toBe('Reset');

      // Reset clears override
      act(() => {
        resetBtn.click();
      });
      expect(getViewportDisplay().wireframe).toBe(false);
      expect(flatBtn.classList.contains('is-overridden')).toBe(false);
      expect(dialog.querySelector('.viewport-pop-reset')).toBeNull();

      unmount();
    });
  });
});
