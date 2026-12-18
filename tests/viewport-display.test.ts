import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Call = { fn: string; args?: unknown[]; filter?: string; strokeStyle?: unknown; lineWidth?: unknown };
const calls: Call[] = [];

function recordingCanvas(width: number, height: number) {
  let m = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, is2D: true, inverse: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }), multiply: () => m };
  const state: Record<string, unknown> = {
    filter: 'none',
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    strokeStyle: '#000',
    fillStyle: '#000',
    lineWidth: 1,
  };
  const saved: Array<Record<string, unknown>> = [];
  const canvas = { width, height, classList: { contains: () => false }, getContext: () => ctx };
  const ctx: Record<string, unknown> = new Proxy(state, {
    get(target, key: string) {
      if (key in target) return target[key];
      if (key === 'canvas') return canvas;
      if (key === 'getTransform') return () => m;
      if (key === 'setTransform') return (a: number, b: number, c: number, d: number, e: number, f: number) => {
        if (typeof a === 'number') m = { ...m, a, b, c, d, e, f };
      };
      if (key === 'transform') return () => undefined;
      if (key === 'save') return () => saved.push({ ...state });
      if (key === 'restore') return () => Object.assign(state, saved.pop());
      return (...args: unknown[]) => {
        calls.push({
          fn: key,
          args,
          filter: String(state.filter),
          strokeStyle: state.strokeStyle,
          lineWidth: state.lineWidth,
        });
      };
    },
    set(target, key, value) {
      if (typeof key === 'string') target[key] = value;
      return true;
    },
  });
  return canvas;
}

vi.mock('../src/lib/media', () => ({
  createCanvas: (w: number, h: number) => recordingCanvas(Math.round(w), Math.round(h)),
  ctx2d: (c: { getContext: () => unknown }) => c.getContext(),
  canvasToBlob: async () => new Blob(),
}));
vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined },
  cacheDb: { get: async () => undefined },
  blobDb: { set: async () => undefined },
}));

import { createDoc, newRasterLayer, newTextLayer, newVectorLayer } from '../src/engine/design/doc';
import { drawDoc } from '../src/engine/design/render';
import { newFxLayer, newFxOp } from '../src/engine/fx/fxCommands';
import { canRedo, canUndo } from '../src/engine/design/history';
import {
  getViewportDisplay,
  resetViewportDisplay,
  setViewportDisplay,
  toggleFxEnabled,
  toggleOverlays,
  toggleWireframe,
} from '../src/lib/viewportDisplay';

beforeEach(() => {
  calls.length = 0;
  resetViewportDisplay();
  if (typeof globalThis.Path2D === 'undefined') {
    (globalThis as unknown as { Path2D: unknown }).Path2D = class Path2D {
      roundRect() {}
      ellipse() {}
    };
  }
  if (typeof globalThis.DOMMatrix === 'undefined') {
    (globalThis as unknown as { DOMMatrix: unknown }).DOMMatrix = class DOMMatrix {};
  }
});

afterEach(() => {
  resetViewportDisplay();
});

describe('viewportDisplay store & non-destructive invariants', () => {
  it('toggles and resets without mutating DesignDoc or pushing undo steps', () => {
    const doc = createDoc('Test', 400, 300);
    const snapshot = JSON.stringify(doc);

    expect(getViewportDisplay()).toEqual({ wireframe: false, fxEnabled: true, overlays: true });

    toggleWireframe();
    expect(getViewportDisplay()).toEqual({ wireframe: true, fxEnabled: true, overlays: true });

    toggleFxEnabled();
    expect(getViewportDisplay()).toEqual({ wireframe: true, fxEnabled: false, overlays: true });

    toggleOverlays();
    expect(getViewportDisplay()).toEqual({ wireframe: true, fxEnabled: false, overlays: false });

    setViewportDisplay({ wireframe: false });
    expect(getViewportDisplay()).toEqual({ wireframe: false, fxEnabled: false, overlays: false });

    resetViewportDisplay();
    expect(getViewportDisplay()).toEqual({ wireframe: false, fxEnabled: true, overlays: true });

    expect(JSON.stringify(doc)).toBe(snapshot);
    expect(canUndo(doc.id)).toBe(false);
    expect(canRedo(doc.id)).toBe(false);
  });
});

