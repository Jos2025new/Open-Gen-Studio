// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
vi.mock('../src/lib/idb', () => ({ stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined }, cacheDb: { get: async () => undefined, set: async () => undefined } }));
vi.mock('../src/engine/color/lcmsEngine', () => ({}));
vi.mock('../src/engine/color/proofEngine', () => ({}));
import { Sidebar } from '../src/components/shell/Sidebar';
import { OPS } from '../src/engine/ops';
import { ToolDock } from '../src/components/designer/ToolDock';
import { InlineColor } from '../src/components/designer/InlineControls';
import { createDoc } from '../src/engine/design/doc';
import { setUi, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const initialUi = useStore.getState().ui;
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); useStore.setState({ ui: initialUi }); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('prevents a touch drag from selecting Pan but allows the next tap', () => {
  setUi({ tool: 'move' });
  act(() => root.render(createElement(ToolDock, { sessionId: 'test', doc: createDoc('Dock', 100, 100) })));
  const pan = host.querySelector<HTMLButtonElement>('[aria-label="Pan"]')!;
  expect(pan).toBeTruthy();
  function pointer(type: string, x: number) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperties(event, { pointerType: { value: 'touch' }, clientX: { value: x }, clientY: { value: 0 } });
    pan.dispatchEvent(event);
  }
  act(() => { pointer('pointerdown', 0); pointer('pointermove', 30); pan.click(); });
  expect(useStore.getState().ui.tool).toBe('move');
  act(() => { pointer('pointerdown', 30); pan.click(); });
  expect(useStore.getState().ui.tool).toBe('hand');
});

it('closes the color picker through its Done control', () => {
  act(() => root.render(createElement(InlineColor, { label: 'Fill', value: '#ff0000', onChange: () => {} })));
  const toggle = host.querySelector<HTMLButtonElement>('[aria-label^="Fill ·"]')!;
  act(() => toggle.click());
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  const done = document.querySelector<HTMLButtonElement>('[aria-label="Close Fill color picker"]')!;
  expect(done).toBeTruthy();
  act(() => done.click());
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
});


it('folds the sidebar on a narrow screen without changing the saved desktop preference', () => {
  localStorage.setItem('ogs:sidebar-folded', 'false');
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  act(() => root.render(createElement(Sidebar)));
  expect(host.querySelector('.sidebar.is-folded')).toBeTruthy();
  expect(document.documentElement.classList.contains('sidebar-folded')).toBe(true);
  act(() => host.querySelector<HTMLButtonElement>('[aria-label="Pin panel"]')!.click());
  expect(host.querySelector('.sidebar.is-folded')).toBeNull();
  expect(localStorage.getItem('ogs:sidebar-folded')).toBe('false');
});

it('names the prompt-based video edit operation accurately', () => {
  expect(OPS.video_edit.label).toBe('Edit video by prompt');
  expect(OPS.video_edit.description).toContain('Describe a change');
});
