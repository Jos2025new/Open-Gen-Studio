// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { BrushSettings } from '../src/components/designer/BrushSettings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

let root: Root | undefined;
let host: HTMLDivElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

function renderSettings(props: { erase: boolean; compact?: boolean; card?: boolean }): HTMLElement {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  try {
    act(() => root!.render(createElement(BrushSettings, props)));
  } finally {
    spy.mockRestore();
  }
  return host;
}

function coreLabels(container: ParentNode): string[] {
  return [...container.querySelectorAll<HTMLElement>('input.opt-range[aria-label], button.opt-color[aria-label], button.opt-pick[aria-label]')]
    .map((el) => (el.getAttribute('aria-label') ?? '').split(' · ')[0])
    .filter((label) => label === 'Size' || label === 'Opacity' || label === 'Color' || label === 'Texture');
}

describe('BrushSettings core order (QW2)', () => {
  it('renders Size -> Opacity -> Color in compact mode', () => {
    const el = renderSettings({ erase: false, compact: true });
    expect(coreLabels(el)).toEqual(['Size', 'Opacity', 'Color']);
  });

  it('renders Size -> Opacity -> Color -> Texture in card mode', () => {
    const el = renderSettings({ erase: false, card: true });
    const row = el.querySelector('.brush-card-head .brush-row')!;
    expect(row).not.toBeNull();
    expect(coreLabels(row)).toEqual(['Size', 'Opacity', 'Color', 'Texture']);
  });

  it('renders Size -> Opacity -> Color -> Texture in default mode', () => {
    const el = renderSettings({ erase: false });
    const row = el.querySelector('.brush-row')!;
    expect(row).not.toBeNull();
    expect(coreLabels(row)).toEqual(['Size', 'Opacity', 'Color', 'Texture']);
  });

  it('omits Color in erase mode while keeping Size -> Opacity order', () => {
    const el = renderSettings({ erase: true, compact: true });
    expect(coreLabels(el)).toEqual(['Size', 'Opacity']);
  });
});