describe('drawDoc viewport display options', () => {
  it('skipFx: true bypasses FX layers and shape blur without mutating doc, while default render keeps FX', () => {
    const doc = createDoc('FX Doc', 200, 200);
    const vec = newVectorLayer('Shapes', [
      { type: 'rect', x: 20, y: 20, w: 80, h: 80, radius: 0, fill: '#ff0000', stroke: '', strokeWidth: 0, blur: 6 },
    ]);
    const fx = newFxLayer('filter', { name: 'Glow', scope: 'below', ops: [newFxOp('blur', { radius: 8 })] });
    doc.layers.push(vec, fx);
    const before = JSON.stringify(doc);

    const canvasSkip = recordingCanvas(200, 200);
    const ctxSkip = canvasSkip.getContext() as unknown as CanvasRenderingContext2D;
    drawDoc(ctxSkip, doc, { skipFx: true });
    expect(calls.some((c) => c.filter && c.filter !== 'none')).toBe(false);
    expect(calls.some((c) => c.fn === 'fill')).toBe(true);

    calls.length = 0;
    const canvasDefault = recordingCanvas(200, 200);
    const ctxDefault = canvasDefault.getContext() as unknown as CanvasRenderingContext2D;
    drawDoc(ctxDefault, doc);
    expect(calls.some((c) => c.filter && c.filter !== 'none')).toBe(true);

    expect(JSON.stringify(doc)).toBe(before);
  });

  it('skipFx: true keeps developed raster layers intact without swapping pixels', () => {
    const doc = createDoc('Dev Doc', 200, 200);
    const ras = newRasterLayer('Photo', { x: 0, y: 0, width: 200, height: 200 }, { width: 200, height: 200 });
    ras.develop = {
      version: 1,
      sourceHash: 'abc',
      sourceFormat: 'raster',
      exposureEv: 1.5,
      temperatureK: 6500,
      tint: 0,
      highlights: 0,
      shadows: 0,
      contrast: 0,
      viewTransform: 'standard-srgb-v1',
    };
    const fx = newFxLayer('filter', { name: 'Blur', scope: 'below', ops: [newFxOp('blur', { radius: 6 })] });
    doc.layers.push(ras, fx);
    const before = JSON.stringify(doc);

    const canvas = recordingCanvas(200, 200);
    const ctx = canvas.getContext() as unknown as CanvasRenderingContext2D;
    drawDoc(ctx, doc, { skipFx: true });

    expect(calls.some((c) => c.filter && c.filter !== 'none')).toBe(false);
    expect(JSON.stringify(doc)).toBe(before);
  });

  it('wireframe: true renders vector, raster, and text layers cleanly without fills', () => {
    const doc = createDoc('Wireframe Doc', 400, 400);
    const vec = newVectorLayer('Vec', [
      { type: 'rect', x: 10, y: 10, w: 50, h: 50, radius: 0, fill: '#3366ff', stroke: '', strokeWidth: 0 },
      { type: 'ellipse', x: 80, y: 20, w: 40, h: 40, radius: 0, fill: '#22cc88', stroke: '', strokeWidth: 0 },
      { type: 'path', x: 0, y: 0, w: 30, h: 30, radius: 0, d: 'M 0 0 L 30 30 Z', fill: '#ffaa00', stroke: '', strokeWidth: 0 },
    ]);
    const ras = newRasterLayer('Img', { x: 0, y: 0, width: 400, height: 400 }, { width: 400, height: 400 });
    const txt = newTextLayer('Title', 'Hello', { x: 20, y: 120, width: 200 });
    doc.layers.push(vec, ras, txt);

    const canvas = recordingCanvas(400, 400);
    const ctx = canvas.getContext() as unknown as CanvasRenderingContext2D;
    drawDoc(ctx, doc, { wireframe: true, skipFx: true });

    // No fills should be painted in wireframe mode
    expect(calls.some((c) => c.fn === 'fill')).toBe(false);
    // Hairline strokes and bounding boxes should be drawn
    expect(calls.some((c) => c.fn === 'stroke')).toBe(true);
    expect(calls.some((c) => c.fn === 'strokeRect')).toBe(true);
  });
});
