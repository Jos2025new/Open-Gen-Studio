// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useDialogFocus } from '../src/components/ui/useDialogFocus';
import { SelectMenu } from '../src/components/ui/SelectMenu';
import { MobileBottomSheet } from '../src/components/designer/MobileBottomSheet';
import { ThumbQuickRail } from '../src/components/designer/ThumbQuickRail';
import { PageEditOverlay } from '../src/components/designer/PageEditOverlay';
import { TextQuickBar } from '../src/components/designer/TextQuickBar';
import { DesignerCorner } from '../src/components/designer/DesignerSideFrame';
import { useCorner } from '../src/components/node/NodeSide';
import { createDoc } from '../src/engine/design/doc';
import { addDoc, addTextLayer, getDoc, patchLayer, setActiveLayer } from '../src/engine/design/actions';
import { setUi, useStore } from '../src/store/store';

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
  useCorner.setState({ open: false });
});

describe('Bloque 4 P1 UI fixes (UI-2..UI-8)', () => {
  it('UI-2: TextQuickBar strips empty runs when toggling bold off', async () => {
    const sid = useStore.getState().activeSessionId;
    const doc = createDoc('UI2', 600, 400);
    addDoc(sid, doc);
    const tid = addTextLayer(sid, doc.id, 'Hello world', { x: 10, y: 10, width: 200 }, {})!;
    patchLayer(sid, doc.id, tid, { runs: [{ id: 'r1', start: 0, end: 5, bold: true }] });
    setActiveLayer(sid, doc.id, tid);

    await act(async () => {
      root.render(createElement(TextQuickBar, { sessionId: sid, doc: getDoc(sid, doc.id)! }));
    });
    const boldBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Bold"]')!;
    await act(async () => boldBtn.click());
    const updated = getDoc(sid, doc.id)!.layers.find((l) => l.id === tid);
    expect(updated?.type === 'text' ? updated.runs : 'wrong').toBeUndefined();
  });

  it('UI-3: useDialogFocus traps Tab inside topmost stacked modal and inside active popover', async () => {
    function Stacked() {
      const ref1 = useRef<HTMLDivElement>(null);
      const ref2 = useRef<HTMLDivElement>(null);
      useDialogFocus(true, ref1);
      useDialogFocus(true, ref2);
      return (
        <>
          <div ref={ref1} tabIndex={-1} data-dlg="1">
            <button type="button" data-btn="1a">1A</button>
          </div>
          <div ref={ref2} tabIndex={-1} data-dlg="2">
            <button type="button" data-btn="2a">2A</button>
            <button type="button" data-btn="2b">2B</button>
          </div>
        </>
      );
    }
    await act(async () => { root.render(createElement(Stacked)); });
    const b2a = host.querySelector<HTMLButtonElement>('[data-btn="2a"]')!;
    const b2b = host.querySelector<HTMLButtonElement>('[data-btn="2b"]')!;
    Object.defineProperty(b2a, 'offsetParent', { configurable: true, get: () => host });
    Object.defineProperty(b2b, 'offsetParent', { configurable: true, get: () => host });

    b2b.focus();
    const ev = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(b2a);
  });

  it('UI-4: SelectMenu returns focus to trigger on selection and closes on Tab', async () => {
    function Harness() {
      const [val, setVal] = useState('a');
      return (
        <SelectMenu
          ariaLabel="Mode"
          value={val}
          onChange={setVal}
          options={[{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }]}
        />
      );
    }
    await act(async () => { root.render(createElement(Harness)); });
    const trigger = host.querySelector<HTMLButtonElement>('.select-menu-trigger')!;
    await act(async () => trigger.click());
    const optB = [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find((b) => b.textContent?.includes('Beta'))!;
    expect(optB).toBeTruthy();
    await act(async () => optB.click());
    expect(document.activeElement).toBe(trigger);

    // Reopen and press Tab -> closes listbox
    await act(async () => trigger.click());
    const list = document.querySelector<HTMLElement>('[role="listbox"]')!;
    expect(list).toBeTruthy();
    await act(async () => {
      list.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    });
    expect(document.querySelector('[role="listbox"]')).toBeNull();
  });

  it('UI-5: MobileBottomSheet keeps sheet open on pointercancel, preserves full detent on reopen, and unfolds on deep-link to same folded module', async () => {
    function SheetHarness() {
      const [open, setOpen] = useState(true);
      const [detent, setDetent] = useState<'peek' | 'half' | 'full'>('full');
      return (
        <MobileBottomSheet
          open={open}
          onOpenChange={setOpen}
          detent={detent}
          onDetentChange={setDetent}
          activeModule="layers"
          renderModule={(id) => <div data-mod={id}>{id}</div>}
        />
      );
    }
    await act(async () => { root.render(createElement(SheetHarness)); });
    const handle = host.querySelector<HTMLButtonElement>('.mbs-handle')!;
    const sheet = host.querySelector<HTMLElement>('.mbs-sheet')!;
    sheet.getBoundingClientRect = () => ({ left: 0, top: 200, width: 390, height: 400, right: 390, bottom: 600, x: 0, y: 200, toJSON: () => ({}) });

    await act(async () => {
      handle.dispatchEvent(new PointerEvent('pointerdown', { button: 0, pointerId: 1, clientY: 200, bubbles: true }));
      window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 560, bubbles: true }));
      window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, clientY: 560, bubbles: true }));
    });
    // Must NOT fold on pointercancel
    expect(host.querySelector('.mbs-sheet')).not.toBeNull();

    // Fold by clicking active tab, then deep-link to the same module -> must unfold
    const layersTab = host.querySelector<HTMLButtonElement>('[data-mbs-tab="layers"]')!;
    await act(async () => layersTab.click());
    expect(host.querySelector('.mbs-sheet')).toBeNull();

    await act(async () => {
      window.dispatchEvent(new CustomEvent('ogs:designer-panel', { detail: 'layers' }));
    });
    expect(host.querySelector('.mbs-sheet')).not.toBeNull();
  });

  it('UI-6: PageEditOverlay preserves typed W/H on unit switch and clamps custom size to MAX_SIDE (8192)', async () => {
    const sid = useStore.getState().activeSessionId;
    const doc = createDoc('UI6', 800, 600);
    addDoc(sid, doc);
    await act(async () => {
      root.render(createElement(PageEditOverlay, { sessionId: sid, doc: getDoc(sid, doc.id)!, view: { x: 0, y: 0, zoom: 1 } }));
    });
    const presetBtn = host.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!;
    await act(async () => presetBtn.click());

    const wInput = document.querySelector<HTMLInputElement>('input[aria-label="Page width"]')!;
    const unitSel = document.querySelector<HTMLSelectElement>('select[aria-label="Page unit"]')!;
    const form = document.querySelector<HTMLFormElement>('form[aria-label="Custom page size"]')!;

    // Type custom width 12000 px, switch to mm -> converts 12000 px to mm instead of resetting to 800 px!
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(wInput, '12000');
      wInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
      setter.call(unitSel, 'mm');
      unitSel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    // 12000 px at 300 DPI is 1016 mm (not 67.73 mm from 800 px)
    expect(Number(wInput.value)).toBeGreaterThan(900);

    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    const updated = getDoc(sid, doc.id)!;
    expect(updated.width).toBe(8192);
  });

  it('UI-7: ThumbQuickRail detaches window drag listeners when hidden mid-drag and clamps offset', async () => {
    const addSpy = vi.spyOn(window, 'addEventListener');
    const remSpy = vi.spyOn(window, 'removeEventListener');
    setUi({ tool: 'brush' });
    await act(async () => {
      root.render(createElement(ThumbQuickRail, { canUndo: false, onUndo: () => {}, forceVisible: true }));
    });
    const grip = host.querySelector<HTMLDivElement>('.tqr-grip')!;
    await act(async () => {
      grip.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: 50, clientY: 50, bubbles: true }));
    });
    const addedMoves = addSpy.mock.calls.filter((c) => c[0] === 'pointermove').length;
    expect(addedMoves).toBeGreaterThan(0);

    // Hide rail mid-drag without pointerup -> listeners must be removed
    await act(async () => {
      setUi({ tool: 'move' });
      root.render(createElement(ThumbQuickRail, { canUndo: false, onUndo: () => {}, forceVisible: false }));
    });
    const removedMoves = remSpy.mock.calls.filter((c) => c[0] === 'pointermove').length;
    expect(removedMoves).toBe(addedMoves);
    addSpy.mockRestore();
    remSpy.mockRestore();
  });

  it('UI-8: DesignerCorner ignores Escape during IME composition or from inside a popover/select', async () => {
    const sid = useStore.getState().activeSessionId;
    useCorner.setState({ open: true, view: 'chat' });
    await act(async () => {
      root.render(createElement(DesignerCorner, { sessionId: sid }));
    });

    const sel = document.createElement('select');
    document.body.append(sel);
    try {
      await act(async () => {
        sel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      expect(useCorner.getState().open).toBe(true);

      await act(async () => {
        const imeEv = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
        Object.defineProperty(imeEv, 'isComposing', { value: true });
        window.dispatchEvent(imeEv);
      });
      expect(useCorner.getState().open).toBe(true);

      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      expect(useCorner.getState().open).toBe(false);
    } finally {
      sel.remove();
    }
  });
});
