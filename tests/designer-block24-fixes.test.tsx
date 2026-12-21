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

import { ColorPlane } from '../src/components/designer/ColorPlane';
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
    expect(mobileDockCss).toMatch(/\.ws-designer:has\(\.mbs-root\[data-open="true"\]\) \.dock-designer \*\s*\{\s*pointer-events:\s*none !important;\s*\}/);
    expect(toolDockCss).toMatch(/\.ws-designer:has\(\.mbs-root\[data-open="true"\]\) \.dock-designer \*\s*\{\s*pointer-events:\s*none !important;\s*\}/);

    // H5: the open-sheet rule in tool-dock.css comes AFTER the pointer-events: auto rules so it cannot be overridden by import order.
    const autoIdx = toolDockCss.indexOf('.ws-designer .dock-designer > :is(.composer:not(.is-prompt-hidden)');
    const sheetCloseIdx = toolDockCss.indexOf('.ws-designer:has(.mbs-root[data-open="true"]) .dock-designer *');
    expect(autoIdx).toBeGreaterThan(-1);
    expect(sheetCloseIdx).toBeGreaterThan(autoIdx);
  });

  it('computes pointer-events: none for all .dock-designer descendants when .mbs-root[data-open="true"] is open', () => {
    const style = document.createElement('style');
    style.textContent = `${mobileDockCss}\n${toolDockCss}`;
    document.head.appendChild(style);
    document.body.innerHTML = `
      <div class="ws-designer">
        <div class="designer">
          <div class="composer-dock dock-designer">
            <div class="composer is-prompt-hidden">
              <div class="tool-dock-stack is-fixed">
                <div class="tool-dock-variants is-fixed is-quick"></div>
              </div>
              <div class="composer-bar composer-tools-bar">
                <button class="tool-dock-hide-prompt is-pill"></button>
                <div class="node-side designer-corner"></div>
              </div>
            </div>
          </div>
          <div class="mbs-root" data-open="true"></div>
        </div>
      </div>
    `;
    const dock = document.querySelector('.dock-designer')!;
    const stack = document.querySelector('.tool-dock-stack')!;
    const quick = document.querySelector('.tool-dock-variants')!;
    const pill = document.querySelector('.tool-dock-hide-prompt.is-pill')!;
    const corner = document.querySelector('.node-side.designer-corner')!;
    expect(getComputedStyle(dock).pointerEvents).toBe('none');
    expect(getComputedStyle(stack).pointerEvents).toBe('none');
    expect(getComputedStyle(quick).pointerEvents).toBe('none');
    expect(getComputedStyle(pill).pointerEvents).toBe('none');
    expect(getComputedStyle(corner).pointerEvents).toBe('none');

    document.querySelector('.mbs-root')!.setAttribute('data-open', 'false');
    expect(getComputedStyle(dock).pointerEvents).toBe('none');
    expect(getComputedStyle(stack).pointerEvents).toBe('none');
    expect(getComputedStyle(quick).pointerEvents).toBe('auto');
    expect(getComputedStyle(pill).pointerEvents).toBe('auto');
    expect(getComputedStyle(corner).pointerEvents).toBe('auto');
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

  it('does not open a history group on right-click (button !== 0) and closes an open group on window blur', () => {
    const t = setup();
    const sizeRange = host!.querySelector<HTMLInputElement>('input[type="range"][aria-label="Size"]')!;

    // Right-click must not open a history group, so 2 discrete edits produce 2 undo steps.
    const baseUndo = historyDepth(t.docId).undo;
    act(() => {
      sizeRange.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 2 }));
      setRangeValue(sizeRange, 14);
      setRangeValue(sizeRange, 18);
    });
    expect(historyDepth(t.docId).undo).toBe(baseUndo + 2);

    // Left-click drag interrupted by window blur must close the group cleanly.
    act(() => {
      sizeRange.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
      setRangeValue(sizeRange, 22);
      setRangeValue(sizeRange, 26);
      window.dispatchEvent(new Event('blur'));
    });
    expect(historyDepth(t.docId).undo).toBe(baseUndo + 3);

    // Next edit after blur starts a fresh undo step rather than merging into the previous drag.
    act(() => {
      setRangeValue(sizeRange, 30);
    });
    expect(historyDepth(t.docId).undo).toBe(baseUndo + 4);
  });
});

describe('H7: ColorPlane drag lifecycle cleanup and setPointerCapture safety', () => {
  it('commits on unmount and tolerates setPointerCapture errors', () => {
    const onDragStart = vi.fn();
    const onCommit = vi.fn();
    const onChange = vi.fn();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
      root!.render(createElement(ColorPlane, { value: '#336699', hue: 210, onHueChange: () => {}, onDragStart, onCommit, onChange }));
    });

    const plane = host.querySelector<HTMLDivElement>('.color-plane')!;
    plane.setPointerCapture = () => { throw new DOMException('Invalid pointerId'); };
    vi.spyOn(plane, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });

    act(() => {
      plane.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 50, clientY: 50 }));
    });
    expect(onDragStart).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledTimes(0);

    // Unmounting mid-drag must invoke onCommit once to close any history group.
    act(() => { root!.unmount(); });
    root = null;
    expect(onCommit).toHaveBeenCalledTimes(1);
  });
});
