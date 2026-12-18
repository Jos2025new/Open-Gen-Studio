// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined },
  cacheDb: { get: async () => undefined },
  blobDb: { set: async () => undefined },
}));

import { createElement } from 'react';
import { createDoc } from '../src/engine/design/doc';
import { DEFAULT_PANEL_LAYOUT, toggleFloatingTransform } from '../src/components/designer/panelModules';
import { designerKey } from '../src/components/designer/designerKeys';
import { ViewportDisplayMobileButton } from '../src/components/designer/ViewportDisplayBar';
import { STABILIZER_TOOLS, StabilizerControl } from '../src/components/designer/StabilizerControl';
import { ZoomPill } from '../src/components/designer/ZoomPill';
import { useStore } from '../src/store/store';

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(el: React.ReactNode) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(el);
  });
  return host;
}

beforeEach(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

afterEach(() => {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  if (host) {
    host.remove();
    host = null;
  }
  useStore.setState((s) => ({ ...s, ui: { ...s.ui, tool: 'move' } }));
});

describe('Blender viewport controls (Priorities 2, 3, 4)', () => {
  it('mobile ViewportDisplayMobileButton popover includes Snap toggle', () => {
    const el = mount(createElement(ViewportDisplayMobileButton));
    const trigger = el.querySelector('button[aria-label="Viewport display"]') as HTMLButtonElement;
    expect(trigger).toBeTruthy();

    act(() => {
      trigger.click();
    });

    const snapSwitch = document.body.querySelector('button[role="switch"][aria-label="Snap"]') as HTMLButtonElement;
    expect(snapSwitch).toBeTruthy();
    const before = snapSwitch.getAttribute('aria-checked');
    act(() => {
      snapSwitch.click();
    });
    expect(snapSwitch.getAttribute('aria-checked')).toBe(before === 'true' ? 'false' : 'true');
  });

  it('ZoomPill variant="corner" renders vertical Blender camera controls and toggles Pan tool', () => {
    const el = mount(createElement(ZoomPill, { docId: 'doc-1', variant: 'corner' }));
    expect(el.querySelector('button[aria-label="Zoom in"]')).toBeTruthy();
    expect(el.querySelector('button[aria-label="Zoom out"]')).toBeTruthy();
    expect(el.querySelector('button[aria-label="Fit page"]')).toBeTruthy();

    const handBtn = el.querySelector('button[aria-label="Pan tool"]') as HTMLButtonElement;
    expect(handBtn).toBeTruthy();
    expect(handBtn.getAttribute('aria-pressed')).toBe('false');

    act(() => {
      handBtn.click();
    });
    expect(useStore.getState().ui.tool).toBe('hand');
    expect(handBtn.getAttribute('aria-pressed')).toBe('true');

    act(() => {
      handBtn.click();
    });
    expect(useStore.getState().ui.tool).toBe('move');
  });

  it('N shortcut and toggleFloatingTransform toggle floating Transform module without mutating doc', () => {
    const doc = createDoc('N-Panel Doc', 400, 300);
    const beforeDoc = JSON.stringify(doc);

    let fired = 0;
    const onToggle = () => { fired++; };
    window.addEventListener('ogs:designer-toggle-n-panel', onToggle);

    const ev = new KeyboardEvent('keydown', { key: 'n', bubbles: true, cancelable: true });
    designerKey(ev, 'sess-1', doc);
    expect(fired).toBe(1);
    window.removeEventListener('ogs:designer-toggle-n-panel', onToggle);

    const opened = toggleFloatingTransform(DEFAULT_PANEL_LAYOUT, { w: 1440, h: 900 }, 280);
    expect(opened.floating.transform).toBeTruthy();
    expect(opened.openModules).toContain('transform');

    const closed = toggleFloatingTransform(opened, { w: 1440, h: 900 }, 280);
    expect(closed.floating.transform).toBeUndefined();
    expect(closed.openModules).not.toContain('transform');
    expect(JSON.stringify(doc)).toBe(beforeDoc);
  });

  it('toggleFloatingTransform respects panelSide: left and clamps narrow viewports to x >= 24', () => {
    const leftOpened = toggleFloatingTransform(
      { ...DEFAULT_PANEL_LAYOUT, panelSide: 'left' },
      { w: 1440, h: 900 },
      280,
    );
    // When panel is on the left, rightInset is 0 so x is anchored near the right edge (1440 - 290 - 16 = 1134)
    expect(leftOpened.floating.transform?.x).toBe(1134);

    const narrowOpened = toggleFloatingTransform(DEFAULT_PANEL_LAYOUT, { w: 400, h: 640 }, 280);
    expect(narrowOpened.floating.transform?.x).toBeGreaterThanOrEqual(24);
  });

  it('N shortcut ignores input, textarea, contenteditable targets and key repeats', () => {
    const doc = createDoc('Guard Doc', 400, 300);
    let fired = 0;
    const onToggle = () => { fired++; };
    window.addEventListener('ogs:designer-toggle-n-panel', onToggle);

    for (const tag of ['input', 'textarea'] as const) {
      const el = document.createElement(tag);
      document.body.appendChild(el);
      const ev = new KeyboardEvent('keydown', { key: 'n', bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'target', { value: el });
      designerKey(ev, 'sess-1', doc);
      el.remove();
    }

    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    document.body.appendChild(editable);
    const edEv = new KeyboardEvent('keydown', { key: 'n', bubbles: true, cancelable: true });
    Object.defineProperty(edEv, 'target', { value: editable });
    designerKey(edEv, 'sess-1', doc);
    editable.remove();

    const repEv = new KeyboardEvent('keydown', { key: 'n', repeat: true, bubbles: true, cancelable: true });
    designerKey(repEv, 'sess-1', doc);

    window.removeEventListener('ogs:designer-toggle-n-panel', onToggle);
    expect(fired).toBe(0);
  });

  it('StabilizerControl renders only on STABILIZER_TOOLS and updates brush.stabilization', () => {
    expect(STABILIZER_TOOLS.has('brush')).toBe(true);
    expect(STABILIZER_TOOLS.has('eraser')).toBe(true);
    expect(STABILIZER_TOOLS.has('move')).toBe(false);
    expect(STABILIZER_TOOLS.has('rect')).toBe(false);

    useStore.setState((s) => ({ ...s, ui: { ...s.ui, tool: 'move' } }));
    const elMove = mount(createElement(StabilizerControl));
    expect(elMove.querySelector('button[aria-label="Stabilizer"]')).toBeNull();
    act(() => root!.unmount());
    root = null;
    host!.remove();
    host = null;

    useStore.setState((s) => ({ ...s, ui: { ...s.ui, tool: 'brush', brush: { ...s.ui.brush, stabilization: 3 } } }));
    const elBrush = mount(createElement(StabilizerControl));
    const btn = elBrush.querySelector('button[aria-label="Stabilizer"]') as HTMLButtonElement;
    expect(btn).toBeTruthy();
    expect(btn.className).toContain('is-snap-on');

    act(() => btn.click());
    const resetBtn = document.body.querySelector('.viewport-pop-reset') as HTMLButtonElement;
    expect(resetBtn).toBeTruthy();
    act(() => resetBtn.click());
    expect(useStore.getState().ui.brush.stabilization).toBe(0);
  });
});
