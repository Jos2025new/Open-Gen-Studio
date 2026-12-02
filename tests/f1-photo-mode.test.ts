import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { blobDb } from '../src/lib/idb';
import {
  autoDevelopLayer,
  computeAutoDevelop,
  getDevelopBeforeCanvas,
  initRasterDevelop,
  rgba8ToSceneLinear,
  updateDevelopSettings,
} from '../src/engine/color/developEngine';
import * as A from '../src/engine/design/actions';
import { cropCanvas } from '../src/engine/design/canvasSize';
import { historyDepth } from '../src/engine/design/history';
import { getBuffer, setBuffer } from '../src/engine/design/raster';
import { clampCropRect, fitCropAspect } from '../src/components/designer/CropOverlay';
import {
  openAssetInPhotoMode,
  PHOTO_TOOLS,
  switchDesignerPersona,
} from '../src/components/designer/DesignerPersonaBar';
import { designerKey } from '../src/components/designer/designerKeys';
import { pickUi } from '../src/store/persistUi';
import { setUi, useStore } from '../src/store/store';

function makeFakeCanvas(w = 1, h = 1): HTMLCanvasElement {
  let width = w;
  let height = h;
  let pixels = new Uint8ClampedArray(Math.max(1, width) * Math.max(1, height) * 4);
  const ensure = () => {
    const need = Math.max(1, width) * Math.max(1, height) * 4;
    if (pixels.length !== need) pixels = new Uint8ClampedArray(need);
    return pixels;
  };
  const canvas = {
    get width() { return width; },
    set width(v: number) { width = v; ensure(); },
    get height() { return height; },
    set height(v: number) { height = v; ensure(); },
    getContext: () => ({
      canvas,
      createImageData: (iw: number, ih: number) => ({
        data: new Uint8ClampedArray(iw * ih * 4),
        width: iw,
        height: ih,
      }),
      getImageData: (_x: number, _y: number, iw: number, ih: number) => ({
        data: new Uint8ClampedArray(ensure().subarray(0, iw * ih * 4)),
        width: iw,
        height: ih,
      }),
      putImageData: (img: { data: Uint8ClampedArray }) => {
        const dst = ensure();
        dst.set(img.data.subarray(0, dst.length));
      },
      drawImage: (src: { _pixels?: () => Uint8ClampedArray }) => {
        const dst = ensure();
        const s = src?._pixels?.();
        if (s) dst.set(s.subarray(0, Math.min(dst.length, s.length)));
      },
      clearRect: () => { ensure().fill(0); },
      fillRect: () => undefined,
      save: () => undefined,
      restore: () => undefined,
      setTransform: () => undefined,
    }),
    _pixels: () => ensure(),
  };
  return canvas as unknown as HTMLCanvasElement;
}

