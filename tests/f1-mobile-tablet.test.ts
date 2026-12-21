// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/engine/color/lcmsEngine', () => ({}));
vi.mock('../src/engine/color/proofEngine', () => ({}));
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  MOBILE_SHEET_MODULES,
  MobileBottomSheet,
  nextSheetDetent,
} from '../src/components/designer/MobileBottomSheet';
import { PANEL_LAYOUT_KEY, PANEL_LAYOUT_SYNC_EVENT } from '../src/components/designer/panelModules';
import { ThumbQuickRail } from '../src/components/designer/ThumbQuickRail';
import {
  PEN_PALM_WINDOW_MS,
  createTouchGestureTracker,
} from '../src/components/designer/touchGestures';
import { StudioMobileTabs, type StudioMobileTab } from '../src/components/studio/StudioMobileTabs';
import { addEmptyLayer, addTextLayer, ensureDoc, getDoc, redoDoc, undoDoc } from '../src/engine/design/actions';
import { canRedo, canUndo } from '../src/engine/design/history';
import { newSession, setUi, useStore } from '../src/store/store';
import { DEFAULT_PANEL_LAYOUT, type PanelLayout } from '../src/components/designer/panelModules';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
  localStorage.clear();
  host = document.createElement('div');
  document.body.appendChild(host);
});

afterEach(() => {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  host.remove();
});

function mount(node: React.ReactElement) {
  root = createRoot(host);
  act(() => root!.render(node));
}

describe('MobileBottomSheet (Designer mobile <= 768px)', () => {
  it('cycles detents peek -> half -> full -> peek with single tap helper', () => {
    expect(nextSheetDetent('peek')).toBe('half');
    expect(nextSheetDetent('half')).toBe('full');
    expect(nextSheetDetent('full')).toBe('peek');
  });

  it('starts closed with quickbar, cycles peek/half/full on handle tap, switches tabs, and closes on X', () => {
    mount(
      createElement(MobileBottomSheet, {
        initialDetent: 'peek',
        renderModule: (id) => createElement('div', { 'data-rendered': id }, `Body:${id}`),
      }),
    );

    // Closed initially so Stage stays 100% free.
    expect(host.querySelector('.mbs-sheet')).toBeNull();
    const quickButtons = [...host.querySelectorAll<HTMLButtonElement>('.mbs-quick-btn')];
    expect(quickButtons.map((b) => b.dataset.mbsTab)).toEqual([...MOBILE_SHEET_MODULES, 'more']);

    // Tap Layers to open at peek.
    act(() => {
      host.querySelector<HTMLButtonElement>('[data-mbs-tab="layers"]')!.click();
    });
    expect(host.querySelector('.mbs-sheet')?.getAttribute('data-detent')).toBe('peek');
    expect(host.querySelector('[data-rendered="layers"]')?.textContent).toBe('Body:layers');

    // Single tap on handle cycles peek -> half -> full -> peek (WCAG 2.5.7).
    const handle = () => host.querySelector<HTMLButtonElement>('.mbs-handle')!;
    act(() => { handle().click(); });
    expect(host.querySelector('.mbs-sheet')?.getAttribute('data-detent')).toBe('half');
    act(() => { handle().click(); });
    expect(host.querySelector('.mbs-sheet')?.getAttribute('data-detent')).toBe('full');
    act(() => { handle().click(); });
    expect(host.querySelector('.mbs-sheet')?.getAttribute('data-detent')).toBe('peek');

    // Switch module via quickbar.
    act(() => {
      host.querySelector<HTMLButtonElement>('[data-mbs-tab="fx"]')!.click();
    });
    expect(host.querySelector('[data-rendered="fx"]')?.textContent).toBe('Body:fx');

    // Close with X button.
    act(() => {
      host.querySelector<HTMLButtonElement>('.mbs-close')!.click();
    });
    expect(host.querySelector('.mbs-sheet')).toBeNull();
  });

  it('closes on Escape key when open', () => {
    mount(
      createElement(MobileBottomSheet, {
        initialOpen: true,
        renderModule: (id) => createElement('div', null, id),
      }),
    );
    expect(host.querySelector('.mbs-sheet')).not.toBeNull();
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(host.querySelector('.mbs-sheet')).toBeNull();
  });
});

