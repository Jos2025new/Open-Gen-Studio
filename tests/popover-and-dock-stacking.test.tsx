// @vitest-environment jsdom
import { createElement, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Popover } from '../src/components/ui/Popover';
import { LayersPanel } from '../src/components/designer/LayersPanel';
import { DEFAULT_PANEL_LAYOUT, PANEL_LAYOUT_KEY, type PanelLayout } from '../src/components/designer/panelModules';
import { layerPaintMargin, padBox, RetainedPage, stepSig, type FrameMemo, type PageOps, type Rect } from '../src/engine/design/retainedPage';
import { layerBox } from '../src/engine/design/render';
import type { DesignDoc, Layer } from '../src/engine/types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const observerInstances: Array<{ disconnected: boolean }> = [];

class ResizeObserverStub {
  state = { disconnected: false };
  constructor() {
    observerInstances.push(this.state);
  }
  observe() {}
  unobserve() {}
  disconnect() {
    this.state.disconnected = true;
  }
}

function makeRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  };
}

function makeDoc(): DesignDoc {
  return {
    id: 'doc-adv-1',
    name: 'Test Doc',
    width: 800,
    height: 600,
    background: '#ffffff',
    activeLayerId: 'l1',
    layers: [
      {
        id: 'l1',
        name: 'Rect 1',
        type: 'vector',
        visible: true,
        opacity: 1,
        blendMode: 'normal',
        shapes: [{ id: 's1', kind: 'rect', x: 10, y: 10, w: 100, h: 80, fill: '#ff0000' }],
      },
    ],
    fx: [],
  } as unknown as DesignDoc;
}

