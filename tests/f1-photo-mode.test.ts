import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { blobDb } from '../src/lib/idb';
import {
  autoDevelopLayer,
  clearDevelopMemoryCaches,
  computeAutoDevelop,
  developSceneLinear,
  ensureDevelopBeforeCanvas,
  getDevelopBeforeCanvas,
  initRasterDevelop,
  resetDevelopLayer,
  restoreDevelopLayer,
  rgba8ToSceneLinear,
  updateDevelopSettings,
} from '../src/engine/color/developEngine';
import { DEVELOP_SOURCE_FORMATS, RAW_IMPORT_FORMATS } from '../src/engine/color/developTypes';
import { applyViewTransformRgba8 } from '../src/engine/color/viewTransform';
import * as A from '../src/engine/design/actions';
import { cropCanvas } from '../src/engine/design/canvasSize';
import { historyDepth } from '../src/engine/design/history';
import { deleteBuffers, getBuffer, pendingRaster, setBuffer } from '../src/engine/design/raster';
import { argsSchema, command, run } from '../src/engine/commands';
import { offered } from '../src/components/shell/commandPaletteModel';
import { applyCropDrag, clampCropRect, fitCropAspect } from '../src/components/designer/CropOverlay';
import { isDevelopDirty } from '../src/components/designer/DevelopPanel';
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
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = 72;
    img.data[i + 1] = 58;
    img.data[i + 2] = 44;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  setBuffer(layerId, canvas);
  return { doc: A.getDoc(sessionId, doc.id)!, layerId, originalRgba8: new Uint8ClampedArray(img.data) };
}