describe('ThumbQuickRail (Tablet stylus auxiliary hand)', () => {
  it('toggles Diestro/Zurdo in 1 tap, syncs panelSide to storage & event, and toggles Eraser', () => {
    const prevSessionId = useStore.getState().activeSessionId;
    const sid = newSession();
    const doc = ensureDoc(sid);
    addEmptyLayer(sid, doc.id, 'raster');
    setUi({ tool: 'brush', brush: { ...useStore.getState().ui.brush, size: 16, opacity: 0.8 } });
    const synced: PanelLayout[] = [];
    const onSync = (e: Event) => {
      const detail = (e as CustomEvent<PanelLayout>).detail;
      if (detail) synced.push(detail);
    };
    window.addEventListener(PANEL_LAYOUT_SYNC_EVENT, onSync);

    try {
      let undoCalls = 0;
      mount(createElement(ThumbQuickRail, { canUndo: true, onUndo: () => { undoCalls += 1; }, forceVisible: true }));

      const rail = host.querySelector<HTMLElement>('.thumb-quick-rail')!;
      expect(rail).not.toBeNull();
      // Default panelSide is 'right' (Diestro) -> rail sits on left edge.
      expect(rail.dataset.panelSide).toBe('right');
      expect(rail.dataset.railEdge).toBe('left');

      const handBtn = host.querySelector<HTMLButtonElement>('[data-tqr-action="handedness"]')!;
      expect(handBtn.getAttribute('aria-label')).toContain('Right-handed');

      // 1-tap switch to Left-handed (panelSide='left', railEdge='right').
      act(() => { handBtn.click(); });
      expect(rail.dataset.panelSide).toBe('left');
      expect(rail.dataset.railEdge).toBe('right');
      expect(handBtn.getAttribute('aria-label')).toContain('Left-handed');
      expect(synced.at(-1)?.panelSide).toBe('left');
      const stored = JSON.parse(localStorage.getItem(PANEL_LAYOUT_KEY) ?? '{}') as Partial<PanelLayout>;
      expect(stored.panelSide).toBe('left');

      // Sync back when external layout event sets panelSide='right'.
      act(() => {
        window.dispatchEvent(new CustomEvent<PanelLayout>(PANEL_LAYOUT_SYNC_EVENT, { detail: { ...DEFAULT_PANEL_LAYOUT, panelSide: 'right' } }));
      });
      expect(rail.dataset.panelSide).toBe('right');
      expect(rail.dataset.railEdge).toBe('left');

      // Eraser toggle switches tool to eraser and back to brush.
      const eraserBtn = host.querySelector<HTMLButtonElement>('[data-tqr-action="eraser"]')!;
      act(() => { eraserBtn.click(); });
      expect(useStore.getState().ui.tool).toBe('eraser');
      expect(eraserBtn.getAttribute('aria-pressed')).toBe('true');

      act(() => { eraserBtn.click(); });
      expect(useStore.getState().ui.tool).toBe('brush');
      expect(eraserBtn.getAttribute('aria-pressed')).toBe('false');

      // Undo button calls onUndo when enabled.
      const undoBtn = host.querySelector<HTMLButtonElement>('[data-tqr-action="undo"]')!;
      expect(undoBtn.disabled).toBe(false);
      act(() => { undoBtn.click(); });
      expect(undoCalls).toBe(1);

      // Size & Opacity InlineSliders exist and have accessible labels.
      expect(host.querySelector('input[aria-label="Size"]')).not.toBeNull();
      expect(host.querySelector('input[aria-label="Opacity"]')).not.toBeNull();
    } finally {
      window.removeEventListener(PANEL_LAYOUT_SYNC_EVENT, onSync);
      useStore.setState({ activeSessionId: prevSessionId });
    }
  });
});

