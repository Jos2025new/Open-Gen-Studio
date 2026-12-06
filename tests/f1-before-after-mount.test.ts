// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, useLayoutEffect, useSyncExternalStore } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { blobDb } from '../src/lib/idb';
import * as A from '../src/engine/design/actions';
import {
  clearDevelopMemoryCaches,
  ensureDevelopBeforeCanvas,
  getDevelopBeforeCanvas,
  getDevelopVersion,
  initRasterDevelop,
  subscribeDevelop,
} from '../src/engine/color/developEngine';
import { CropOverlay } from '../src/components/designer/CropOverlay';
import { DevelopLayerFields } from '../src/components/designer/DevelopPanel';
import { TransformModule } from '../src/components/designer/PanelExtraModules';
import { newSession, setUi, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Cold-reload Before/After React mount & CropOverlay keepCamera', () => {
  const fakeBlobStore = new Map<string, Blob>();
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    fakeBlobStore.clear();
    clearDevelopMemoryCaches();
    vi.spyOn(blobDb, 'set').mockImplementation(async (k: string, v: Blob) => { fakeBlobStore.set(k, v); });
    vi.spyOn(blobDb, 'get').mockImplementation(async (k: string) => fakeBlobStore.get(k));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({
      createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: () => undefined,
      getImageData: (_x: number, _y: number, w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
      drawImage: () => undefined,
    }) as unknown as CanvasRenderingContext2D);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    setUi({ workspace: 'designer', designerBeforeAfter: false, designerCropActive: false });
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  });

  it('hydrates Before/After once via useSyncExternalStore after cold cache clear without Maximum update depth loop', async () => {
    const sessionId = newSession();
    const doc = A.newBlankDoc(sessionId, { label: 'ColdBefore', width: 16, height: 16 });
    const layerId = A.addEmptyLayer(sessionId, doc.id, 'raster')!;
    const origRgba = new Float32Array(16 * 16 * 4);
    for (let i = 0; i < origRgba.length; i += 4) {
      origRgba[i] = 0.25; origRgba[i + 1] = 0.35; origRgba[i + 2] = 0.45; origRgba[i + 3] = 1;
    }
    await initRasterDevelop(sessionId, doc.id, layerId, {
      settings: { exposureEv: 1.0 },
      overrideRgba: origRgba,
      recordHistory: false,
    });
    const layer = A.getDoc(sessionId, doc.id)!.layers.find((l) => l.id === layerId);
    if (!layer || layer.type !== 'raster') throw new Error('expected raster layer');
    const rasterLayer = layer;

    clearDevelopMemoryCaches();
    expect(getDevelopBeforeCanvas(rasterLayer)).toBeNull();

    let renders = 0;
    let hydrations = 0;
    let hydrationPromise: Promise<HTMLCanvasElement | null> | null = null;
    const drawnSources: CanvasImageSource[] = [];
    const startVer = getDevelopVersion();

    function ColdBeforeHarness() {
      renders += 1;
      const devVer = useSyncExternalStore(subscribeDevelop, getDevelopVersion, getDevelopVersion);
      useLayoutEffect(() => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d')!;
        const orig = getDevelopBeforeCanvas(rasterLayer);
        if (orig) {
          ctx.drawImage(orig, rasterLayer.x, rasterLayer.y, rasterLayer.width, rasterLayer.height);
          drawnSources.push(orig);
        } else {
          hydrations += 1;
          hydrationPromise = ensureDevelopBeforeCanvas(rasterLayer);
        }
      }, [devVer]);
      return createElement('div', { 'data-dev-ver': devVer });
    }

    act(() => {
      root.render(createElement(ColdBeforeHarness));
    });
    expect(hydrationPromise).not.toBeNull();
    expect(drawnSources).toHaveLength(0);
    await act(async () => {
      await hydrationPromise;
    });

    const hydrated = getDevelopBeforeCanvas(rasterLayer);
    expect(hydrations).toBe(1);
    expect(renders).toBeLessThanOrEqual(3);
    expect(getDevelopVersion()).toBe(startVer + 1);
    expect(hydrated).not.toBeNull();
    // Automatic repaint after async hydration draws the exact untouched before-canvas without any other state change.
    expect(drawnSources).toEqual([hydrated]);
  });

  it('exposes Live crop (C) inside Transform & Page and Before / After (\\) inside Photo Develop panel', async () => {
    const sessionId = newSession();
    const doc = A.newBlankDoc(sessionId, { label: 'LiveCropPanel', width: 200, height: 150 });
    const layerId = A.addEmptyLayer(sessionId, doc.id, 'raster')!;
    const origRgba = new Float32Array(200 * 150 * 4);
    for (let i = 0; i < origRgba.length; i += 4) { origRgba[i] = 0.4; origRgba[i + 1] = 0.5; origRgba[i + 2] = 0.6; origRgba[i + 3] = 1; }

    // 1. Live crop button in TransformModule toggles designerCropActive
    await act(async () => {
      root.render(createElement(TransformModule, { sessionId, doc: A.getDoc(sessionId, doc.id)! }));
    });
    const liveCropBtn = host.querySelector<HTMLButtonElement>('[data-testid="live-crop-btn"]')!;
    expect(liveCropBtn).toBeTruthy();
    expect(liveCropBtn.textContent).toContain('Live crop');
    expect(liveCropBtn.title).toContain('(C)');
    await act(async () => liveCropBtn.click());
    expect(useStore.getState().ui.designerCropActive).toBe(true);

    // 2. Before / After button appears in DevelopLayerFields once Develop is enabled and toggles designerBeforeAfter
    const rawLayer = A.getDoc(sessionId, doc.id)!.layers.find((l) => l.id === layerId)!;
    if (rawLayer.type !== 'raster') throw new Error('expected raster layer');
    await act(async () => {
      root.render(createElement(DevelopLayerFields, { sessionId, doc: A.getDoc(sessionId, doc.id)!, layer: rawLayer, allowInit: true }));
    });
    expect(host.querySelector('[data-testid="develop-before-after-btn"]')).toBeNull();

    await initRasterDevelop(sessionId, doc.id, layerId, { settings: { exposureEv: 0.5 }, overrideRgba: origRgba, recordHistory: false });
    const devLayer = A.getDoc(sessionId, doc.id)!.layers.find((l) => l.id === layerId)!;
    if (devLayer.type !== 'raster') throw new Error('expected developed raster layer');
    await act(async () => {
      root.render(createElement(DevelopLayerFields, { sessionId, doc: A.getDoc(sessionId, doc.id)!, layer: devLayer, allowInit: true }));
    });
    const baBtn = host.querySelector<HTMLButtonElement>('[data-testid="develop-before-after-btn"]')!;
    expect(baBtn).toBeTruthy();
    expect(baBtn.textContent).toContain('Before / After');
    await act(async () => baBtn.click());
    expect(useStore.getState().ui.designerBeforeAfter).toBe(true);
    await act(async () => baBtn.click());
    expect(useStore.getState().ui.designerBeforeAfter).toBe(false);
  });

  it('CropOverlay dispatches ogs:designer-fit with keepCamera: true on mount to preserve camera rotation', async () => {
    const sessionId = newSession();
    const doc = A.newBlankDoc(sessionId, { label: 'CropCam', width: 200, height: 150 });
    const details: Array<{ keepCamera?: boolean }> = [];
    const onFit = (e: Event) => details.push((e as CustomEvent<{ keepCamera?: boolean }>).detail ?? {});
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    window.addEventListener('ogs:designer-fit', onFit);
    try {
      await act(async () => {
        root.render(createElement(CropOverlay, { sessionId, doc, view: { x: 0, y: 0, zoom: 1, rotate: 90, flipX: false, flipY: false } }));
      });
      expect(details.length).toBeGreaterThanOrEqual(1);
      expect(details[0]?.keepCamera).toBe(true);
    } finally {
      rafSpy.mockRestore();
      window.removeEventListener('ogs:designer-fit', onFit);
    }
  });
});
