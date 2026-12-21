// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { StrokeStripFields } from '../src/components/designer/StrokeEditBar';
import { addDoc, getDoc, undoDoc } from '../src/engine/design/actions';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { historyDepth } from '../src/engine/design/history';
import { DEFAULT_STROKE_STYLE, newStroke } from '../src/engine/design/strokes';
import { useStore } from '../src/store/store';
import type { DesignDoc, VectorLayer } from '../src/engine/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  if (root) {
    act(() => { root!.unmount(); });
    root = null;
  }
  host?.remove();
  host = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setRangeValue(input: HTMLInputElement, next: number) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, String(next));
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('D51: Designer bottom dock pointer-events pass-through', () => {
  const toolDockCss = readFileSync('src/styles/tool-dock.css', 'utf8');
  const mobileDockCss = readFileSync('src/styles/designer-mobile-dock.css', 'utf8');

  it('keeps dock wrapper, stack gaps, and hidden composer transparent to pointer events while keeping pills interactive', () => {
    expect(toolDockCss).toMatch(/\.tool-dock-stack\s*\{[^}]*pointer-events:\s*none;/);
    expect(toolDockCss).toMatch(/\.tool-dock-stack\s*>\s*\*\s*\{[^}]*pointer-events:\s*auto;/);
    expect(toolDockCss).toMatch(/\.ws-designer \.composer-dock\.is-side-toolbar \.tool-dock-stack\.is-fixed\s*\{[^}]*pointer-events:\s*none;/);
    expect(toolDockCss).toMatch(/\.ws-designer \.dock-designer,\s*\.ws-designer \.composer-dock:has\(\.composer-tools-bar\),\s*\.ws-designer \.dock-designer \.composer-alerts,\s*\.ws-designer \.dock-designer \.composer\.is-prompt-hidden\s*\{\s*pointer-events:\s*none;\s*\}/);
    expect(toolDockCss).toMatch(/\.ws-designer \.dock-designer\s*>\s*:is\([^)]*\.composer:not\(\.is-prompt-hidden\)[^)]*\)[^{]*\{\s*pointer-events:\s*auto;\s*\}/);

    expect(mobileDockCss).toMatch(/\.ws-designer \.composer-dock\.is-side-toolbar \.tool-dock-stack\.is-fixed\s*\{[^}]*pointer-events:\s*none;/);
    expect(mobileDockCss).toMatch(/\.ws-designer:has\(\.mbs-root\[data-open="true"\]\) \.dock-designer \*\s*\{\s*pointer-events:\s*none;\s*\}/);
  });
});

describe('D32: StrokeEditBar multi-tick slider drag creates 1 undo step', () => {
  function setup() {
    const sid = useStore.getState().activeSessionId;
    const stroke = newStroke([[0, 0, 0.5], [50, 0, 0.5], [100, 0, 0.5]], { ...DEFAULT_STROKE_STYLE, size: 10, opacity: 1 }, false);
    const layer = { ...newVectorLayer('Lineart 1'), strokes: [stroke] } as VectorLayer;
    const doc = { ...createDoc('d32', 200, 200), layers: [layer], activeLayerId: layer.id };
    addDoc(sid, doc);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const render = () => {
      const liveDoc = getDoc(sid, doc.id) as DesignDoc;
      const liveLayer = liveDoc.layers[0] as VectorLayer;
      act(() => {
        root!.render(createElement(StrokeStripFields, {
          sessionId: sid,
          doc: liveDoc,
          layerId: liveLayer.id,
          strokes: liveLayer.strokes!,
        }));
      });
    };
    render();
    return { sid, docId: doc.id, render, stroke: () => (getDoc(sid, doc.id)!.layers[0] as VectorLayer).strokes![0] };
  }

  it('coalesces a multi-tick Size slider drag into 1 undo step', () => {
    const t = setup();
    const beforeUndo = historyDepth(t.docId).undo;
    const sizeRange = host!.querySelector<HTMLInputElement>('input[type="range"][aria-label="Size"]')!;
    expect(sizeRange).toBeTruthy();

    act(() => {
      sizeRange.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
      for (const next of [14, 18, 22, 26, 30]) {
        setRangeValue(sizeRange, next);
      }
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    });
    t.render();

    expect(t.stroke().size).toBe(30);
    expect(historyDepth(t.docId).undo).toBe(beforeUndo + 1);

    undoDoc(t.sid, t.docId);
    expect(t.stroke().size).toBe(10);
  });

  it('coalesces a multi-tick Opacity (Alpha) slider drag in InlineColor into 1 undo step', () => {
    const t = setup();
    const colorBtn = host!.querySelector<HTMLButtonElement>('button.opt-color[aria-label^="Color"]')!;
    act(() => { colorBtn.click(); });

    const alphaRange = document.querySelector<HTMLInputElement>('input[type="range"][aria-label="Alpha"]')!;
    expect(alphaRange).toBeTruthy();
    const beforeUndo = historyDepth(t.docId).undo;

    act(() => {
      alphaRange.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
      for (const next of [85, 70, 55, 40]) {
        setRangeValue(alphaRange, next);
      }
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    });
    t.render();

    expect(t.stroke().opacity).toBeCloseTo(0.4, 2);
    expect(historyDepth(t.docId).undo).toBe(beforeUndo + 1);

    undoDoc(t.sid, t.docId);
    expect(t.stroke().opacity).toBe(1);
  });
});