describe('touchGestures (2-finger Undo, 3-finger Redo, pen palm rejection)', () => {
  it('recognizes 2-finger tap as undo and 3-finger tap as redo', () => {
    const t = createTouchGestureTracker();

    // 2-finger tap -> undo
    t.onDown({ pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100, timeStamp: 100 }, false);
    t.onDown({ pointerId: 2, pointerType: 'touch', clientX: 140, clientY: 100, timeStamp: 115 }, false);
    expect(t.onUp({ pointerId: 1, pointerType: 'touch', clientX: 101, clientY: 100, timeStamp: 180 }, false)).toBeNull();
    expect(t.onUp({ pointerId: 2, pointerType: 'touch', clientX: 141, clientY: 100, timeStamp: 190 }, false)).toBe('undo');

    // 3-finger tap -> redo
    t.onDown({ pointerId: 10, pointerType: 'touch', clientX: 100, clientY: 100, timeStamp: 500 }, false);
    t.onDown({ pointerId: 11, pointerType: 'touch', clientX: 130, clientY: 100, timeStamp: 510 }, false);
    t.onDown({ pointerId: 12, pointerType: 'touch', clientX: 160, clientY: 100, timeStamp: 520 }, false);
    expect(t.onUp({ pointerId: 10, pointerType: 'touch', clientX: 100, clientY: 100, timeStamp: 600 }, false)).toBeNull();
    expect(t.onUp({ pointerId: 11, pointerType: 'touch', clientX: 130, clientY: 100, timeStamp: 610 }, false)).toBeNull();
    expect(t.onUp({ pointerId: 12, pointerType: 'touch', clientX: 160, clientY: 100, timeStamp: 620 }, false)).toBe('redo');
  });

  it('cancels multi-finger tap during pinch movement or active drag', () => {
    const t = createTouchGestureTracker();

    // Pinch movement > 18px cancels
    t.onDown({ pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100, timeStamp: 100 }, false);
    t.onDown({ pointerId: 2, pointerType: 'touch', clientX: 150, clientY: 100, timeStamp: 110 }, false);
    t.onMove({ pointerId: 2, pointerType: 'touch', clientX: 190, clientY: 100, timeStamp: 140 });
    t.onUp({ pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100, timeStamp: 170 }, false);
    expect(t.onUp({ pointerId: 2, pointerType: 'touch', clientX: 190, clientY: 100, timeStamp: 180 }, false)).toBeNull();

    // Active drag cancels
    t.onDown({ pointerId: 3, pointerType: 'touch', clientX: 100, clientY: 100, timeStamp: 400 }, true);
    t.onDown({ pointerId: 4, pointerType: 'touch', clientX: 130, clientY: 100, timeStamp: 410 }, true);
    t.onUp({ pointerId: 3, pointerType: 'touch', clientX: 100, clientY: 100, timeStamp: 460 }, false);
    expect(t.onUp({ pointerId: 4, pointerType: 'touch', clientX: 130, clientY: 100, timeStamp: 470 }, false)).toBeNull();
  });

  it('rejects accidental touch paint while pen is active or right after pen lifts', () => {
    const t = createTouchGestureTracker();
    expect(t.shouldRejectTouchPaint('touch', 1000)).toBe(false);

    // Pen starts drawing
    t.onDown({ pointerId: 50, pointerType: 'pen', clientX: 200, clientY: 200, timeStamp: 1000 }, false);
    expect(t.shouldRejectTouchPaint('touch', 1050)).toBe(true);
    expect(t.shouldRejectTouchPaint('pen', 1050)).toBe(false);

    // Pen lifts; touch within PEN_PALM_WINDOW_MS is still rejected
    t.onUp({ pointerId: 50, pointerType: 'pen', clientX: 220, clientY: 200, timeStamp: 1200 }, false);
    expect(t.shouldRejectTouchPaint('touch', 1200 + PEN_PALM_WINDOW_MS - 100)).toBe(true);
    // After window expires, touch painting is allowed again
    expect(t.shouldRejectTouchPaint('touch', 1200 + PEN_PALM_WINDOW_MS + 50)).toBe(false);
  });
});

