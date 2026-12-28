// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/media', () => ({
  createCanvas: () => ({}),
  ctx2d: () => ({
    font: '',
    letterSpacing: '0px',
    measureText: (s: string) => ({ width: s.length * 8, emHeightAscent: 12 }),
  }),
  blobToDataUrl: async () => '',
  canvasToBlob: async () => new Blob(),
}));

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

import { createDoc, insertLayer, newTextLayer } from '../src/engine/design/doc';
import { historyDepth, undo } from '../src/engine/design/history';
import { useStore } from '../src/store/store';
import { TextQuickBar } from '../src/components/designer/TextQuickBar';
import { PropertiesModule } from '../src/components/designer/PropertiesModule';

let host: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.appendChild(host);
});

afterEach(() => {
  host.remove();
});

function setNativeValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('TextQuickBar & PropertiesModule — justification & paragraph UI', () => {
  it('places Justification… in the Align popover footer (zero toolbar shift), all English', () => {
    const sid = 'sess-just-ui';
    const layer = newTextLayer('T', 'Sample justified paragraph text', { x: 20, y: 20, width: 200 }, { align: 'left' });
    let doc = createDoc('UI Doc', 400, 400, '#ffffff');
    doc = { ...insertLayer(doc, layer, 'top'), activeLayerId: layer.id };
    useStore.setState({
      activeSessionId: sid,
      sessions: { [sid]: { id: sid, title: 'S', messages: [], docs: [doc], activeDocId: doc.id } } as never,
    });

    const root = createRoot(host);
    act(() => { root.render(<TextQuickBar sessionId={sid} doc={doc} />); });

    // Toolbar itself NEVER contains "Justification…" text
    expect(host.textContent).not.toContain('Justification…');

    const alignBtn = host.querySelector('button[aria-label^="Align "]') as HTMLButtonElement;
    act(() => { alignBtn.click(); });
    expect(document.body.querySelectorAll('[role="menuitemradio"]').length).toBe(7);
    expect(document.body.textContent).not.toContain('Justification…');

    // Switch to justify-left -> "Justification…" appears inside the Align popover footer, NOT on toolbar
    const justDoc = {
      ...doc,
      layers: doc.layers.map((l) => (l.id === layer.id ? { ...l, align: 'justify-left' as const } : l)),
    };
    act(() => { root.render(<TextQuickBar sessionId={sid} doc={justDoc} />); });
    expect(host.textContent).not.toContain('Justification…');
    expect(document.body.textContent).toContain('Justification…');

    const justBtn = [...document.body.querySelectorAll('button')].find((b) => b.textContent?.includes('Justification…')) as HTMLButtonElement;
    act(() => { justBtn.click(); });
    expect(document.body.querySelector('input[aria-label="Word spacing max (%)"]')).toBeTruthy();
    expect(document.body.querySelector('input[aria-label="Auto leading (%)"]')).toBeNull();
    act(() => { root.unmount(); });
  });

  it('supports typing multi-digit max without clobbering siblings, true Escape revert, and single undo step', () => {
    const sid = 'sess-just-hist';
    const layer = newTextLayer('T', 'Sample text', { x: 20, y: 20, width: 200 }, { align: 'justify-left' });
    let doc = createDoc('Hist Doc', 400, 400, '#ffffff');
    doc = { ...insertLayer(doc, layer, 'top'), activeLayerId: layer.id };
    useStore.setState({
      activeSessionId: sid,
      sessions: { [sid]: { id: sid, title: 'S', messages: [], docs: [doc], activeDocId: doc.id } } as never,
    });

    const getDoc = () => useStore.getState().sessions[sid].docs[0];
    const root = createRoot(host);
    const rerender = () => act(() => { root.render(<TextQuickBar sessionId={sid} doc={getDoc()} />); });
    rerender();

    act(() => { (host.querySelector('button[aria-label^="Align "]') as HTMLButtonElement).click(); });
    act(() => {
      ([...document.body.querySelectorAll('button')].find((b) => b.textContent?.includes('Justification…')) as HTMLButtonElement).click();
    });

    const beforeUndo = historyDepth(doc.id).undo;
    const maxInput = document.body.querySelector('input[aria-label="Word spacing max (%)"]') as HTMLInputElement;
    const minInput = document.body.querySelector('input[aria-label="Word spacing min (%)"]') as HTMLInputElement;

    // Focus, type "1", "15", "150" -> min stays 80, draft is NOT clobbered!
    act(() => { maxInput.focus(); });
    act(() => { setNativeValue(maxInput, '1'); });
    rerender();
    expect(minInput.value).toBe('80');
    act(() => { setNativeValue(maxInput, '15'); });
    act(() => { setNativeValue(maxInput, '150'); });
    rerender();
    expect(minInput.value).toBe('80');
    act(() => { maxInput.blur(); });
    rerender();

    // Exactly ONE undo snapshot was created for the entire typing gesture!
    expect(historyDepth(doc.id).undo).toBe(beforeUndo + 1);
    const updatedLayer = getDoc().layers[0];
    expect(updatedLayer.type === 'text' && updatedLayer.justification?.wordSpacing).toEqual([80, 100, 150]);

    // Escape reverts without adding any undo step
    act(() => { maxInput.focus(); });
    act(() => { setNativeValue(maxInput, '200'); });
    act(() => { maxInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    rerender();
    expect(historyDepth(doc.id).undo).toBe(beforeUndo + 1);
    const revertedLayer = getDoc().layers[0];
    expect(revertedLayer.type === 'text' && revertedLayer.justification?.wordSpacing).toEqual([80, 100, 150]);

    // Single undo restores default (undefined)
    const undone = undo(getDoc());
    expect(undone && undone.layers[0].type === 'text' && undone.layers[0].justification).toBeUndefined();

    // Typing "1" (inverted mid-typing) never persists an inverted triple to the doc,
    // and 150 -> 160 -> 150 then blur adds 0 undo steps.
    const baseDepth = historyDepth(doc.id).undo;
    act(() => { maxInput.focus(); });
    act(() => { setNativeValue(maxInput, '1'); });
    rerender();
    const midLayer = getDoc().layers[0];
    expect(midLayer.type === 'text' && midLayer.justification?.wordSpacing).toEqual([80, 100, 150]);
    act(() => { setNativeValue(maxInput, '160'); });
    act(() => { setNativeValue(maxInput, '150'); });
    act(() => { maxInput.blur(); });
    rerender();
    expect(historyDepth(doc.id).undo).toBe(baseDepth);
    act(() => { root.unmount(); });
  });

  it('shows Paragraph (pt) collapsed by default when unmodified and only for text layers', () => {
    const sid = 'sess-para-ui';
    const textLayer = newTextLayer('T', 'Hello', { x: 10, y: 10, width: 200 }, { align: 'left' });
    let doc = createDoc('Para Doc', 400, 400, '#ffffff');
    doc = { ...insertLayer(doc, textLayer, 'top'), activeLayerId: textLayer.id };

    const root = createRoot(host);
    act(() => { root.render(<PropertiesModule sessionId={sid} doc={doc} />); });
    expect(host.textContent).toContain('Paragraph (pt)');
    // Collapsed by default
    expect(host.querySelector('input[aria-label="Left indent (pt)"]')).toBeNull();

    // Expand -> input appears
    const toggle = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Paragraph (pt)')) as HTMLButtonElement;
    act(() => { toggle.click(); });
    expect(host.querySelector('input[aria-label="Left indent (pt)"]')).toBeTruthy();

    // No active layer -> Paragraph absent
    act(() => { root.render(<PropertiesModule sessionId={sid} doc={{ ...doc, activeLayerId: null }} />); });
    expect(host.textContent).not.toContain('Paragraph (pt)');
    act(() => { root.unmount(); });
  });
});
