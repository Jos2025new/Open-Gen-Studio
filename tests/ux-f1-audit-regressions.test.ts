// @vitest-environment jsdom
import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { blobDb } from '../src/lib/idb';
import * as A from '../src/engine/design/actions';
import { cropCanvas } from '../src/engine/design/canvasSize';
import { historyDepth } from '../src/engine/design/history';
import { run } from '../src/engine/commands';
import { clearDevelopMemoryCaches, initRasterDevelop, updateDevelopSettings } from '../src/engine/color/developEngine';
import * as renderMod from '../src/engine/design/render';
import { decodeWavPcm16 } from '../src/lib/audioTrim';
import { CropOverlay } from '../src/components/designer/CropOverlay';
import { designerKey } from '../src/components/designer/designerKeys';
import { LayersPanel } from '../src/components/designer/LayersPanel';
import { pickTool } from '../src/components/designer/pickTool';
import { PropertiesModule } from '../src/components/designer/PropertiesModule';
import { Stage } from '../src/components/designer/Stage';
import { ThumbQuickRail } from '../src/components/designer/ThumbQuickRail';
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

  it('rejects locked layers on develop write commands (while allowing inspect) and rejects non-finite develop patches without dirtying Undo', async () => {
    const sid = newSession();
    const doc = A.newBlankDoc(sid, { label: 'LockedDevCmd', width: 32, height: 32 });
    const layerId = A.addEmptyLayer(sid, doc.id, 'raster')!;
    const rgba = new Float32Array(32 * 32 * 4);
    rgba.fill(0.5);
    await initRasterDevelop(sid, doc.id, layerId, { settings: { exposureEv: 0.4 }, overrideRgba: rgba, recordHistory: false });
    A.patchLayer(sid, doc.id, layerId, { name: 'Hero', locked: true });
    const on = { session: sid, doc: doc.id };

    for (const cmd of ['designer.develop.enable', 'designer.develop.auto', 'designer.develop.reset'] as const) {
      const res = await run({ cmd, on, args: { layer: layerId } }, { caller: 'cli' });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.message).toBe('"Hero" is locked. Unlock it first.');
    }
    const setRes = await run({ cmd: 'designer.develop.set', on, args: { layer: layerId, exposure_ev: 1.2 } }, { caller: 'cli' });
    expect(setRes.ok).toBe(false);
    if (!setRes.ok) expect(setRes.error.message).toBe('"Hero" is locked. Unlock it first.');

    const inspectRes = await run({ cmd: 'designer.develop.inspect', on, args: { layer: layerId } }, { caller: 'cli' });
    expect(inspectRes.ok).toBe(true);

    // Non-finite parameter fails cleanly without mutating settings or adding an Undo entry
    A.patchLayer(sid, doc.id, layerId, { locked: false });
    const undoBefore = historyDepth(doc.id).undo;
    await expect(updateDevelopSettings(sid, doc.id, layerId, { exposureEv: Number.NaN }, { recordHistory: true }))
      .rejects.toThrow('Develop parameter must be finite.');
    expect(historyDepth(doc.id).undo).toBe(undoBefore);
    const layerAfter = A.getDoc(sid, doc.id)!.layers.find((l) => l.id === layerId);
    expect(layerAfter?.type === 'raster' && layerAfter.develop?.exposureEv).toBe(0.4);
  });

  it('blocks switching from brush to eraser via pickTool and ThumbQuickRail when active layer is locked', async () => {
    const sid = newSession();
    const doc = A.newBlankDoc(sid, { label: 'LockedTool', width: 64, height: 64 });
    const layerId = A.addEmptyLayer(sid, doc.id, 'raster')!;
    A.patchLayer(sid, doc.id, layerId, { locked: true });
    A.setActiveLayer(sid, doc.id, layerId);
    setUi({ tool: 'brush' });

    const lockedLayer = A.getDoc(sid, doc.id)!.layers.find((l) => l.id === layerId)!;
    expect(pickTool('eraser', lockedLayer)).toBe(false);
    expect(useStore.getState().ui.tool).toBe('brush');

    await act(async () => {
      root.render(createElement(ThumbQuickRail, { canUndo: false, onUndo: () => undefined, forceVisible: true }));
    });
    const eraserBtn = host.querySelector<HTMLButtonElement>('[data-tqr-action="eraser"]')!;
    await act(async () => eraserBtn.click());
    expect(useStore.getState().ui.tool).toBe('brush');
  });

  it('decodes WAVE_FORMAT_EXTENSIBLE (0xFFFE) PCM16 WAVs and rejects non-PCM 0xFFFE subformats', () => {
    const makeExtensibleWav = (subFormat: number): ArrayBuffer => {
      const dataBytes = 4; // 2 mono 16-bit samples
      const fmtSize = 40;
      const buf = new ArrayBuffer(12 + 8 + fmtSize + 8 + dataBytes);
      const view = new DataView(buf);
      const writeStr = (off: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
      writeStr(0, 'RIFF');
      view.setUint32(4, buf.byteLength - 8, true);
      writeStr(8, 'WAVE');
      writeStr(12, 'fmt ');
      view.setUint32(16, fmtSize, true);
      const body = 20;
      view.setUint16(body, 0xfffe, true);      // WAVE_FORMAT_EXTENSIBLE
      view.setUint16(body + 2, 1, true);       // mono
      view.setUint32(body + 4, 44100, true);   // sampleRate
      view.setUint32(body + 8, 88200, true);   // byteRate
      view.setUint16(body + 12, 2, true);      // blockAlign
      view.setUint16(body + 14, 16, true);     // bitsPerSample
      view.setUint16(body + 16, 22, true);     // cbSize
      view.setUint16(body + 18, 16, true);     // validBitsPerSample
      view.setUint32(body + 20, 4, true);      // channelMask
      view.setUint16(body + 24, subFormat, true); // subFormat GUID low word
      writeStr(body + fmtSize, 'data');
      view.setUint32(body + fmtSize + 4, dataBytes, true);
      view.setInt16(body + fmtSize + 8, 16384, true);
      view.setInt16(body + fmtSize + 10, -16384, true);
      return buf;
    };

    const pcm = decodeWavPcm16(makeExtensibleWav(0x0001));
    expect(pcm).not.toBeNull();
    expect(pcm!.sampleRate).toBe(44100);
    expect(pcm!.channels).toHaveLength(1);
    expect(pcm!.channels[0].length).toBe(2);
    expect(pcm!.channels[0][0]).toBeCloseTo(16384 / 0x7fff, 4);

    // Non-PCM extensible (e.g. IEEE float 0x0003) must still be rejected
    expect(decodeWavPcm16(makeExtensibleWav(0x0003))).toBeNull();
  });

  it('clamps negative cropCanvas origins by intersecting right/bottom edges with the document', () => {
    const sid = newSession();
    const doc1 = A.newBlankDoc(sid, { label: 'NegX', width: 100, height: 100 });
    expect(cropCanvas(sid, doc1.id, { x: -10, y: 0, width: 20, height: 50 })).toBeNull();
    const after1 = A.getDoc(sid, doc1.id)!;
    expect(after1.width).toBe(10);
    expect(after1.height).toBe(50);

    const doc2 = A.newBlankDoc(sid, { label: 'NegY', width: 100, height: 100 });
    expect(cropCanvas(sid, doc2.id, { x: 0, y: -30, width: 50, height: 40 })).toBeNull();
    const after2 = A.getDoc(sid, doc2.id)!;
    expect(after2.width).toBe(50);
    expect(after2.height).toBe(10);
  });
});
