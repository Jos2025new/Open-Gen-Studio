// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({ stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined }, cacheDb: { get: async () => undefined, set: async () => undefined }, getAssetBlob: async () => undefined, putAssetBlob: async () => undefined, peekAssetUrl: () => undefined, loadAssetUrl: async () => undefined }));
vi.mock('../src/components/ui/AssetMedia', () => ({ AssetMedia: ({ assetId }: { assetId: string }) => createElement('span', { 'data-asset': assetId }) }));
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { GalleryPanel } from '../src/components/gallery/GalleryPanel';
import { setUi, useStore } from '../src/store/store';
import type { Subject } from '../src/engine/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

let host: HTMLDivElement;
let root: Root;
const click = (el: Element | null) => act(() => (el as HTMLElement).click());
const items = () => [...document.querySelectorAll('[role="menuitem"]')];
const titles = () => [...host.querySelectorAll('.lib-tile .pc-info-title')].map((e) => e.textContent);

beforeEach(() => {
  localStorage.clear();
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  act(() => {
    useStore.setState({ assets: {}, generations: {}, library: [
      { id: 't1', name: 'Poster start', kind: 'moodboard', refAssetIds: [], template: true, versionId: 'v1' },
      { id: 't2', name: 'Thirds', kind: 'moodboard', refAssetIds: [], template: 'guides', versionId: 'v2' },
      { id: 'p1', name: 'Sunset', kind: 'design-system', refAssetIds: [], palette: true, versionId: 'v3', tokens: { c1: { type: 'color', value: '#ff8800' }, c2: { type: 'color', value: '#003366' } } },
    ] as Subject[] });
    setUi({ panelExpanded: true, lightbox: null });
  });
  act(() => root.render(createElement(GalleryPanel)));
});
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; });

describe('Library Templates and Palettes filters', () => {
  it('list the entries flagged template / palette; a palette shows its colors as the thumbnail', () => {
    click(host.querySelector('.pc-source'));
    expect(items().map((b) => b.textContent).slice(2, 4)).toEqual(['Templates2', 'Palettes1']);
    click(items().find((b) => b.textContent?.startsWith('Templates')) ?? null);
    expect(titles().sort()).toEqual(['Poster start', 'Thirds']);
    click(host.querySelector('.pc-source'));
    click(items().find((b) => b.textContent?.startsWith('Palettes')) ?? null);
    expect(titles()).toEqual(['Sunset']);
    expect(host.querySelectorAll('.lib-tile .glyph-swatches i')).toHaveLength(2);
  });
});
