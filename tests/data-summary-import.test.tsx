// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { DataSummary } from '../src/components/shell/DataSummary';
import * as importZipMod from '../src/lib/importZip';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('DataSummary Import ZIP UI', () => {
  it('renders Import ZIP next to export, requires Popover confirmation, and imports on confirm', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/x/store/ping') return new Response('ok', { status: 200 });
      if (url === '/x/store/info') return new Response(JSON.stringify({ path: '/tmp/ogs-data', parts: { 'ogs.sqlite': { files: 1, bytes: 2048 } } }), { status: 200 });
      return new Response('', { status: 404 });
    }));
    const importSpy = vi.spyOn(importZipMod, 'importDataZip').mockResolvedValue({ ok: true, backup: 'data.bak-1', files: ['ogs.sqlite'], format: 'sqlite' });

    await act(async () => {
      root.render(createElement(DataSummary));
    });
    // Flush diskAvailable + /x/store/info promises
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });

    const buttons = [...host.querySelectorAll('button')];
    expect(buttons.some((b) => b.textContent?.includes('Download all as ZIP'))).toBe(true);
    expect(buttons.some((b) => b.textContent?.includes('Import ZIP'))).toBe(true);

    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File([new Uint8Array([80, 75, 5, 6])], 'backup-2026.zip', { type: 'application/zip' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });

    // Confirmation popover is rendered in document.body portal
    const dialog = document.body.querySelector('[aria-label="Confirm import"]')!;
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain('backup-2026.zip');
    expect(dialog.textContent).toContain('dated backup');
    expect(importSpy).not.toHaveBeenCalled();

    // Cancel closes without calling importDataZip
    const cancelBtn = [...dialog.querySelectorAll('button')].find((b) => b.textContent?.includes('Cancel'))!;
    await act(async () => cancelBtn.click());
    expect(document.body.querySelector('[aria-label="Confirm import"]')).toBeNull();
    expect(importSpy).not.toHaveBeenCalled();

    // Pick again and confirm
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const dialog2 = document.body.querySelector('[aria-label="Confirm import"]')!;
    const confirmBtn = [...dialog2.querySelectorAll('button')].find((b) => b.textContent?.includes('Replace and reload'))!;
    await act(async () => confirmBtn.click());
    expect(importSpy).toHaveBeenCalledTimes(1);
    expect(importSpy).toHaveBeenCalledWith(file);
  });
});
