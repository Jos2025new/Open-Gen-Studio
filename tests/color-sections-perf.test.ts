// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StoreApi, UseBoundStore } from 'zustand';

/* Speed: the color popover's «Document colors» are read once when it opens, never on each color drag step. */
const fx = vi.hoisted(() => ({ calls: 0 }));
const shapes = (fill: string) => Array.from({ length: 5000 }, (_, i) => ({ id: `s${i}`, type: 'rect', fill: i % 2 ? fill : `#${(i % 4096).toString(16).padStart(3, '0')}` }));
const mk = (fill: string) => ({ activeSessionId: 's', library: [], ui: {}, sessions: { s: { activeDocId: 'd', docs: [{ id: 'd', layers: [{ id: 'l', type: 'vector', shapes: shapes(fill) }] }] } } });
const store = vi.hoisted(() => ({ ref: null as unknown as UseBoundStore<StoreApi<Record<string, unknown>>> }));
vi.mock('../src/store/store', async () => {
  const { create: make } = await import('zustand');
  store.ref = make<Record<string, unknown>>(() => ({}));
  return { useStore: store.ref, setUi: vi.fn() };
});
vi.mock('../src/engine/design/palettes', () => ({
  allPalettes: () => [],
  documentColors: (doc?: { layers: Array<{ shapes: Array<{ fill: string }> }> }) => { fx.calls++; return doc ? [...new Set(doc.layers[0].shapes.map((s) => s.fill))] : []; },
}));

import { ColorSections, DOC_COLORS_SHOWN } from '../src/components/designer/ColorSections';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; fx.calls = 0; });

describe('Document colors in the color popover', () => {
  it('5000 shapes and a simulated color drag: documentColors runs at most once; at most 48 swatches before More…', () => {
    store.ref.setState(mk('#ff0000'));
    const host = document.createElement('div'); document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(createElement(ColorSections, { onPick: () => undefined })));
    for (let i = 0; i < 40; i++) act(() => store.ref.setState(mk(`#ff00${i.toString(16).padStart(2, '0')}`)));   // each pointer move recolors the doc
    expect(fx.calls).toBeLessThanOrEqual(1);
    expect(host.querySelectorAll('.swatch').length).toBeLessThanOrEqual(DOC_COLORS_SHOWN);
    expect(host.textContent).toContain('More…');
    act(() => root.unmount());
  });
});