describe('Fase 1 Slice 2 + Hardening: Photo Mode, Persistent Develop, Crop & ADR 0030 Commands', () => {
  const origWindow = globalThis.window;
  const origDocument = globalThis.document;
  const origCustomEvent = globalThis.CustomEvent;
  const origElement = globalThis.Element;
  const fakeBlobStore = new Map<string, Blob>();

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
    vi.spyOn(blobDb, 'set').mockImplementation(async (k: string, v: Blob) => {
      fakeBlobStore.set(k, v);
    });
    vi.spyOn(blobDb, 'get').mockImplementation(async (k: string) => fakeBlobStore.get(k));
    vi.spyOn(blobDb, 'delMany').mockImplementation(async (keys: string[]) => {
      for (const k of keys) fakeBlobStore.delete(k);
    });
  });

  afterAll(async () => {
    const pending = pendingRaster();
    if (pending.length) await deleteBuffers(pending);
    (globalThis as unknown as { window: unknown }).window = origWindow;
    (globalThis as unknown as { document: unknown }).document = origDocument;
    (globalThis as unknown as { CustomEvent: unknown }).CustomEvent = origCustomEvent;
    (globalThis as unknown as { Element: unknown }).Element = origElement;
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    fakeBlobStore.clear();
    clearDevelopMemoryCaches();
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

    switchDesignerPersona('design');
    designerKey(makeKey(), sessionId, doc);
    expect(useStore.getState().ui.designerBeforeAfter).toBe(false);

    switchDesignerPersona('photo');
    designerKey(makeKey(), sessionId, doc);
    expect(useStore.getState().ui.designerBeforeAfter).toBe(true);
    expect(historyDepth(doc.id).undo).toBe(beforeUndo);

    designerKey(makeKey(), sessionId, doc);
    expect(useStore.getState().ui.designerBeforeAfter).toBe(false);
    expect(historyDepth(doc.id).undo).toBe(beforeUndo);
  });

  it('persists original raster pixels in blobDb, survives cold reload with zero double-baking, hydrates Before/After, and exports identically', async () => {
    const sessionId = makeSession();
    const { doc, layerId, originalRgba8 } = makeRasterDoc(sessionId, 16, 16);

    // 1. Enable develop + apply strong +1.2 EV exposure.
    const inited = await initRasterDevelop(sessionId, doc.id, layerId, {
      settings: { exposureEv: 1.2 },
      recordHistory: true,
    });
    expect(inited.settings.sourceFormat).toBe('raster');
    expect(inited.settings.sourceHash).toMatch(/^[0-9a-f]{64}$/);
    expect(fakeBlobStore.has(`raw:${inited.settings.sourceHash}`)).toBe(true);

    // 2. Simulate full tab reload: wipe all RAM develop caches (blobDb remains).
    clearDevelopMemoryCaches();
    const coldLayer = A.getDoc(sessionId, doc.id)!.layers.find((l) => l.id === layerId)!;
    expect(coldLayer.type).toBe('raster');
    if (coldLayer.type !== 'raster') return;

    // Before/After cold hydration restores exact untouched original pixels.
    expect(getDevelopBeforeCanvas(coldLayer)).toBeNull();
    const beforeCanvas = await ensureDevelopBeforeCanvas(coldLayer);
    expect(beforeCanvas).not.toBeNull();
    const beforePixels = beforeCanvas!.getContext('2d')!.getImageData(0, 0, 16, 16).data;
    expect(Array.from(beforePixels.slice(0, 16))).toEqual(Array.from(originalRgba8.slice(0, 16)));

    // 3. Re-adjust slider after cold reload -> must NOT double-bake on top of +1.2 EV buffer!
    clearDevelopMemoryCaches();
    await updateDevelopSettings(sessionId, doc.id, layerId, { exposureEv: 0.5, contrast: 20 });
    const afterReAdjust = getBuffer(layerId)!.getContext('2d')!.getImageData(0, 0, 16, 16).data;

    // Reference: direct development of untouched original pixels with final settings.
    const refLinear = developSceneLinear(rgba8ToSceneLinear(originalRgba8), {
      ...inited.settings,
      exposureEv: 0.5,
      contrast: 20,
    });
    const refRgba8 = applyViewTransformRgba8(refLinear, 'standard-srgb-v1');
    expect(Array.from(afterReAdjust.slice(0, 32))).toEqual(Array.from(refRgba8.slice(0, 32)));

    // 4. Cold restore (as run by exportDoc / composePrecisionDocument) produces identical pixels.
    clearDevelopMemoryCaches();
    const reopenedLayer = A.getDoc(sessionId, doc.id)!.layers.find((l) => l.id === layerId)!;
    if (reopenedLayer.type === 'raster') {
      await restoreDevelopLayer(reopenedLayer);
      const exportedPixels = getBuffer(layerId)!.getContext('2d')!.getImageData(0, 0, 16, 16).data;
      expect(Array.from(exportedPixels.slice(0, 32))).toEqual(Array.from(refRgba8.slice(0, 32)));
    }
  });

  it('supports local $0 Auto-Develop in 1 Undo step and shows Reset when only viewTransform changes', async () => {
    const sessionId = makeSession();
    const { doc, layerId } = makeRasterDoc(sessionId, 32, 32);

    const raw = getBuffer(layerId)!.getContext('2d')!.getImageData(0, 0, 32, 32);
    const auto = computeAutoDevelop(rgba8ToSceneLinear(raw.data));
    expect(auto.exposureEv).toBeGreaterThan(0);

    const beforeUndo = historyDepth(doc.id).undo;
    const result = await autoDevelopLayer(sessionId, doc.id, layerId);
    expect(result.settings.sourceFormat).toBe('raster');
    expect(historyDepth(doc.id).undo).toBe(beforeUndo + 1);

    A.undoDoc(sessionId, doc.id);
    const reverted = A.getDoc(sessionId, doc.id)!.layers.find((l) => l.id === layerId)!;
    expect(reverted.type === 'raster' && reverted.develop).toBeUndefined();

    // Changing ONLY viewTransform to AgX marks develop dirty so Reset appears, and resetDevelopLayer restores standard in 1 Undo step.
    const inited = await initRasterDevelop(sessionId, doc.id, layerId);
    expect(isDevelopDirty(inited.settings, 'standard-srgb-v1')).toBe(false);
    const agx = await updateDevelopSettings(sessionId, doc.id, layerId, { viewTransform: 'agx-inset-v1' });
    expect(isDevelopDirty(agx.settings, 'standard-srgb-v1')).toBe(true);

    const undoBeforeReset = historyDepth(doc.id).undo;
    const resetRes = await resetDevelopLayer(sessionId, doc.id, layerId);
    expect(resetRes.settings.viewTransform).toBe('standard-srgb-v1');
    expect(isDevelopDirty(resetRes.settings, 'standard-srgb-v1')).toBe(false);
    expect(historyDepth(doc.id).undo).toBe(undoBeforeReset + 1);
  });

  it('keeps fixed aspect ratio strictly unbroken at document edges and handles rotated/flipped camera drags in CropOverlay', () => {
    const sessionId = makeSession();
    const { doc, layerId } = makeRasterDoc(sessionId, 400, 300);

    const square = fitCropAspect(400, 300, 1);
    expect(square).toEqual({ x: 50, y: 0, width: 300, height: 300 });
    expect(clampCropRect({ x: -20, y: 10, width: 500, height: 50 }, 400, 300)).toEqual({ x: 0, y: 10, width: 400, height: 50 });

    // 1:1 crop starting at (50, 50, 150, 150) dragged way past bottom/right edge on 400x300 doc:
    // availW = 350, availH = 250 -> must clamp uniformly to 250x250 (NEVER 350x250).
    const hitEdge = applyCropDrag(
      { x: 50, y: 50, width: 150, height: 150 },
      'se',
      500,
      500,
      { zoom: 1, rotate: 0, flipX: false, flipY: false },
      400,
      300,
      1,
    );
    expect(hitEdge.width).toBe(hitEdge.height);
    expect(hitEdge).toEqual({ x: 50, y: 50, width: 250, height: 250 });

    // Rotated 90° + flipX camera drag: screen (+40, 0) unprojects to doc (0, -40) under rotate=90, flipX=true.
    const movedCam = applyCropDrag(
      { x: 100, y: 100, width: 100, height: 100 },
      'move',
      40,
      0,
      { zoom: 1, rotate: 90, flipX: true, flipY: false },
      400,
      300,
      null,
    );
    expect(movedCam).toEqual({ x: 100, y: 60, width: 100, height: 100 });

    // Interactive cropCanvas reverts in 1 Undo step.
    const beforeUndo = historyDepth(doc.id).undo;
    expect(cropCanvas(sessionId, doc.id, { x: 40, y: 20, width: 200, height: 160 })).toBeNull();
    expect(historyDepth(doc.id).undo).toBe(beforeUndo + 1);
    const cropped = A.getDoc(sessionId, doc.id)!;
    expect(cropped.width).toBe(200);
    expect(cropped.height).toBe(160);
    const movedLayer = cropped.layers.find((l) => l.id === layerId)!;
    expect(movedLayer.type === 'raster' && movedLayer.x).toBe(-40);
    expect(movedLayer.type === 'raster' && movedLayer.y).toBe(-20);

    A.undoDoc(sessionId, doc.id);
    const restored = A.getDoc(sessionId, doc.id)!;
    expect(restored.width).toBe(400);
    expect(restored.height).toBe(300);
  });

  it('registers all 5 ADR 0030 commands with clean schemas, exposes them in CommandPalette offered(), and excludes raster from import_raw', async () => {
    // RAW_IMPORT_FORMATS never advertises 'raster' in designer.develop.import_raw, while DEVELOP_SOURCE_FORMATS includes 'raster'.
    expect(RAW_IMPORT_FORMATS).toEqual(['dng', 'raw', 'exr']);
    expect(DEVELOP_SOURCE_FORMATS).toEqual(['dng', 'raw', 'exr', 'raster']);
    const importSpec = command('designer.develop.import_raw')!;
    const importSchema = argsSchema(importSpec) as { properties?: { format?: { enum?: string[] } } };
    expect(importSchema.properties?.format?.enum).toEqual(['dng', 'raw', 'exr']);

    // All 5 new commands are offered in CommandPalette (plain scalar args).
    const offeredIds = new Set(offered().commands.map((c) => c.id));
    for (const id of [
      'designer.doc.crop',
      'designer.develop.enable',
      'designer.develop.auto',
      'designer.develop.reset',
      'designer.ui.persona',
    ]) {
      expect(offeredIds.has(id)).toBe(true);
    }

    const sessionId = makeSession();
    const { doc, layerId } = makeRasterDoc(sessionId, 120, 80);
    const on = { session: sessionId, doc: doc.id };

    const personaRes = await run({ cmd: 'designer.ui.persona', args: { persona: 'photo', simple: true } }, { caller: 'cli' });
    expect(personaRes.ok).toBe(true);
    expect(useStore.getState().ui.designerPersona).toBe('photo');
    expect(useStore.getState().ui.designerSimpleMode).toBe(true);

    const enRes = await run({ cmd: 'designer.develop.enable', on, args: { layer: layerId } }, { caller: 'cli' });
    expect(enRes.ok).toBe(true);
    const autoRes = await run({ cmd: 'designer.develop.auto', on, args: { layer: layerId } }, { caller: 'cli' });
    expect(autoRes.ok).toBe(true);
    const resetRes = await run({ cmd: 'designer.develop.reset', on, args: { layer: layerId } }, { caller: 'cli' });
    expect(resetRes.ok).toBe(true);
    expect(A.getDoc(sessionId, doc.id)!.layers.find((l) => l.id === layerId)?.type === 'raster').toBe(true);

    const cropRes = await run({ cmd: 'designer.doc.crop', on, args: { x: 10, y: 10, width: 60, height: 40 } }, { caller: 'cli' });
    expect(cropRes.ok).toBe(true);
    expect(A.getDoc(sessionId, doc.id)!.width).toBe(60);
    expect(A.getDoc(sessionId, doc.id)!.height).toBe(40);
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

  it('deduplicates concurrent ensureDevelopBeforeCanvas calls after cold reload and emits once', async () => {
    const {
      getDevelopVersion,
      subscribeDevelop,
    } = await import('../src/engine/color/developEngine');
    const sessionId = makeSession();
    const doc = A.newBlankDoc(sessionId, { label: 'BeforeDedup', width: 16, height: 16 });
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
    const developedLayer = A.getDoc(sessionId, doc.id)!.layers.find((l) => l.id === layerId);
    if (!developedLayer || developedLayer.type !== 'raster') throw new Error('expected developed raster layer');

    clearDevelopMemoryCaches();
    expect(getDevelopBeforeCanvas(developedLayer)).toBeNull();

    let notifications = 0;
    const unsub = subscribeDevelop(() => { notifications += 1; });
    const beforeVer = getDevelopVersion();
    try {
      const [c1, c2, c3] = await Promise.all([
        ensureDevelopBeforeCanvas(developedLayer),
        ensureDevelopBeforeCanvas(developedLayer),
        ensureDevelopBeforeCanvas(developedLayer),
      ]);
      expect(c1).not.toBeNull();
      expect(c2).toBe(c1);
      expect(c3).toBe(c1);
      expect(notifications).toBe(1);
      expect(getDevelopVersion()).toBe(beforeVer + 1);
    } finally {
      unsub();
    }
  });
});
