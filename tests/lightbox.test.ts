// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { blobs } = vi.hoisted(() => ({ blobs: new Map<string, Blob>() }));

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async (id: string) => blobs.get(id),
  putAssetBlob: async (id: string, b: Blob) => {
    blobs.set(id, b);
    return `blob:${id}`;
  },
  deleteAssetBlobs: async (ids: string[]) => ids.forEach((id) => blobs.delete(id)),
  peekAssetUrl: (id: string) => (blobs.has(id) ? `blob:${id}` : undefined),
  loadAssetUrl: async (id: string) => (blobs.has(id) ? `blob:${id}` : null),
}));

vi.mock('../src/engine/design/actions', async (original) => ({
  ...(await original<typeof import('../src/engine/design/actions')>()),
  openAssetInDesigner: vi.fn(async () => {
    setUi({ workspace: 'designer', home: false, space: undefined, panel: null });
  }),
}));

import { Lightbox } from '../src/components/assets/Lightbox';
import { useViewer3d } from '../src/components/assets/viewer3d';
import type { Asset, Generation } from '../src/engine/types';
import { setUi, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
afterAll(() => vi.unstubAllGlobals());

describe('Lightbox viewer layout, floating info panel and bottom dock', () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    blobs.clear();
    useViewer3d.setState({ el: null });
    const sessionId = useStore.getState().activeSessionId;
    blobs.set('img1', new Blob(['img1'], { type: 'image/png' }));
    blobs.set('mdl1', new Blob(['glb'], { type: 'model/gltf-binary' }));
    const gen: Generation = {
      id: 'gen1',
      sessionId,
      createdAt: 100,
      kind: 'image',
      prompt: 'A quiet studio portrait',
      modelRef: 'local/img',
      modelName: 'Local Image',
      provider: 'local',
      origin: 'composer',
      status: 'done',
      assetIds: ['img1'],
      inputs: { refs: [] },
      settings: { aspect: '1:1', resolution: '1K', count: 1, advanced: {} },
      estimate: { usd: 0, approximate: false },
    };
    const img: Asset = {
      id: 'img1',
      kind: 'image',
      mime: 'image/png',
      width: 512,
      height: 512,
      sessionId,
      generationId: 'gen1',
      origin: 'generated',
      createdAt: 100,
      stored: true,
      favorite: false,
    };
    const mdl: Asset = {
      id: 'mdl1',
      kind: 'model3d',
      mime: 'model/gltf-binary',
      width: 512,
      height: 512,
      sessionId,
      origin: 'generated',
      createdAt: 110,
      stored: true,
      favorite: false,
    };
    useStore.setState((st) => ({
      generations: { ...st.generations, gen1: gen },
      assets: { ...st.assets, img1: img, mdl1: mdl },
      ui: { ...st.ui, lightbox: { assetIds: ['img1'], index: 0 }, lightboxInfo: false, sketch: null },
    }));

    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  const cleanup = () => {
    act(() => root.unmount());
    host.remove();
    setUi({ lightbox: null, lightboxInfo: false, sketch: null });
    useViewer3d.setState({ el: null });
  };

  it('removes .lb-side, keeps top-right floating cluster in order, and toggles floating info panel remembered across reopens', () => {
    act(() => {
      root.render(createElement(Lightbox));
    });

    // 1. No fixed right side panel (.lb-side)
    expect(host.querySelector('.lb-side')).toBeNull();
    expect(host.querySelector('.lb-stage')).toBeTruthy();

    // 2. Top-left has Close (Esc) and top-right cluster keeps Edit photo (for images) + 5 action icons in exact order
    const topLeft = host.querySelector('.lb-top-left')!;
    expect(topLeft).toBeTruthy();
    const topCluster = host.querySelector('.lb-top-actions')!;
    expect(topCluster).toBeTruthy();
    const topLabels = [...topCluster.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim());
    expect(topLabels).toEqual(['Edit photo', 'Download', 'Favorite', 'Attach to prompt', 'Send to', 'Info']);

    // Closed by default
    expect(host.querySelector('.lb-info-panel')).toBeNull();
    const infoBtn = topCluster.querySelector<HTMLButtonElement>('[aria-label="Info"]')!;
    expect(infoBtn.getAttribute('aria-pressed')).toBe('false');

    // Toggle open -> floating details panel anchored top-right with GenerationInfo and Details already expanded
    act(() => infoBtn.click());
    const panel = host.querySelector<HTMLElement>('.lb-info-panel')!;
    expect(panel).toBeTruthy();
    expect(panel.textContent).toContain('A quiet studio portrait');
    const detailsFold = [...panel.querySelectorAll<HTMLButtonElement>('button.info-fold')].find((b) => b.textContent?.includes('Details'))!;
    expect(detailsFold.getAttribute('aria-expanded')).toBe('true');
    expect(panel.querySelector('.info-rows')?.textContent).toContain('Local Image');
    expect(infoBtn.getAttribute('aria-pressed')).toBe('true');
    expect(useStore.getState().ui.lightboxInfo).toBe(true);

    // Close and reopen viewer -> remembers open state for the session
    const closeBtn = topLeft.querySelector<HTMLButtonElement>('[aria-label="Close (Esc)"]')!;
    act(() => closeBtn.click());
    expect(host.querySelector('[role="dialog"][aria-label="Viewer"]')).toBeNull();

    act(() => setUi({ lightbox: { assetIds: ['img1'], index: 0 } }));
    expect(host.querySelector('.lb-info-panel')).toBeTruthy();

    // Toggle closed -> remembers closed state too
    act(() => host.querySelector<HTMLButtonElement>('.lb-top-actions [aria-label="Info"]')!.click());
    expect(host.querySelector('.lb-info-panel')).toBeNull();
    expect(useStore.getState().ui.lightboxInfo).toBe(false);

    cleanup();
  });

  it('shows Viewer3DControls inside the floating info panel for 3D assets when Info is open', () => {
    act(() => {
      setUi({ lightbox: { assetIds: ['mdl1'], index: 0 }, lightboxInfo: true });
      useViewer3d.setState({ el: document.createElement('div') as never });
      root.render(createElement(Lightbox));
    });

    const panel = host.querySelector<HTMLElement>('.lb-info-panel')!;
    expect(panel).toBeTruthy();
    expect(panel.querySelector('.v3d')).toBeTruthy();
    expect(panel.textContent).toContain('3D controls');

    cleanup();
  });

  it('opens Designer and focuses Properties/Develop when clicking Edit photo on an image asset', async () => {
    const focused: string[] = [];
    const onFocus = (e: Event) => focused.push(String((e as CustomEvent).detail));
    window.addEventListener('ogs:panel-focus-module', onFocus);
    try {
      act(() => {
        root.render(createElement(Lightbox));
      });
      const editPhotoBtn = [...host.querySelectorAll<HTMLButtonElement>('.lb-top-actions button')].find(
        (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === 'Edit photo',
      )!;
      expect(editPhotoBtn).toBeTruthy();
      await act(async () => {
        editPhotoBtn.click();
        await Promise.resolve();
        await Promise.resolve();
      });
      const ui = useStore.getState().ui;
      expect(ui.lightbox).toBeNull();
      expect(ui.workspace).toBe('designer');
      expect(focused).toContain('props');
    } finally {
      window.removeEventListener('ogs:panel-focus-module', onFocus);
      cleanup();
    }
  });

  it('renders one bottom dock row of plain group tabs, swaps it for a back arrow plus ops, opens op form with price, and filters by asset kind', () => {
    act(() => {
      root.render(createElement(Lightbox));
    });

    // One row only: the dock is the single .asset-actions row, groups are plain tabs.
    const dock = () => host.querySelector<HTMLElement>('.lb-dock .asset-actions')!;
    const groupBtn = (label: string) => [...dock().querySelectorAll<HTMLButtonElement>(':scope > button')].find((b) => b.textContent === label)!;
    const dockButtons = [...dock().querySelectorAll<HTMLButtonElement>(':scope > button')];
    expect(dockButtons.map((b) => b.textContent || b.getAttribute('aria-label'))).toEqual([
      'Paint',
      'Edit',
      'Variations',
      'Convert',
      'Enhance',
      'More',
    ]);
    expect(dockButtons.slice(0, 5).every((b) => b.classList.contains('lb-tab'))).toBe(true);
    expect(host.querySelector('.lb-dock-back')).toBeNull();
    expect(host.querySelector('.lb-dock-sub')).toBeNull();

    // Tap Edit -> the same row becomes a back arrow plus Edit ops (no second row, no More)
    act(() => groupBtn('Edit').click());
    expect(host.querySelectorAll('.lb-dock .asset-actions')).toHaveLength(1);
    expect(host.querySelector('.lb-dock-back')).toBeTruthy();
    expect(dock().querySelector('[aria-label="More"]')).toBeNull();
    const subButtons = [...dock().querySelectorAll<HTMLButtonElement>('button.chip')].filter((b) => !b.classList.contains('lb-dock-back'));
    expect(subButtons.some((b) => b.textContent?.includes('Remove background'))).toBe(true);
    expect(subButtons.some((b) => b.textContent?.includes('Edit with prompt'))).toBe(true);

    // Tap an op -> opens its existing OpForm popover with SpendConfirm price
    const fxBtn = subButtons.find((b) => b.textContent?.includes('Filters & effects'))!;
    fxBtn.getBoundingClientRect = () => ({ left: 100, top: 200, right: 200, bottom: 230, width: 100, height: 30, x: 100, y: 200, toJSON() {} });
    act(() => fxBtn.click());
    const opDialog = document.querySelector<HTMLElement>('[role="dialog"][aria-label="Filters & effects"]')!;
    expect(opDialog).toBeTruthy();
    expect(opDialog.querySelector('.spend')).toBeTruthy();
    expect(opDialog.querySelector('.cost-tag')).toBeTruthy();

    // Back arrow -> the groups come back in the same row
    act(() => host.querySelector<HTMLButtonElement>('.lb-dock-back')!.click());
    expect(host.querySelector('.lb-dock-back')).toBeNull();
    expect(groupBtn('Edit')).toBeTruthy();

    const moreBtn = dock().querySelector<HTMLButtonElement>('[aria-label="More"]')!;
    // Open More -> Paint is NOT hidden in More, while Edit region / Remove object stays
    moreBtn.getBoundingClientRect = () => ({ left: 100, top: 100, right: 130, bottom: 130, width: 30, height: 30, x: 100, y: 100, toJSON() {} });
    act(() => moreBtn.click());

    const menuItems = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"][aria-label="Operations"] button')];
    expect(menuItems.some((b) => b.textContent === 'Paint' || /Paint \/ Edit image/i.test(b.textContent ?? ''))).toBe(false);
    expect(menuItems.some((b) => b.textContent?.includes('Edit region / Remove object'))).toBe(true);

    // Clicking Paint directly opens SketchEditor in paint mode
    act(() => groupBtn('Paint').click());
    expect(useStore.getState().ui.sketch).toEqual({ assetId: 'img1', mode: 'paint' });

    // Audio asset shows only groups that have audio ops (Convert)
    const sessionId = useStore.getState().activeSessionId;
    blobs.set('aud1', new Blob(['aud'], { type: 'audio/mpeg' }));
    act(() => {
      useStore.setState((st) => ({
        assets: {
          ...st.assets,
          aud1: { id: 'aud1', kind: 'audio', mime: 'audio/mpeg', width: 0, height: 0, duration: 5, sessionId, origin: 'upload', createdAt: 120, stored: true, favorite: false },
        },
        ui: { ...st.ui, sketch: null, lightbox: { assetIds: ['aud1'], index: 0 } },
      }));
    });
    const audioButtons = [...host.querySelectorAll<HTMLButtonElement>('.lb-dock .asset-actions > button')].map((b) => b.textContent || b.getAttribute('aria-label'));
    expect(audioButtons).toEqual(['Convert']);

    cleanup();
  });

  it('fills the viewer frame with contain scaling up to available stage space', () => {
    const css = readFileSync('src/styles/shell-panels.css', 'utf8');
    expect(css).toMatch(/\.lb-frame\s*\{[^}]*width:\s*100%;[^}]*height:\s*100%;/);
    expect(css).toMatch(/\.lb-frame\s*>\s*\.lb-media\s*\{[^}]*width:\s*100%;[^}]*height:\s*100%;[^}]*object-fit:\s*contain;/);

    // 1280x640 stage minus padding (3.75rem=60px top, 5.75rem=92px bottom, 4rem=64px left/right) => 1152x488 available.
    // An 800x600 (4:3) image contained in 1152x488 renders at ~650.7x488 (> 400x300).
    const availW = 1280 - 2 * 64;
    const availH = 640 - 60 - 92;
    const scale = Math.min(availW / 800, availH / 600);
    expect(Math.round(800 * scale)).toBeGreaterThan(400);
    expect(Math.round(600 * scale)).toBeGreaterThan(300);

    act(() => {
      root.render(createElement(Lightbox));
    });
    const media = host.querySelector<HTMLElement>('.lb-frame > .lb-media');
    expect(media).toBeTruthy();

    cleanup();
  });

  it('shows undo, redo and floating history panel in top-right cluster only when asset has >1 version', async () => {
    const flush = () => new Promise<void>((r) => setTimeout(r, 0));
    const sessionId = useStore.getState().activeSessionId;
    blobs.set('rev0', new Blob(['v0-orig'], { type: 'image/png' }));
    blobs.set('rev1', new Blob(['v1-paint'], { type: 'image/png' }));
    blobs.set('rev2', new Blob(['v2-paint'], { type: 'image/png' }));
    blobs.set('img1', new Blob(['v2-paint'], { type: 'image/png' }));

    act(() => {
      useStore.setState((st) => ({
        assets: {
          ...st.assets,
          img1: {
            ...st.assets.img1,
            sessionId,
            revisionIndex: 2,
            revisions: [
              { assetId: 'rev0', width: 512, height: 512, mime: 'image/png', createdAt: 1000, label: 'Original' },
              { assetId: 'rev1', width: 512, height: 512, mime: 'image/png', createdAt: 2000, label: 'Pintura' },
              { assetId: 'rev2', width: 512, height: 512, mime: 'image/png', createdAt: 3000, label: 'Pintura 2' },
            ],
          },
        },
      }));
      root.render(createElement(Lightbox));
    });

    const leftLabels = [...host.querySelectorAll<HTMLButtonElement>('.lb-top-left button')].map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim());
    expect(leftLabels).toEqual(['Close (Esc)', 'Undo version', 'Redo version', 'Version history']);
    const topLabels = [...host.querySelectorAll<HTMLButtonElement>('.lb-top-actions button')].map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim());
    expect(topLabels).toEqual(['Edit photo', 'Download', 'Favorite', 'Attach to prompt', 'Send to', 'Info']);

    const undoBtn = host.querySelector<HTMLButtonElement>('[aria-label="Undo version"]')!;
    const redoBtn = host.querySelector<HTMLButtonElement>('[aria-label="Redo version"]')!;
    const histBtn = host.querySelector<HTMLButtonElement>('[aria-label="Version history"]')!;
    expect(undoBtn.disabled).toBe(false);
    expect(redoBtn.disabled).toBe(true);

    // Undo moves pointer back to v1 and enables Redo
    await act(async () => {
      undoBtn.click();
      await flush();
    });
    expect(useStore.getState().assets.img1.revisionIndex).toBe(1);
    expect(await blobs.get('img1')?.text()).toBe('v1-paint');
    expect(redoBtn.disabled).toBe(false);

    // Redo moves pointer forward to v2
    await act(async () => {
      redoBtn.click();
      await flush();
    });
    expect(useStore.getState().assets.img1.revisionIndex).toBe(2);
    expect(await blobs.get('img1')?.text()).toBe('v2-paint');

    // Open History floating panel -> newest first, thumbnails, time, labels, current marked
    act(() => histBtn.click());
    await act(async () => {
      await flush();
    });
    const histPanel = host.querySelector<HTMLElement>('.lb-history-panel')!;
    expect(histPanel).toBeTruthy();
    const items = [...histPanel.querySelectorAll<HTMLButtonElement>('.lb-history-item')];
    expect(items).toHaveLength(3);
    expect(items.map((el) => el.querySelector('.lb-history-label')?.textContent)).toEqual(['Pintura 2', 'Pintura', 'Original']);
    expect(items[0].getAttribute('aria-current')).toBe('true');
    expect(items[0].textContent).toContain('Current');
    expect(items[0].querySelector('.lb-history-thumb img')).toBeTruthy();
    expect(items[0].querySelector('.lb-history-time')?.textContent).toBeTruthy();

    // Click an older version (Pintura, index 1) -> jumps to it
    await act(async () => {
      items[1].click();
      await flush();
    });
    expect(useStore.getState().assets.img1.revisionIndex).toBe(1);
    expect(await blobs.get('img1')?.text()).toBe('v1-paint');
    expect(items[1].getAttribute('aria-current')).toBe('true');

    // Click «Revert to original» at bottom of list -> jumps to Original (0), redo still works
    const origBtn = [...histPanel.querySelectorAll<HTMLButtonElement>('.lb-history-foot button')].find((b) => b.textContent?.includes('Revert to original'))!;
    expect(origBtn).toBeTruthy();
    await act(async () => {
      origBtn.click();
      await flush();
    });
    expect(useStore.getState().assets.img1.revisionIndex).toBe(0);
    expect(await blobs.get('img1')?.text()).toBe('v0-orig');
    expect(redoBtn.disabled).toBe(false);

    cleanup();
  });

  it('toggles a vertical thumbnail strip from the counter, ordered newest-first, and jumps to clicked items', () => {
    const sessionId = useStore.getState().activeSessionId;
    blobs.set('img2', new Blob(['img2'], { type: 'image/png' }));
    act(() => {
      useStore.setState((st) => ({
        assets: {
          ...st.assets,
          img2: { id: 'img2', kind: 'image', mime: 'image/png', width: 512, height: 512, sessionId, origin: 'generated', createdAt: 999, stored: true, favorite: false },
        },
        ui: { ...st.ui, lightbox: { assetIds: ['img1', 'img2'], index: 0 } },
      }));
      root.render(createElement(Lightbox));
    });

    const counter = host.querySelector<HTMLButtonElement>('.lb-count-btn')!;
    expect(counter).toBeTruthy();
    expect(counter.getAttribute('aria-expanded')).toBe('false');
    expect(host.querySelector('.lb-strip')).toBeNull();

    act(() => counter.click());
    expect(counter.getAttribute('aria-expanded')).toBe('true');
    const items = [...host.querySelectorAll<HTMLButtonElement>('.lb-strip-item')];
    expect(items).toHaveLength(2);
    // img2 has createdAt=999 > img1 createdAt=100, so item 2 appears first (top)
    expect(items[0].getAttribute('aria-label')).toBe('View item 2 of 2');
    expect(items[1].getAttribute('aria-label')).toBe('View item 1 of 2');

    act(() => items[0].click());
    expect(useStore.getState().ui.lightbox?.index).toBe(1);

    cleanup();
  });

  it('handles non-image media in the vertical strip without broken img tags and hides counter for single items', () => {
    const sessionId = useStore.getState().activeSessionId;
    act(() => {
      useStore.setState((st) => ({
        assets: {
          ...st.assets,
          vid1: { id: 'vid1', kind: 'video', mime: 'video/mp4', width: 512, height: 512, sessionId, origin: 'generated', createdAt: 1200, stored: true, favorite: false },
        },
        ui: { ...st.ui, lightbox: { assetIds: ['img1'], index: 0 } },
      }));
      root.render(createElement(Lightbox));
    });
    expect(host.querySelector('.lb-count-btn')).toBeNull();

    act(() => {
      useStore.setState((st) => ({ ui: { ...st.ui, lightbox: { assetIds: ['img1', 'vid1'], index: 0 } } }));
    });
    act(() => host.querySelector<HTMLButtonElement>('.lb-count-btn')!.click());
    const stripItems = [...host.querySelectorAll<HTMLButtonElement>('.lb-strip-item')];
    expect(stripItems).toHaveLength(2);
    // vid1 is newest (top) and uses KindBackdrop instead of a broken <img>
    expect(stripItems[0].querySelector('img')).toBeNull();
    expect(stripItems[0].querySelector('.kind-backdrop')).not.toBeNull();

    cleanup();
  });
});
