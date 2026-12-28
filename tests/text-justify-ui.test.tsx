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

describe('TextQuickBar & PropertiesModule — justification & paragraph UI', () => {
  it('shows all 7 alignment options and displays Justificación… only in justify modes', () => {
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

    // Hidden when align === 'left'
    expect(host.textContent).not.toContain('Justificación…');

    // Open align popover -> 7 menuitemradio options
    const alignBtn = host.querySelector('button[aria-label^="Align "]') as HTMLButtonElement;
    expect(alignBtn).toBeTruthy();
    act(() => { alignBtn.click(); });
    const opts = document.body.querySelectorAll('[role="menuitemradio"]');
    expect(opts.length).toBe(7);

    // Re-render with justify-left -> "Justificación…" link appears
    const justDoc = {
      ...doc,
      layers: doc.layers.map((l) => (l.id === layer.id ? { ...l, align: 'justify-left' as const } : l)),
    };
    act(() => { root.render(<TextQuickBar sessionId={sid} doc={justDoc} />); });
    expect(host.textContent).toContain('Justificación…');

    // Open Justificación… popover and verify compact Illustrator controls exist
    const justBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Justificación…')) as HTMLButtonElement;
    act(() => { justBtn.click(); });
    expect(document.body.querySelector('input[aria-label="Espacio entre palabras máximo (%)"]')).toBeTruthy();
    expect(document.body.querySelector('input[aria-label="Espacio entre letras máximo (%)"]')).toBeTruthy();
    expect(document.body.querySelector('input[aria-label="Escala de glifo máxima (%)"]')).toBeTruthy();
    expect(document.body.querySelector('input[aria-label="Interlineado automático (%)"]')).toBeTruthy();
    expect(document.body.querySelector('[aria-label="Justificación de palabra única"]')).toBeTruthy();
    act(() => { root.unmount(); });
  });

  it('shows Párrafo section in PropertiesModule only when a text layer is selected', () => {
    const sid = 'sess-para-ui';
    const textLayer = newTextLayer('T', 'Hello', { x: 10, y: 10, width: 200 }, { align: 'left' });
    let doc = createDoc('Para Doc', 400, 400, '#ffffff');
    doc = { ...insertLayer(doc, textLayer, 'top'), activeLayerId: textLayer.id };

    const root = createRoot(host);
    act(() => { root.render(<PropertiesModule sessionId={sid} doc={doc} />); });
    expect(host.textContent).toContain('Párrafo');
    expect(host.querySelector('input[aria-label="Sangría izquierda (pt)"]')).toBeTruthy();

    // No active layer -> Párrafo absent
    const emptyDoc = { ...doc, activeLayerId: null };
    act(() => { root.render(<PropertiesModule sessionId={sid} doc={emptyDoc} />); });
    expect(host.textContent).not.toContain('Párrafo');
    act(() => { root.unmount(); });
  });
});