function makeSession() {
  const id = `sess_f1_photo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  useStore.setState((s) => ({
    activeSessionId: id,
    sessions: {
      ...s.sessions,
      [id]: {
        id,
        title: 'Photo Mode Test',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        messages: [],
        docs: [],
        activeDocId: null,
        assets: [],
        generations: [],
      } as never,
    },
  }));
  return id;
}

function makeRasterDoc(sessionId: string, w = 160, h = 100) {
  const doc = A.newBlankDoc(sessionId, { label: 'Photo', width: w, height: h });
  const layerId = A.addEmptyLayer(sessionId, doc.id, 'raster')!;
  const canvas = makeFakeCanvas(w, h);
  const ctx = canvas.getContext('2d')!;
  // Fill with a slightly dark, warm-tinted image so Auto-Develop has clear work to do.
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = 72;
    img.data[i + 1] = 58;
    img.data[i + 2] = 44;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  setBuffer(layerId, canvas);
  return { doc: A.getDoc(sessionId, doc.id)!, layerId };
}

describe('Fase 1 Slice 2: Designer Photo Mode, Universal Develop, Crop & Bridge', () => {
  const origWindow = globalThis.window;
  const origDocument = globalThis.document;
  const origCustomEvent = globalThis.CustomEvent;
  const origElement = globalThis.Element;

  beforeAll(() => {
    if (typeof globalThis.Element === 'undefined') {
      (globalThis as unknown as { Element: unknown }).Element = class FakeElement {};
    }
    const winTarget = new EventTarget();
    (globalThis as unknown as { window: unknown }).window = {
      addEventListener: winTarget.addEventListener.bind(winTarget),
      removeEventListener: winTarget.removeEventListener.bind(winTarget),
      dispatchEvent: winTarget.dispatchEvent.bind(winTarget),
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    };
    (globalThis as unknown as { document: unknown }).document = {
      createElement: (tag: string) => (tag === 'canvas' ? makeFakeCanvas() : {}),
      querySelector: () => null,
      activeElement: null,
    };
    if (typeof globalThis.CustomEvent === 'undefined') {
      (globalThis as unknown as { CustomEvent: unknown }).CustomEvent = class CustomEventPolyfill extends Event {
        detail: unknown;
        constructor(type: string, init?: { detail?: unknown }) {
          super(type);
          this.detail = init?.detail;
        }
      };
    }
    vi.spyOn(blobDb, 'set').mockResolvedValue(undefined);
    vi.spyOn(blobDb, 'get').mockResolvedValue(undefined);
  });

  afterAll(() => {
    (globalThis as unknown as { window: unknown }).window = origWindow;
    (globalThis as unknown as { document: unknown }).document = origDocument;
    (globalThis as unknown as { CustomEvent: unknown }).CustomEvent = origCustomEvent;
    (globalThis as unknown as { Element: unknown }).Element = origElement;
  });

  beforeEach(() => {
    setUi({
      workspace: 'designer',
      tool: 'rect',
      designerPersona: 'design',
      designerSimpleMode: false,
      designerBeforeAfter: false,
      designerCropActive: false,
    });
  });

  it('switches between Design and Photo personas, filters tools, and focuses properties', () => {
    const events: string[] = [];
    const onFocus = (e: Event) => events.push(String((e as CustomEvent).detail));
    window.addEventListener('ogs:panel-focus-module', onFocus);
    try {
      switchDesignerPersona('photo');
      let ui = useStore.getState().ui;
      expect(ui.designerPersona).toBe('photo');
      expect(PHOTO_TOOLS.has(ui.tool)).toBe(true);
      expect(ui.tool).toBe('move');
      expect(events).toEqual(['props']);

      // Leaving photo mode clears ephemeral comparison & crop overlays.
      setUi({ tool: 'brush', designerBeforeAfter: true, designerCropActive: true });
      switchDesignerPersona('design');
      ui = useStore.getState().ui;
      expect(ui.designerPersona).toBe('design');
      expect(ui.designerBeforeAfter).toBe(false);
      expect(ui.designerCropActive).toBe(false);
    } finally {
      window.removeEventListener('ogs:panel-focus-module', onFocus);
    }
  });

  it('persists designerPersona and designerSimpleMode while keeping Before/After and Crop ephemeral', () => {
    setUi({
      designerPersona: 'photo',
      designerSimpleMode: true,
      designerBeforeAfter: true,
      designerCropActive: true,
    });
    const picked = pickUi(useStore.getState().ui);
    expect(picked.designerPersona).toBe('photo');
    expect(picked.designerSimpleMode).toBe(true);
    expect('designerBeforeAfter' in picked).toBe(false);
    expect('designerCropActive' in picked).toBe(false);
  });

  it('toggles Before / After with \\ shortcut in Photo mode without mutating Undo history', () => {
    const sessionId = makeSession();
    const { doc } = makeRasterDoc(sessionId);
    const beforeUndo = historyDepth(doc.id).undo;

    const makeKey = () =>
      ({
        key: '\\',
        code: 'Backslash',
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false,
        target: null,
        preventDefault: vi.fn(),
        getModifierState: () => false,
      }) as unknown as KeyboardEvent;

    // In Design mode, backslash does nothing.
    switchDesignerPersona('design');
    designerKey(makeKey(), sessionId, doc);
    expect(useStore.getState().ui.designerBeforeAfter).toBe(false);

    // In Photo mode, backslash toggles Before/After with zero Undo history mutations.
    switchDesignerPersona('photo');
    designerKey(makeKey(), sessionId, doc);
    expect(useStore.getState().ui.designerBeforeAfter).toBe(true);
    expect(historyDepth(doc.id).undo).toBe(beforeUndo);

    designerKey(makeKey(), sessionId, doc);
    expect(useStore.getState().ui.designerBeforeAfter).toBe(false);
    expect(historyDepth(doc.id).undo).toBe(beforeUndo);
  });

  it('supports universal non-destructive Develop + local $0 Auto-Develop on normal RasterLayer reversible in 1 Undo step', async () => {
    const sessionId = makeSession();
    const { doc, layerId } = makeRasterDoc(sessionId, 32, 32);

    // Pure auto-develop heuristic raises exposure on a dark warm raster.
    const raw = getBuffer(layerId)!.getContext('2d')!.getImageData(0, 0, 32, 32);
    const linear = rgba8ToSceneLinear(raw.data);
    const auto = computeAutoDevelop(linear);
    expect(auto.exposureEv).toBeGreaterThan(0);

    // Auto-Develop initializes develop on a normal RasterLayer and records exactly 1 Undo step.
    const beforeUndo = historyDepth(doc.id).undo;
    const result = await autoDevelopLayer(sessionId, doc.id, layerId);
    expect(result).not.toBeNull();
    expect(historyDepth(doc.id).undo).toBe(beforeUndo + 1);

    const updatedDoc = A.getDoc(sessionId, doc.id)!;
    const layer = updatedDoc.layers.find((l) => l.id === layerId)!;
    expect(layer.type === 'raster' && layer.develop?.sourceFormat).toBe('raster');
    expect(layer.type === 'raster' && layer.develop?.exposureEv).toBe(result!.settings.exposureEv);

    // Original unmodified canvas is available for zero-mutation Before comparison.
    if (layer.type === 'raster') {
      const beforeCanvas = getDevelopBeforeCanvas(layer);
      expect(beforeCanvas).not.toBeNull();
      expect(beforeCanvas!.width).toBe(32);
    }

    // 1 Undo step completely reverts Auto-Develop.
    A.undoDoc(sessionId, doc.id);
    const reverted = A.getDoc(sessionId, doc.id)!.layers.find((l) => l.id === layerId)!;
    expect(reverted.type === 'raster' && reverted.develop).toBeUndefined();

    // Re-init explicitly and adjust settings without race conditions.
    const inited = initRasterDevelop(sessionId, doc.id, layerId);
    expect(inited?.settings.sourceFormat).toBe('raster');
    await updateDevelopSettings(sessionId, doc.id, layerId, { contrast: 25, viewTransform: 'agx-inset-v1' });
    const afterPatch = A.getDoc(sessionId, doc.id)!.layers.find((l) => l.id === layerId)!;
    expect(afterPatch.type === 'raster' && afterPatch.develop?.contrast).toBe(25);
    expect(afterPatch.type === 'raster' && afterPatch.develop?.viewTransform).toBe('agx-inset-v1');
  });

  it('crops canvas interactively with aspect presets and reverts in 1 Undo step', () => {
    const sessionId = makeSession();
    const { doc, layerId } = makeRasterDoc(sessionId, 400, 300);

    const square = fitCropAspect(400, 300, 1);
    expect(square).toEqual({ x: 50, y: 0, width: 300, height: 300 });
    const clamped = clampCropRect({ x: -20, y: 10, width: 500, height: 50 }, 400, 300);
    expect(clamped).toEqual({ x: 0, y: 10, width: 400, height: 50 });

    const beforeUndo = historyDepth(doc.id).undo;
    const err = cropCanvas(sessionId, doc.id, { x: 40, y: 20, width: 200, height: 160 });
    expect(err).toBeNull();
    expect(historyDepth(doc.id).undo).toBe(beforeUndo + 1);

    const cropped = A.getDoc(sessionId, doc.id)!;
    expect(cropped.width).toBe(200);
    expect(cropped.height).toBe(160);
    const movedLayer = cropped.layers.find((l) => l.id === layerId)!;
    expect(movedLayer.type === 'raster' && movedLayer.x).toBe(-40);
    expect(movedLayer.type === 'raster' && movedLayer.y).toBe(-20);

    // 1 Undo step restores original document size and layer coordinates.
    A.undoDoc(sessionId, doc.id);
    const restored = A.getDoc(sessionId, doc.id)!;
    expect(restored.width).toBe(400);
    expect(restored.height).toBe(300);
    const restoredLayer = restored.layers.find((l) => l.id === layerId)!;
    expect(restoredLayer.type === 'raster' && restoredLayer.x).toBe(0);
    expect(restoredLayer.type === 'raster' && restoredLayer.y).toBe(0);
  });

  it('opens an image asset directly in Designer Photo mode via openAssetInPhotoMode', async () => {
    const sessionId = makeSession();
    const spy = vi.spyOn(A, 'openAssetInDesigner').mockImplementation(async () => {
      setUi({ workspace: 'designer' });
    });
    try {
      await openAssetInPhotoMode(sessionId, 'asset_img_1');
      expect(spy).toHaveBeenCalledWith(sessionId, 'asset_img_1');
      expect(useStore.getState().ui.workspace).toBe('designer');
      expect(useStore.getState().ui.designerPersona).toBe('photo');
    } finally {
      spy.mockRestore();
    }
  });
});
