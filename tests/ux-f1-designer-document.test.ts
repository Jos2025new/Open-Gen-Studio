// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
vi.mock('../src/lib/idb', () => ({ stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined }, cacheDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined }, getAssetBlob: async () => undefined, putAssetBlob: async () => undefined }));
import { DocumentMenu } from '../src/components/designer/DocumentMenu';
import { newSession, setUi, useStore } from '../src/store/store';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

it.each([['px', '192', '96', 192, 96], ['mm', '25.4', '50.8', 96, 192], ['in', '2', '1', 192, 96]])('creates custom dimensions in %s', (unit, w, h, expectedW, expectedH) => {
  const sid = newSession();
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
  try {
    act(() => root.render(createElement(DocumentMenu, { sessionId: sid, doc: undefined, busy: false, setBusy: () => undefined })));
    act(() => (host.querySelector('[aria-label="Document menu"]') as HTMLButtonElement).click());
    act(() => (document.querySelector('.designer-new-document') as HTMLButtonElement).click());
    const advTab = [...document.querySelectorAll('.new-doc-mode-tab')].find((b) => b.textContent?.trim() === 'Advance') as HTMLButtonElement;
    act(() => advTab.click());
    const dpiInput = document.querySelector('[aria-label="Document DPI"]') as HTMLInputElement;
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(dpiInput, '96'); dpiInput.dispatchEvent(new Event('input', { bubbles: true })); });
    act(() => (document.querySelector('[aria-label="New document unit"]') as HTMLButtonElement).click());
    act(() => (document.querySelector(`.new-doc-opt-pop [role="option"][data-value="${unit}"]`) as HTMLButtonElement).click());
    for (const [label, value] of [['width', w], ['height', h]]) {
      const input = document.querySelector(`[aria-label="New document ${label}"]`) as HTMLInputElement;
      act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); });
    }
    act(() => (document.querySelector('.new-doc-dialog button[type="submit"]') as HTMLButtonElement).click());
    const doc = useStore.getState().sessions[sid].docs.at(-1)!;
    expect([doc.width, doc.height]).toEqual([expectedW, expectedH]);
  } finally { act(() => root.unmount()); host.remove(); }
});

it('starts a new document with the Edit/Select (move) tool', () => {
  const sid = newSession(); setUi({ tool: 'hand' });
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
  try {
    act(() => root.render(createElement(DocumentMenu, { sessionId: sid, doc: undefined, busy: false, setBusy: () => undefined })));
    act(() => (host.querySelector('[aria-label="Document menu"]') as HTMLButtonElement).click());
    act(() => (document.querySelector('.designer-new-document') as HTMLButtonElement).click());
    act(() => (document.querySelector('.new-doc-dialog button[type="submit"]') as HTMLButtonElement).click());
    expect(useStore.getState().sessions[sid].docs).toHaveLength(1);
    expect(useStore.getState().ui.tool).toBe('move');
  } finally { act(() => root.unmount()); host.remove(); }
});
