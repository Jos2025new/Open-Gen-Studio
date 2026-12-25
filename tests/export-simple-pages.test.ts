// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const download = vi.hoisted(() => ({
  preview: vi.fn(async () => new Blob(['png'], { type: 'image/png' })),
  prepare: vi.fn(async (_doc: unknown, _settings: unknown, _target: unknown, _signal: unknown, _onProgress: unknown, baseName?: string) => ({
    files: [{ name: `${baseName ?? 'design'}.jpg`, mime: 'image/jpeg', bytes: new Blob(['jpeg'], { type: 'image/jpeg' }) }],
    notices: [] as string[],
  })),
  deliver: vi.fn((file: { name: string }) => file.name),
}));
vi.mock('../src/engine/design/exportDesign', async (orig) => ({
  ...(await orig<typeof import('../src/engine/design/exportDesign')>()),
  prepareDesignExport: download.prepare,
  prepareDesignPreview: download.preview,
  deliverDesignExport: download.deliver,
}));
vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  loadAssetUrl: async () => undefined,
}));

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ExportPanel } from '../src/components/designer/ExportPanel';
import { useStore } from '../src/store/store';
import { newBlankDoc } from '../src/engine/design/actions';

let host: HTMLDivElement;
let root: Root;
let sid: string;

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  sid = useStore.getState().activeSessionId;
  const d = newBlankDoc(sid, { width: 1080, height: 1080, label: 'Deck' });
  useStore.setState((s) => ({
    sessions: {
      ...s.sessions,
      [sid]: {
        ...s.sessions[sid],
        docs: s.sessions[sid].docs.map((doc) => doc.id === d.id
          ? {
            ...doc,
            activePageId: 'page-1',
            pages: [{ id: 'page_2', name: 'Page 2', x: 1144, y: 0, width: 640, height: 480, background: '#112233' }],
            lastExport: { settings: { format: 'jpg', size: 'width', pixels: 1080, area: 'canvas', quality: 82, background: '#ff00aa', preset: 'instagram', fitInstagram: true } },
          }
          : doc),
        activeDocId: d.id,
      },
    },
  }));
  download.prepare.mockClear();
  download.deliver.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('Export Simple All pages parity', () => {
  it('routes every page through prepareDesignExport with custom filename, quality, background override and fitInstagram', async () => {
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:test', revokeObjectURL: () => undefined });
    const doc = useStore.getState().sessions[sid].docs[0];
    act(() => root.render(createElement(ExportPanel, { sessionId: sid, doc })));

    const clickBtn = (text: string, rootEl: ParentNode = host) => {
      const b = [...rootEl.querySelectorAll<HTMLButtonElement>('button')].find((el) => el.textContent?.includes(text))!;
      expect(b, text).toBeDefined();
      act(() => b.click());
    };

    const select = host.querySelector<HTMLSelectElement>('select[aria-label="Page to export"]')!;
    expect(select).not.toBeNull();
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'all');
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const nameInput = host.querySelector<HTMLInputElement>('input[aria-label="Name"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(nameInput, 'Promo Deck');
      nameInput.dispatchEvent(new Event('input', { bubbles: true }));
    });

    await act(async () => clickBtn('Export'));

    expect(download.prepare).toHaveBeenCalledTimes(2);
    const expectedSettings = expect.objectContaining({
      format: 'jpg',
      quality: 82,
      background: '#ff00aa',
      fitInstagram: true,
    });
    expect(download.prepare).toHaveBeenNthCalledWith(1, expect.objectContaining({ activePageId: 'page-1' }), expectedSettings, {}, expect.anything(), undefined, 'Promo Deck-Page-1');
    expect(download.prepare).toHaveBeenNthCalledWith(2, expect.objectContaining({ activePageId: 'page_2' }), expectedSettings, {}, expect.anything(), undefined, 'Promo Deck-Page-2');
    expect(download.deliver).toHaveBeenCalledWith(expect.objectContaining({ name: 'Promo-Deck-pages.zip' }));
  });
});
