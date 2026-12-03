// @vitest-environment jsdom
import { afterEach, beforeEach, vi } from 'vitest';
import { act, createElement } from 'react';

vi.mock('../src/engine/color/lcmsEngine', () => ({}));
vi.mock('../src/engine/color/proofEngine', () => ({
  applyProofLutRgba8: () => undefined,
  parseAlarmRgb: () => [255, 0, 255] as [number, number, number],
}));

const stores = vi.hoisted(() => ({ rawBlobs: new Map<string, Blob>(), assetBlobs: new Map<string, Blob>() }));
export const rawBlobs = stores.rawBlobs;
export const assetBlobs = stores.assetBlobs;
let delayBlobGetMs = 0;
export function setBlobGetDelay(ms: number): void { delayBlobGetMs = ms; }

vi.mock('../src/lib/idb', () => ({
  blobDb: {
    get: async (key: string) => {
      if (delayBlobGetMs > 0) await new Promise((r) => setTimeout(r, delayBlobGetMs));
      return stores.rawBlobs.get(key);
    },
    set: async (key: string, blob: Blob) => {
      stores.rawBlobs.set(key, blob);
    },
    del: async (key: string) => {
      stores.rawBlobs.delete(key);
    },
    delMany: async (keys: string[]) => {
      keys.forEach((k) => stores.rawBlobs.delete(k));
    },
  },
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async (id: string) => stores.assetBlobs.get(id),
  putAssetBlob: async (id: string, blob: Blob) => {
    stores.assetBlobs.set(id, blob);
    return `blob:mock/${id}`;
  },
  deleteAssetBlobs: async (ids: string[]) => {
    ids.forEach((id) => stores.assetBlobs.delete(id));
  },
  loadAssetUrl: async () => null,
  peekAssetUrl: () => undefined,
}));

vi.mock('../src/components/ui/Popover', async (original) => ({
  ...(await original<typeof import('../src/components/ui/Popover')>()),
  Popover: ({ open, children }: { open: boolean; children: import('react').ReactNode }) =>
    open ? createElement('div', { className: 'mock-popover' }, children) : null,
}));

import {
  autoDevelopLayer,
  clearDevelopMemoryCaches,
  ensureDevelopBeforeCanvas,
  getDevelopBeforeCanvas,
  getDevelopLayerRecord,
  initRasterDevelop,
  resetDevelopLayer,
  restoreDevelopLayer,
  syncDevelopPreview,
  updateDevelopSettings,
} from '../src/engine/color/developEngine';
import { getHighPrecisionBuffer } from '../src/engine/color/highPrecisionStore';
import { composePrecisionDocument } from '../src/engine/design/precisionComposition';
import * as A from '../src/engine/design/actions';
import { cropCanvas } from '../src/engine/design/canvasSize';
import { canUndo, historyDepth } from '../src/engine/design/history';
import { getBuffer, setBuffer } from '../src/engine/design/raster';
import { setLayerPicks } from '../src/engine/design/selection';
import { setObjectPick } from '../src/engine/design/objectSelection';
import { run } from '../src/engine/commands';
import { CropOverlay } from '../src/components/designer/CropOverlay';
import { ContextualActionStrip } from '../src/components/designer/ContextualActionStrip';
import { MobileBottomSheet } from '../src/components/designer/MobileBottomSheet';
import { createTouchGestureTracker } from '../src/components/designer/touchGestures';
import { VideoDirectorBar } from '../src/components/composer/VideoDirectorBar';
import { applyCameraMove, detectCameraMove } from '../src/components/composer/videoDirector';
import {
  decodeWavPcm16,
  encodeWavPcm16,
  liveGainAt,
  trimAndFadePcm,
  trimAudioAssetToWav,
} from '../src/lib/audioTrim';
import { QuickMediaTrim } from '../src/components/assets/QuickMediaTrim';
import { newSession, setComposer, setUi, useStore } from '../src/store/store';