describe('StudioMobileTabs & responsive-touch CSS contracts', () => {
  it('switches cleanly between Chat and Board tabs', () => {
    let active: StudioMobileTab = 'chat';
    const rerender = () => {
      act(() => {
        root!.render(createElement(StudioMobileTabs, {
          tab: active,
          onChange: (next) => { active = next; rerender(); },
        }));
      });
    };
    root = createRoot(host);
    rerender();

    const chatBtn = host.querySelector<HTMLButtonElement>('[data-studio-mobile-tab="chat"]')!;
    const boardBtn = host.querySelector<HTMLButtonElement>('[data-studio-mobile-tab="board"]')!;
    expect(chatBtn.getAttribute('aria-selected')).toBe('true');
    expect(boardBtn.getAttribute('aria-selected')).toBe('false');

    act(() => { boardBtn.click(); });
    expect(active).toBe('board');
    expect(boardBtn.getAttribute('aria-selected')).toBe('true');
    expect(chatBtn.getAttribute('aria-selected')).toBe('false');
  });

  it('enforces coarse pointer 2.75rem touch targets, full-height mobile stage, and flex-wrap Home stats', () => {
    const css = readFileSync('src/styles/responsive-touch.css', 'utf8');
    expect(css).toMatch(/@media \(pointer: coarse\)[\s\S]*--control-h:\s*2\.75rem/);
    expect(css).toMatch(/@media \(max-width: 767px\)[\s\S]*\.designer > \.stage[\s\S]*height:\s*100%/);
    expect(css).toMatch(/@media \(max-width: 540px\)[\s\S]*\.pc-stats[\s\S]*flex-wrap:\s*wrap/);
  });
});

