// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createDoc } from '../src/engine/design/doc';
import { addDoc, getDoc } from '../src/engine/design/docActions';
import { addPageAction, arrangePagesAction } from '../src/engine/design/pageOps';
import { pagesOf } from '../src/engine/design/pages';
import { PagesStrip } from '../src/components/designer/PagesStrip';
import { drawPagePapers } from '../src/components/designer/stagePages';
import * as stageSprites from '../src/components/designer/stageSprites';
import { useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

let host: HTMLDivElement | null = null;
let root: Root | null = null;

function mount(node: React.ReactNode) {
  if (!host) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  act(() => { root!.render(node); });
  return host;
}

function seedSession() {
  const sid = 'sess-ui5-b4';
  useStore.setState({
    activeSessionId: sid,
    sessions: {
      [sid]: {
        id: sid, title: 'UI5 B4', titleLocked: false, createdAt: Date.now(), updatedAt: Date.now(),
        pinned: false, feed: [], graph: { nodes: [], edges: [] }, docs: [], activeDocId: null, agents: {},
      } as never,
    },
    library: [],
  });
  return sid;
}

describe('UI5 Block 4 — Polish (PagesStrip wheel, arrangePages explicit gap, crisp page shadow)', () => {
  let sid: string;
  beforeEach(() => { sid = seedSession(); });
  afterEach(() => {
    vi.restoreAllMocks();
    if (root) { act(() => root!.unmount()); root = null; }
    if (host) { host.remove(); host = null; }
  });

  it('4.1: PagesStrip wheel lets canvas zoom/pan through when not overflowing, and scrolls horizontally when overflowing', () => {
    const doc = createDoc('WheelDoc', 400, 400, '#ffffff');
    addDoc(sid, doc);
    addPageAction(sid, doc.id, { x: 420, y: 0, width: 400, height: 400 });

    const container = mount(createElement(PagesStrip, { sessionId: sid, doc: getDoc(sid, doc.id)! }));
    const strip = container.querySelector('.pages-strip') as HTMLDivElement;
    expect(strip).toBeTruthy();

    // Case 1: NOT overflowing (scrollWidth === clientWidth) -> wheel bubbles to parent (canvas zoom/pan works!)
    Object.defineProperty(strip, 'scrollWidth', { configurable: true, value: 300 });
    Object.defineProperty(strip, 'clientWidth', { configurable: true, value: 300 });
    const parentWheel = vi.fn();
    container.addEventListener('wheel', parentWheel);

    const ev1 = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 60 });
    strip.dispatchEvent(ev1);
    expect(parentWheel).toHaveBeenCalledTimes(1);
    expect(ev1.defaultPrevented).toBe(false);

    // Case 2: Overflowing (scrollWidth > clientWidth) -> wheel is captured and scrolls strip horizontally
    Object.defineProperty(strip, 'scrollWidth', { configurable: true, value: 800 });
    Object.defineProperty(strip, 'clientWidth', { configurable: true, value: 300 });
    strip.scrollLeft = 0;

    const ev2 = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 60 });
    strip.dispatchEvent(ev2);
    expect(parentWheel).toHaveBeenCalledTimes(1); // stopped!
    expect(ev2.defaultPrevented).toBe(true);
    expect(strip.scrollLeft).toBe(60);
  });

  it('4.2: arrangePagesAction respects explicit gap in grid and spreads layouts', () => {
    const doc = createDoc('GapDoc', 200, 100, '#ffffff');
    addDoc(sid, doc);
    addPageAction(sid, doc.id);
    addPageAction(sid, doc.id);
    addPageAction(sid, doc.id);

    // Explicit gap = 10 in grid -> col 2 at x = 210, row 2 at y = 110
    arrangePagesAction(sid, doc.id, 'grid', 10, true);
    const gridPages = pagesOf(getDoc(sid, doc.id)!);
    expect(gridPages[1].x).toBe(210);
    expect(gridPages[2].y).toBe(110);

    // Explicit gap = 12 in spreads -> row 2 at y = 100 + 12 = 112
    arrangePagesAction(sid, doc.id, 'spreads', 12, true);
    const spreadPages = pagesOf(getDoc(sid, doc.id)!);
    expect(spreadPages[1].y).toBe(112);
  });

  it('4.3: drawPagePapers keeps shadow blur tight at low zoom (no /zoom blowup) and never fills white under transparent pages', () => {
    vi.spyOn(stageSprites, 'checkerTile').mockReturnValue({} as HTMLCanvasElement);
    const doc = createDoc('ShadowDoc', 500, 500, null);
    addDoc(sid, doc);

    const blurs: number[] = [];
    const fills: string[] = [];
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      createPattern: vi.fn(() => null),
      setTransform: vi.fn(),
      fillRect: vi.fn(() => {
        blurs.push(ctx.shadowBlur);
        fills.push(String(ctx.fillStyle));
      }),
      shadowColor: '',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      fillStyle: '',
    };

    drawPagePapers(ctx as unknown as CanvasRenderingContext2D, doc, { x: 0, y: 0, zoom: 0.2 }, { dpr: 1, off: 0 });
    expect(Math.max(...blurs)).toBeLessThanOrEqual(16);
    expect(fills).not.toContain('#ffffff');
  });
});
