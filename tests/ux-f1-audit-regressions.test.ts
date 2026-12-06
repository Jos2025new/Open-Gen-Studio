// @vitest-environment jsdom
import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { blobDb } from '../src/lib/idb';
import * as A from '../src/engine/design/actions';
import { clearDevelopMemoryCaches, initRasterDevelop } from '../src/engine/color/developEngine';
import * as renderMod from '../src/engine/design/render';
import { CropOverlay } from '../src/components/designer/CropOverlay';
import { designerKey } from '../src/components/designer/designerKeys';
import { LayersPanel } from '../src/components/designer/LayersPanel';
import { PropertiesModule } from '../src/components/designer/PropertiesModule';
import { Stage } from '../src/components/designer/Stage';
import { newSession, setUi, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.stubGlobal('ResizeObserver', class {
  observe() {}
  disconnect() {}
});
vi.stubGlobal('DOMMatrix', class {
  translate() { return this; }
});
afterAll(() => vi.unstubAllGlobals());

describe('UX-F1 audit regressions (GPT + Terra + Neon)', () => {
  const fakeBlobStore = new Map<string, Blob>();
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    fakeBlobStore.clear();
    clearDevelopMemoryCaches();
    localStorage.clear();
    vi.spyOn(blobDb, 'set').mockImplementation(async (k: string, v: Blob) => { fakeBlobStore.set(k, v); });
    vi.spyOn(blobDb, 'get').mockImplementation(async (k: string) => fakeBlobStore.get(k));
    const ctxBase: Record<string, unknown> = {
      createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
      getImageData: (_x: number, _y: number, w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
      createPattern: () => ({ setTransform: () => undefined }),
      measureText: () => ({ width: 10 }),
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    };
    const ctxProxy = new Proxy(ctxBase, {
      get: (target, prop) => (prop in target ? target[prop as string] : () => undefined),
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctxProxy as unknown as CanvasRenderingContext2D);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    setUi({ workspace: 'designer', tool: 'move', designerCropActive: false, designerBeforeAfter: false });
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    delete document.documentElement.dataset.panelSide;
    vi.restoreAllMocks();
  });

  it('ignores repeat on C and \\, exits Before/After on non-developed layers, and blocks canvas shortcuts while cropping', async () => {
    const sid = newSession();
    const doc = A.newBlankDoc(sid, { label: 'KeysReg', width: 200, height: 150 });
    const rasterId = A.addEmptyLayer(sid, doc.id, 'raster')!;
    const vectorId = A.addEmptyLayer(sid, doc.id, 'vector')!;
    const rgba = new Float32Array(200 * 150 * 4);
    rgba.fill(0.5);
    await initRasterDevelop(sid, doc.id, rasterId, { settings: { exposureEv: 1 }, overrideRgba: rgba, recordHistory: false });
    A.setActiveLayer(sid, doc.id, rasterId);

    const freshDoc = () => A.getDoc(sid, doc.id)!;

    // Repeated 'c' toggles only once
    designerKey(new KeyboardEvent('keydown', { key: 'c', repeat: false, cancelable: true }), sid, freshDoc());
    expect(useStore.getState().ui.designerCropActive).toBe(true);
    designerKey(new KeyboardEvent('keydown', { key: 'c', repeat: true, cancelable: true }), sid, freshDoc());
    expect(useStore.getState().ui.designerCropActive).toBe(true);

    // While cropping, Delete and tool switches (b) do NOT act behind CropOverlay
    const layerCountBefore = freshDoc().layers.length;
    designerKey(new KeyboardEvent('keydown', { key: 'Delete', cancelable: true }), sid, freshDoc());
    designerKey(new KeyboardEvent('keydown', { key: 'b', cancelable: true }), sid, freshDoc());
    expect(freshDoc().layers.length).toBe(layerCountBefore);
    expect(useStore.getState().ui.tool).toBe('move');

    // '\\' activates Before/After and clears Crop; repeated '\\' does not flicker back
    designerKey(new KeyboardEvent('keydown', { key: '\\', repeat: false, cancelable: true }), sid, freshDoc());
    expect(useStore.getState().ui.designerBeforeAfter).toBe(true);
    expect(useStore.getState().ui.designerCropActive).toBe(false);
    designerKey(new KeyboardEvent('keydown', { key: '\\', repeat: true, cancelable: true }), sid, freshDoc());
    expect(useStore.getState().ui.designerBeforeAfter).toBe(true);

    // Switching to a vector layer without Develop STILL lets '\\' turn off Before/After
    A.setActiveLayer(sid, doc.id, vectorId);
    designerKey(new KeyboardEvent('keydown', { key: '\\', repeat: false, cancelable: true }), sid, freshDoc());
    expect(useStore.getState().ui.designerBeforeAfter).toBe(false);
  });

  it('ignores Enter and Escape in CropOverlay when focus is inside an input field', async () => {
    const sid = newSession();
    const doc = A.newBlankDoc(sid, { label: 'CropInput', width: 200, height: 150 });
    setUi({ designerCropActive: true });

    const input = document.createElement('input');
    document.body.append(input);
    try {
      await act(async () => {
        root.render(createElement(CropOverlay, { sessionId: sid, doc, view: { x: 0, y: 0, zoom: 1, rotate: 0, flipX: false, flipY: false } }));
      });
      input.focus();
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      expect(useStore.getState().ui.designerCropActive).toBe(true);

      // Escape outside editable inputs still closes CropOverlay
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      expect(useStore.getState().ui.designerCropActive).toBe(false);
    } finally {
      input.remove();
    }
  });

  it('keeps ContextualActionStrip out of embedded Stage and ignores designerBeforeAfter when board is set', async () => {
    const sid = newSession();
    const doc = A.newBlankDoc(sid, { label: 'EmbeddedReg', width: 200, height: 150 });
    const rasterId = A.addEmptyLayer(sid, doc.id, 'raster')!;
    A.setActiveLayer(sid, doc.id, rasterId);
    setUi({ tool: 'move', designerBeforeAfter: true, designerCropActive: false });

    const scope = createRef<HTMLDivElement>();
    const drawDocSpy = vi.spyOn(renderMod, 'drawDoc');

    await act(async () => {
      root.render(
        createElement('div', { ref: scope },
          createElement(Stage, {
            sessionId: sid,
            doc: A.getDoc(sid, doc.id)!,
            selectedCurve: null,
            setSelectedCurve: () => undefined,
            board: { scope, bottom: 0 },
          }),
        ),
      );
    });

    expect(host.querySelector('.contextual-action-strip')).toBeNull();
    expect(host.querySelector('.stage-before-badge')).toBeNull();
    expect(drawDocSpy).toHaveBeenCalled();
  });

  it('keeps Before / After button interactive on locked developed layers while disabling mutable develop controls', async () => {
    const sid = newSession();
    const doc = A.newBlankDoc(sid, { label: 'LockedBefore', width: 64, height: 64 });
    const layerId = A.addEmptyLayer(sid, doc.id, 'raster')!;
    const rgba = new Float32Array(64 * 64 * 4);
    rgba.fill(0.5);
    await initRasterDevelop(sid, doc.id, layerId, { settings: { exposureEv: 0.7 }, overrideRgba: rgba, recordHistory: false });
    A.patchLayer(sid, doc.id, layerId, { locked: true });

    await act(async () => {
      root.render(createElement(PropertiesModule, { sessionId: sid, doc: A.getDoc(sid, doc.id)! }));
    });

    const baBtn = host.querySelector<HTMLButtonElement>('[data-testid="develop-before-after-btn"]')!;
    expect(baBtn).toBeTruthy();
    expect(baBtn.disabled).toBe(false);
    const autoBtn = Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes('Auto-Develop'))!;
    expect(autoBtn.disabled).toBe(true);

    await act(async () => baBtn.click());
    expect(useStore.getState().ui.designerBeforeAfter).toBe(true);
  });

  it('opens MobileBottomSheet to props when ogs:panel-focus-module fires at <= 768px and syncs data-panel-side', async () => {
    const sid = newSession();
    const doc = A.newBlankDoc(sid, { label: 'MobileFocus', width: 120, height: 120 });
    const origWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    try {
      await act(async () => {
        root.render(createElement(LayersPanel, { sessionId: sid, doc, selectedCurve: null }));
      });
      expect(document.documentElement.dataset.panelSide).toBe('right');
      await act(async () => {
        window.dispatchEvent(new CustomEvent('ogs:panel-focus-module', { detail: 'props' }));
      });
      const sheetRoot = host.querySelector('.mbs-root');
      const sheet = host.querySelector('.mbs-sheet');
      expect(sheetRoot?.getAttribute('data-open')).toBe('true');
      expect(sheet?.getAttribute('data-module')).toBe('props');
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: origWidth });
    }
  });
});