describe('Popover auto-close, repositioning, and cleanup', () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    observerInstances.length = 0;
    (globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver = ResizeObserverStub;
    if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = () => {};
    }
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1400 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 900 });
    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(() => {
    host.remove();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('closes on external wheel, keeps open on internal wheel and nested child popover wheel', async () => {
    let parentClosed = 0;
    let childClosed = 0;

    function Harness() {
      const parentAnchor = useRef<HTMLButtonElement>(null);
      const childAnchor = useRef<HTMLButtonElement>(null);
      const [parentOpen, setParentOpen] = useState(true);
      const [childOpen, setChildOpen] = useState(false);
      return (
        <div>
          <button ref={parentAnchor} type="button">Stroke</button>
          <Popover open={parentOpen} anchor={parentAnchor} onClose={() => { parentClosed++; setParentOpen(false); }} label="Parent">
            <div className="inner-swatch">
              <button ref={childAnchor} type="button" onClick={() => setChildOpen(true)}>Nested</button>
              <Popover open={childOpen} anchor={childAnchor} onClose={() => { childClosed++; setChildOpen(false); }} label="Child">
                <div className="nested-content">Nested item</div>
              </Popover>
            </div>
          </Popover>
        </div>
      );
    }

    const root = createRoot(host);
    await act(async () => { root.render(createElement(Harness)); });
    const parentDlg = document.querySelector<HTMLElement>('.popover[aria-label="Parent"]')!;
    expect(parentDlg).not.toBeNull();
    await act(async () => {
      parentDlg.querySelector<HTMLButtonElement>('button')!.click();
    });
    const childDlg = document.querySelector<HTMLElement>('.popover[aria-label="Child"]')!;
    expect(childDlg).not.toBeNull();

    // Wheel inside nested child keeps both child and parent open.
    await act(async () => {
      childDlg.querySelector('.nested-content')!.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 30 }));
    });
    expect(childClosed).toBe(0);
    expect(parentClosed).toBe(0);

    // Wheel inside parent (outside child) keeps parent open, closes child.
    await act(async () => {
      parentDlg.querySelector('.inner-swatch')!.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 30 }));
    });
    expect(parentClosed).toBe(0);
    expect(childClosed).toBe(1);

    // External wheel closes parent.
    await act(async () => {
      document.body.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 80 }));
    });
    expect(parentClosed).toBe(1);
    expect(document.querySelector('.popover[role="dialog"]')).toBeNull();
    await act(async () => { root.unmount(); });
  });

  it('closes when visible anchor shrinks to 0x0 or loses isConnected', async () => {
    let closed = 0;
    function Harness() {
      const ref = useRef<HTMLButtonElement>(null);
      const [open, setOpen] = useState(true);
      return (
        <div>
          <button ref={ref} type="button">Stroke</button>
          <Popover open={open} anchor={ref} onClose={() => { closed++; setOpen(false); }} label="AnchorBox">
            <div>Picker</div>
          </Popover>
        </div>
      );
    }

    const root = createRoot(host);
    await act(async () => { root.render(createElement(Harness)); });
    const btn = host.querySelector<HTMLButtonElement>('button')!;
    btn.getBoundingClientRect = () => makeRect(200, 200, 60, 30);
    await act(async () => { window.dispatchEvent(new Event('resize')); });
    expect(closed).toBe(0);

    // Shrinks to 0x0 -> closes immediately on next place().
    btn.getBoundingClientRect = () => makeRect(0, 0, 0, 0);
    await act(async () => { window.dispatchEvent(new Event('resize')); });
    expect(closed).toBe(1);
    await act(async () => { root.unmount(); });

    // Disconnects from DOM -> closes immediately on next place().
    closed = 0;
    const root2 = createRoot(host);
    await act(async () => { root2.render(createElement(Harness)); });
    const btn2 = host.querySelector<HTMLButtonElement>('button')!;
    btn2.getBoundingClientRect = () => makeRect(200, 200, 60, 30);
    await act(async () => { window.dispatchEvent(new Event('resize')); });
    expect(closed).toBe(0);

    btn2.remove();
    expect(btn2.isConnected).toBe(false);
    await act(async () => { window.dispatchEvent(new Event('resize')); });
    expect(closed).toBe(1);
    await act(async () => { root2.unmount(); });
  });

  it('closes when .contextual-action-strip gets .is-hidden, anchor leaves viewport, or leaves .modular-stack/.layers-panel', async () => {
    let closed = 0;
    function StripHarness() {
      const ref = useRef<HTMLButtonElement>(null);
      const [open, setOpen] = useState(true);
      return (
        <div className="contextual-action-strip">
          <button ref={ref} type="button">Stroke</button>
          <Popover open={open} anchor={ref} onClose={() => { closed++; setOpen(false); }} label="StripPop">
            <div>Picker</div>
          </Popover>
        </div>
      );
    }

    const root = createRoot(host);
    await act(async () => { root.render(createElement(StripHarness)); });
    const strip = host.querySelector<HTMLElement>('.contextual-action-strip')!;
    const btn = strip.querySelector<HTMLButtonElement>('button')!;
    btn.getBoundingClientRect = () => makeRect(200, 200, 60, 30);

    await act(async () => {
      strip.classList.add('is-hidden');
      await Promise.resolve();
    });
    expect(closed).toBe(1);
    await act(async () => { root.unmount(); });

    // Leaves viewport.
    closed = 0;
    function ScrollHarness({ containerClass }: { containerClass?: string }) {
      const ref = useRef<HTMLButtonElement>(null);
      const [open, setOpen] = useState(true);
      const inner = (
        <>
          <button ref={ref} type="button">Anchor</button>
          <Popover open={open} anchor={ref} onClose={() => { closed++; setOpen(false); }} label="ScrollPop">
            <div>Picker</div>
          </Popover>
        </>
      );
      return containerClass ? <div className={containerClass}>{inner}</div> : <div>{inner}</div>;
    }

    const rootVp = createRoot(host);
    await act(async () => { rootVp.render(createElement(ScrollHarness)); });
    const vpBtn = host.querySelector<HTMLButtonElement>('button')!;
    vpBtn.getBoundingClientRect = () => makeRect(100, -60, 60, 40);
    await act(async () => { window.dispatchEvent(new Event('scroll')); });
    expect(closed).toBe(1);
    await act(async () => { rootVp.unmount(); });

    // Leaves .modular-stack and .layers-panel while still inside window viewport.
    for (const cls of ['modular-stack', 'layers-panel']) {
      closed = 0;
      const rootSc = createRoot(host);
      await act(async () => { rootSc.render(createElement(ScrollHarness, { containerClass: cls })); });
      const sc = host.querySelector<HTMLElement>(`.${cls}`)!;
      const scBtn = sc.querySelector<HTMLButtonElement>('button')!;
      sc.getBoundingClientRect = () => makeRect(1100, 200, 280, 300);
      scBtn.getBoundingClientRect = () => makeRect(1120, 540, 60, 30);
      await act(async () => { window.dispatchEvent(new Event('scroll')); });
      expect(closed).toBe(1);
      await act(async () => { rootSc.unmount(); });
    }
  });

  it('repositions on .contextual-action-strip style change and leaves no dangling listeners/observers on unmount', async () => {
    const winAdd = vi.spyOn(window, 'addEventListener');
    const winRemove = vi.spyOn(window, 'removeEventListener');
    const docAdd = vi.spyOn(document, 'addEventListener');
    const docRemove = vi.spyOn(document, 'removeEventListener');

    let leftVal = 200;
    function Harness() {
      const ref = useRef<HTMLButtonElement>(null);
      return (
        <div className="contextual-action-strip" style={{ left: '200px' }}>
          <button ref={ref} type="button">Stroke</button>
          <Popover open anchor={ref} align="start" width={120} onClose={() => {}} label="MovePop">
            <div>Picker</div>
          </Popover>
        </div>
      );
    }

    const root = createRoot(host);
    await act(async () => { root.render(createElement(Harness)); });
    const strip = host.querySelector<HTMLElement>('.contextual-action-strip')!;
    const btn = strip.querySelector<HTMLButtonElement>('button')!;
    btn.getBoundingClientRect = () => makeRect(leftVal, 300, 60, 30);

    await act(async () => { window.dispatchEvent(new Event('resize')); });
    const dlg = document.querySelector<HTMLElement>('.popover[aria-label="MovePop"]')!;
    const initialLeft = dlg.style.left;

    leftVal = 460;
    await act(async () => {
      strip.style.left = '460px';
      await Promise.resolve();
    });
    expect(dlg.style.left).not.toBe(initialLeft);
    expect(dlg.style.left).toBe('460px');

    await act(async () => { root.unmount(); });

    // ResizeObserver disconnected and window/document listeners balanced.
    expect(observerInstances.length).toBeGreaterThan(0);
    expect(observerInstances.every((o) => o.disconnected)).toBe(true);
    for (const ev of ['resize', 'scroll', 'wheel']) {
      expect(winRemove.mock.calls.filter((c) => c[0] === ev).length).toBe(
        winAdd.mock.calls.filter((c) => c[0] === ev).length,
      );
    }
    for (const ev of ['pointerdown', 'keydown']) {
      expect(docRemove.mock.calls.filter((c) => c[0] === ev).length).toBe(
        docAdd.mock.calls.filter((c) => c[0] === ev).length,
      );
    }
  });
});