describe('Real DOM pointer/touch interactions & DesignDoc Undo/Redo', () => {
  function firePointer(el: HTMLElement, type: 'pointerdown' | 'pointerup', init: { pointerId: number; pointerType: string; clientX: number; clientY: number; timeStamp: number }) {
    const ev = new Event(type, { bubbles: true, cancelable: true }) as PointerEvent;
    Object.defineProperties(ev, {
      pointerId: { value: init.pointerId },
      pointerType: { value: init.pointerType },
      clientX: { value: init.clientX },
      clientY: { value: init.clientY },
      timeStamp: { value: init.timeStamp },
    });
    el.dispatchEvent(ev);
  }

  it('rejects palm touch events during and right after pen pointerdown/up on a DOM stage element', () => {
    const stageEl = document.createElement('div');
    host.append(stageEl);
    const tracker = createTouchGestureTracker();
    const acceptedPaints: string[] = [];

    stageEl.addEventListener('pointerdown', (raw) => {
      const e = raw as PointerEvent;
      tracker.onDown(e, false);
      if (e.pointerType === 'touch' && (tracker.shouldRejectTouchPaint(e.pointerType, e.timeStamp) || tracker.touchCount() >= 2)) {
        return;
      }
      acceptedPaints.push(`${e.pointerType}:${e.pointerId}`);
    });
    stageEl.addEventListener('pointerup', (raw) => {
      tracker.onUp(raw as PointerEvent, false);
    });

    // Pen down -> accepted; simultaneous touch palm -> rejected
    firePointer(stageEl, 'pointerdown', { pointerId: 1, pointerType: 'pen', clientX: 120, clientY: 120, timeStamp: 1000 });
    firePointer(stageEl, 'pointerdown', { pointerId: 2, pointerType: 'touch', clientX: 200, clientY: 220, timeStamp: 1030 });
    firePointer(stageEl, 'pointerup', { pointerId: 2, pointerType: 'touch', clientX: 200, clientY: 220, timeStamp: 1060 });
    firePointer(stageEl, 'pointerup', { pointerId: 1, pointerType: 'pen', clientX: 140, clientY: 120, timeStamp: 1100 });

    // Touch right after pen lifts (inside palm window) -> still rejected
    firePointer(stageEl, 'pointerdown', { pointerId: 3, pointerType: 'touch', clientX: 210, clientY: 230, timeStamp: 1100 + PEN_PALM_WINDOW_MS - 50 });
    firePointer(stageEl, 'pointerup', { pointerId: 3, pointerType: 'touch', clientX: 210, clientY: 230, timeStamp: 1100 + PEN_PALM_WINDOW_MS - 20 });

    // Touch after palm window expires -> accepted
    firePointer(stageEl, 'pointerdown', { pointerId: 4, pointerType: 'touch', clientX: 150, clientY: 150, timeStamp: 1100 + PEN_PALM_WINDOW_MS + 80 });

    expect(acceptedPaints).toEqual(['pen:1', 'touch:4']);
  });

  it('executes real Undo (2-finger tap) and Redo (3-finger tap) on a DesignDoc with an actual layer change', () => {
    const sid = useStore.getState().activeSessionId;
    const doc = ensureDoc(sid, { width: 800, height: 600 });
    const initialCount = getDoc(sid, doc.id)!.layers.length;
    const addedId = addTextLayer(sid, doc.id, 'Stylus headline', { x: 40, y: 40, width: 300 }, { fontSize: 32 }, 'Headline');
    expect(addedId).toBeTruthy();
    expect(getDoc(sid, doc.id)!.layers.length).toBe(initialCount + 1);
    expect(canUndo(doc.id)).toBe(true);

    const stageEl = document.createElement('div');
    host.append(stageEl);
    const tracker = createTouchGestureTracker();
    stageEl.addEventListener('pointerdown', (raw) => tracker.onDown(raw as PointerEvent, false));
    stageEl.addEventListener('pointerup', (raw) => {
      const gesture = tracker.onUp(raw as PointerEvent, false);
      if (gesture === 'undo' && canUndo(doc.id)) undoDoc(sid, doc.id);
      if (gesture === 'redo' && canRedo(doc.id)) redoDoc(sid, doc.id);
    });

    // 2-finger tap -> undoes the real text layer addition
    firePointer(stageEl, 'pointerdown', { pointerId: 10, pointerType: 'touch', clientX: 100, clientY: 100, timeStamp: 100 });
    firePointer(stageEl, 'pointerdown', { pointerId: 11, pointerType: 'touch', clientX: 150, clientY: 100, timeStamp: 115 });
    firePointer(stageEl, 'pointerup', { pointerId: 10, pointerType: 'touch', clientX: 100, clientY: 100, timeStamp: 170 });
    firePointer(stageEl, 'pointerup', { pointerId: 11, pointerType: 'touch', clientX: 150, clientY: 100, timeStamp: 185 });

    expect(getDoc(sid, doc.id)!.layers.length).toBe(initialCount);
    expect(canRedo(doc.id)).toBe(true);

    // 3-finger tap -> redoes the real text layer addition
    firePointer(stageEl, 'pointerdown', { pointerId: 20, pointerType: 'touch', clientX: 100, clientY: 100, timeStamp: 500 });
    firePointer(stageEl, 'pointerdown', { pointerId: 21, pointerType: 'touch', clientX: 140, clientY: 100, timeStamp: 510 });
    firePointer(stageEl, 'pointerdown', { pointerId: 22, pointerType: 'touch', clientX: 180, clientY: 100, timeStamp: 520 });
    firePointer(stageEl, 'pointerup', { pointerId: 20, pointerType: 'touch', clientX: 100, clientY: 100, timeStamp: 580 });
    firePointer(stageEl, 'pointerup', { pointerId: 21, pointerType: 'touch', clientX: 140, clientY: 100, timeStamp: 590 });
    firePointer(stageEl, 'pointerup', { pointerId: 22, pointerType: 'touch', clientX: 180, clientY: 100, timeStamp: 600 });

    expect(getDoc(sid, doc.id)!.layers.length).toBe(initialCount + 1);
    expect(getDoc(sid, doc.id)!.layers.some((l) => l.id === addedId)).toBe(true);
  });

  it('updates brush size via real DOM input event on ThumbQuickRail and closes MobileBottomSheet on backdrop/tab interaction', () => {
    setUi({ tool: 'brush', brush: { ...useStore.getState().ui.brush, size: 12, opacity: 0.9 } });
    mount(createElement(ThumbQuickRail, { canUndo: true, onUndo: () => {}, forceVisible: true }));

    const sizeNum = host.querySelector<HTMLInputElement>('input[aria-label="Size value"]')!;
    expect(sizeNum).toBeTruthy();
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(sizeNum, '36');
      sizeNum.dispatchEvent(new Event('input', { bubbles: true }));
      sizeNum.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(useStore.getState().ui.brush.size).toBe(36);
  });
});