export { autoDevelopLayer, clearDevelopMemoryCaches, ensureDevelopBeforeCanvas, getDevelopBeforeCanvas, getDevelopLayerRecord, initRasterDevelop, resetDevelopLayer, restoreDevelopLayer, syncDevelopPreview, updateDevelopSettings, getHighPrecisionBuffer, composePrecisionDocument, A, cropCanvas, canUndo, historyDepth, getBuffer, setBuffer, setLayerPicks, setObjectPick, run, CropOverlay, ContextualActionStrip, MobileBottomSheet, createTouchGestureTracker, VideoDirectorBar, applyCameraMove, detectCameraMove, decodeWavPcm16, encodeWavPcm16, liveGainAt, trimAndFadePcm, trimAudioAssetToWav, QuickMediaTrim, newSession, setComposer, setUi, useStore };

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

const canvasPixels = new WeakMap<HTMLCanvasElement, Uint8ClampedArray>();

function ensureCanvasPixels(canvas: HTMLCanvasElement): Uint8ClampedArray {
  const w = Math.max(1, canvas.width || 1);
  const h = Math.max(1, canvas.height || 1);
  const len = w * h * 4;
  let buf = canvasPixels.get(canvas);
  if (!buf || buf.length !== len) {
    buf = new Uint8ClampedArray(len);
    canvasPixels.set(canvas, buf);
  }
  return buf;
}

beforeEach(() => {
  rawBlobs.clear();
  assetBlobs.clear();
  delayBlobGetMs = 0;
  clearDevelopMemoryCaches();
  localStorage.clear();

  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const canvas = this;
    return {
      canvas,
      font: '',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      fillStyle: '#000000',
      strokeStyle: '#000000',
      lineWidth: 1,
      imageSmoothingEnabled: true,
      imageSmoothingQuality: 'high',
      measureText: (s: string) => ({ width: s.length * 8, actualBoundingBoxAscent: 12, actualBoundingBoxDescent: 4 }),
      createImageData: (w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(Math.max(4, w * h * 4)),
      }),
      getImageData: (_x: number, _y: number, w: number, h: number) => {
        const src = ensureCanvasPixels(canvas);
        const out = new Uint8ClampedArray(Math.max(4, w * h * 4));
        out.set(src.subarray(0, Math.min(src.length, out.length)));
        return { width: w, height: h, data: out };
      },
      putImageData: (img: { data: Uint8ClampedArray }) => {
        const dst = ensureCanvasPixels(canvas);
        dst.set(img.data.subarray(0, Math.min(dst.length, img.data.length)));
      },
      drawImage: (src: HTMLCanvasElement) => {
        const dst = ensureCanvasPixels(canvas);
        const s = canvasPixels.get(src);
        if (s) dst.set(s.subarray(0, Math.min(dst.length, s.length)));
      },
      clearRect: () => {
        ensureCanvasPixels(canvas).fill(0);
      },
      fillRect: () => undefined,
      strokeRect: () => undefined,
      save: () => undefined,
      restore: () => undefined,
      beginPath: () => undefined,
      rect: () => undefined,
      clip: () => undefined,
      setTransform: () => undefined,
      transform: () => undefined,
      getTransform: () => new DOMMatrix(),
      translate: () => undefined,
      scale: () => undefined,
      rotate: () => undefined,
      createPattern: () => null,
    } as unknown as CanvasRenderingContext2D;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

export function createColoredRasterLayer(sessionId: string, docId: string, w: number, h: number, rgb: [number, number, number], sourceAssetId?: string) {
  const layerId = A.addEmptyLayer(sessionId, docId, 'raster')!;
  if (sourceAssetId) {
    A.patchLayer(sessionId, docId, layerId, { sourceAssetId }, { record: false });
  }
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = rgb[0];
    img.data[i + 1] = rgb[1];
    img.data[i + 2] = rgb[2];
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  setBuffer(layerId, c, false);
  return layerId;
}