describe('LayersPanel collapsed rail stacking, hover-peek, floating, and events', () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    (globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver = ResizeObserverStub;
    if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = () => {};
    }
    localStorage.clear();
    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(() => {
    host.remove();
    document.body.innerHTML = '';
    localStorage.clear();
  });

  function setupCollapsed(width: number, layoutOverride?: Partial<PanelLayout>) {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 900 });
    localStorage.setItem('ogs:layers-collapsed', 'true');
    const layout: PanelLayout = {
      ...DEFAULT_PANEL_LAYOUT,
      openModules: [],
      ...layoutOverride,
    };
    localStorage.setItem(PANEL_LAYOUT_KEY, JSON.stringify(layout));
  }

  for (const width of [1400, 900]) {
    it(`expands and stacks 1st, 2nd, 3rd modules from collapsed rail and collapses on closing last (${width}px)`, async () => {
      setupCollapsed(width);
      const root = createRoot(host);
      await act(async () => {
        root.render(createElement(LayersPanel, { sessionId: 's1', doc: makeDoc(), selectedCurve: null }));
      });

      expect(host.querySelector('.panel-rail.is-standalone')).not.toBeNull();
      expect(host.querySelector('.layers-panel')).toBeNull();

      // 1st click expands dock and adds 'layers'.
      await act(async () => {
        host.querySelector<HTMLButtonElement>('.panel-rail-btn[data-rail-id="layers"]')!.click();
      });
      expect(host.querySelector('.layers-panel')).not.toBeNull();
      expect(host.querySelectorAll('.dock-module').length).toBe(1);
      expect(host.querySelector('.dock-module[data-module="layers"]')).not.toBeNull();

      // 2nd and 3rd clicks stack 'adjust' and 'fx' all together.
      await act(async () => {
        host.querySelector<HTMLButtonElement>('.panel-rail-btn[data-rail-id="adjust"]')!.click();
        host.querySelector<HTMLButtonElement>('.panel-rail-btn[data-rail-id="fx"]')!.click();
      });
      expect(host.querySelectorAll('.dock-module').length).toBe(3);
      expect(host.querySelector('.dock-module[data-module="adjust"]')).not.toBeNull();
      expect(host.querySelector('.dock-module[data-module="fx"]')).not.toBeNull();

      // Close all 3 modules; closing the last collapses dock back to rail.
      for (const id of ['layers', 'adjust', 'fx']) {
        await act(async () => {
          host.querySelector<HTMLButtonElement>(`.panel-rail-btn[data-rail-id="${id}"]`)!.click();
        });
      }
      expect(host.querySelector('.layers-panel')).toBeNull();
      expect(host.querySelector('.panel-rail.is-standalone')).not.toBeNull();

      await act(async () => { root.unmount(); });
    });

    it(`handles ogs:panel-focus-module and ogs:designer-panel by expanding and stacking (${width}px)`, async () => {
      setupCollapsed(width);
      const root = createRoot(host);
      await act(async () => {
        root.render(createElement(LayersPanel, { sessionId: 's1', doc: makeDoc(), selectedCurve: null }));
      });

      await act(async () => {
        window.dispatchEvent(new CustomEvent('ogs:panel-focus-module', { detail: 'layers' }));
      });
      expect(host.querySelector('.layers-panel')).not.toBeNull();
      expect(host.querySelector('.dock-module[data-module="layers"]')).not.toBeNull();

      await act(async () => {
        window.dispatchEvent(new CustomEvent('ogs:designer-panel', { detail: 'adjust' }));
      });
      expect(host.querySelector('.dock-module[data-module="layers"]')).not.toBeNull();
      expect(host.querySelector('.dock-module[data-module="adjust"]')).not.toBeNull();

      await act(async () => { root.unmount(); });
    });
  }

  it('hover-peek previews without mutating openModules, and saved floating module toggles as floating', async () => {
    setupCollapsed(1400, {
      openModules: [],
      lastFloating: { adjust: { x: 100, y: 100, w: 296, h: 380, z: 10 } },
    });

    const root = createRoot(host);
    await act(async () => {
      root.render(createElement(LayersPanel, { sessionId: 's1', doc: makeDoc(), selectedCurve: null }));
    });

    // Hover-peek 'layers' shows .is-peek without mutating saved openModules.
    const layersBtn = host.querySelector<HTMLButtonElement>('.panel-rail-btn[data-rail-id="layers"]')!;
    await act(async () => {
      layersBtn.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(host.querySelector('.layers-panel.is-peek')).not.toBeNull();
    expect(host.querySelector('.dock-module[data-module="layers"]')).not.toBeNull();
    const storedAfterHover = JSON.parse(localStorage.getItem(PANEL_LAYOUT_KEY)!) as PanelLayout;
    expect(storedAfterHover.openModules).toEqual([]);

    // Clicking saved floating module 'adjust' toggles it in floating dialog, NOT docked.
    await act(async () => {
      host.querySelector<HTMLButtonElement>('.panel-rail-btn[data-rail-id="adjust"]')!.click();
    });
    expect(host.querySelector('.floating-module[data-floating-module="adjust"]')).not.toBeNull();
    const storedAfterFloat = JSON.parse(localStorage.getItem(PANEL_LAYOUT_KEY)!) as PanelLayout;
    expect(storedAfterFloat.floating.adjust).toBeDefined();
    expect(localStorage.getItem('ogs:layers-collapsed')).toBe('true');

    // Clicking again closes floating without docking.
    await act(async () => {
      host.querySelector<HTMLButtonElement>('.panel-rail-btn[data-rail-id="adjust"]')!.click();
    });
    expect(host.querySelector('.floating-module[data-floating-module="adjust"]')).toBeNull();
    expect(host.querySelector('.dock-module[data-module="adjust"]')).toBeNull();

    await act(async () => { root.unmount(); });
  });
});

describe('retainedPage layerPaintMargin, padBox, and RetainedPage integration', () => {
  it('computes generous margin for thick vector strokes, markers, blur, freehand strokes, and scale', () => {
    const baseVec = {
      id: 'v1', name: 'V', type: 'vector', visible: true, opacity: 1, blendMode: 'normal',
      shapes: [{ id: 's1', kind: 'line', x1: 100, y1: 100, x2: 200, y2: 100, stroke: '#111', strokeWidth: 12 }],
    } as unknown as Layer;
    expect(layerPaintMargin(baseVec)).toBeGreaterThanOrEqual(34);

    const arrowVec = {
      ...baseVec,
      shapes: [{ id: 's1', kind: 'line', x1: 100, y1: 100, x2: 200, y2: 100, stroke: '#111', strokeWidth: 40, markerStart: 'arrow', markerEnd: 'arrow', blur: 8 }],
    } as unknown as Layer;
    // 40*4 + 3*8 + 4 = 188
    expect(layerPaintMargin(arrowVec)).toBe(188);

    const scaledVec = {
      ...arrowVec,
      transform: [2, 0, 0, 2, 0, 0] as [number, number, number, number, number, number],
    } as unknown as Layer;
    expect(layerPaintMargin(scaledVec)).toBe(376);

    const strokeVec = {
      id: 'v2', name: 'Brush', type: 'vector', visible: true, opacity: 1, blendMode: 'normal',
      shapes: [],
      strokes: [{ id: 'st1', size: 25, color: '#000', points: [] }],
    } as unknown as Layer;
    expect(layerPaintMargin(strokeVec)).toBe(54);
  });

  it('computes proportional padding for text layers with large fontSize and scale', () => {
    const textLayer = {
      id: 't1', name: 'Text', type: 'text', visible: true, opacity: 1, blendMode: 'normal',
      x: 50, y: 50, width: 200, height: 100, fontSize: 120, text: 'Hg',
      transform: [2, 0, 0, 2, 0, 0] as [number, number, number, number, number, number],
    } as unknown as Layer;
    // ceil(120 * 0.4) = 48, * 2 = 96
    expect(layerPaintMargin(textLayer)).toBe(96);
  });

  it('padBox handles null and pad=0 without mutating', () => {
    expect(padBox(null, 20)).toBeNull();
    const box = { x: 10, y: 20, w: 30, h: 40 };
    expect(padBox(box, 0)).toBe(box);
    expect(padBox(box, 15)).toEqual({ x: -5, y: 5, w: 60, h: 70 });
  });

  it('RetainedPage widens dirty region when moving a vector layer with thick stroke so bleed pixels are cleared', () => {
    const makeVec = (x1: number, x2: number): Extract<Layer, { type: 'vector' }> => ({
      id: 'v-move',
      name: 'Thick',
      type: 'vector',
      visible: true,
      opacity: 1,
      blendMode: 'normal',
      shapes: [{ id: 's1', kind: 'rect', x: x1, y: 200, w: x2 - x1, h: 40, stroke: '#000', strokeWidth: 40 }],
    } as unknown as Extract<Layer, { type: 'vector' }>);

    const l1 = makeVec(200, 280);
    const l2 = makeVec(400, 480);
    const boxOf = (l: Layer): Rect | null => {
      const b = padBox(layerBox(l), layerPaintMargin(l));
      return b ? { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h } : null;
    };

    const W = 800;
    const H = 600;
    const retained = new RetainedPage<{ id: string }>();
    let curLayer = l1;
    const ops: PageOps<{ id: string }> = {
      compose: () => ({ id: curLayer.id }),
      blit: () => {},
    };

    const memoFor = (l: Extract<Layer, { type: 'vector' }>): FrameMemo => ({
      W, H, scale: 1, background: '#fff', fontEpoch: 0, base: null,
      steps: [stepSig({ t: 'draw', layer: l }, 1, boxOf, () => [])],
    });

    retained.frame(memoFor(l1), ops);
    curLayer = l2;
    retained.frame(memoFor(l2), ops);

    expect(retained.lastPlan?.kind).toBe('region');
    if (retained.lastPlan?.kind === 'region') {
      const rawBox1 = layerBox(l1)!;
      // Dirty region must extend beyond rawBox1 by layerPaintMargin(l1) to wipe thick stroke bleed.
      expect(retained.lastPlan.rect.x0).toBeLessThanOrEqual(rawBox1.x - layerPaintMargin(l1));
      expect(retained.lastPlan.rect.y0).toBeLessThanOrEqual(rawBox1.y - layerPaintMargin(l1));
      expect(retained.lastPlan.rect.x1).toBeGreaterThanOrEqual(rawBox1.x + rawBox1.w + 200 + layerPaintMargin(l2));
    }
  });
});
