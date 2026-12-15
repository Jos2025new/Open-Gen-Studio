// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createDoc, newRasterLayer, newVectorLayer } from '../src/engine/design/doc';
import { addDoc, getDoc, mutateDoc } from '../src/engine/design/docActions';
import { addPageAction, selectPageAction } from '../src/engine/design/pageOps';
import { pagesOf } from '../src/engine/design/pages';
import { builderSet } from '../src/engine/design/shapeBuilderSet';
import { paintCandidate } from '../src/components/designer/StagePaintCommit';
import { text as textTool } from '../src/components/designer/tools/text';
import { eraser as eraserTool } from '../src/components/designer/tools/paint';
import { ShapeBuilder } from '../src/components/designer/ShapeBuilder';
import { readFileSync } from 'node:fs';
import { DEFAULT_TEXT_STYLE } from '../src/engine/storeBindings';
import { setUi, useStore } from '../src/store/store';
import type { TextLayer, VectorShape } from '../src/engine/types';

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
  const sid = 'sess-ui5-b3';
  useStore.setState({
    activeSessionId: sid,
    sessions: {
      [sid]: {
        id: sid, title: 'UI5 B3', titleLocked: false, createdAt: Date.now(), updatedAt: Date.now(),
        pinned: false, feed: [], graph: { nodes: [], edges: [] }, docs: [], activeDocId: null, agents: {},
      } as never,
    },
    library: [],
    ui: { ...useStore.getState().ui, toasts: [], text: { ...DEFAULT_TEXT_STYLE }, textColorCustom: false },
  });
  return sid;
}

function makeRect(id: string, x: number, y: number, w: number, h: number, fill: string): VectorShape {
  return { id, type: 'rect', x, y, w, h, radius: 0, fill, stroke: null, strokeWidth: 0 };
}

describe('UI5 Block 3 — Behavior (custom text color, Page 2 eraser, Shape Builder hover on active page)', () => {
  let sid: string;
  beforeEach(() => { sid = seedSession(); });
  afterEach(() => {
    vi.restoreAllMocks();
    if (root) { act(() => root!.unmount()); root = null; }
    if (host) { host.remove(); host = null; }
  });

  it('3.1: explicitly chosen white text stays white on a white page; untouched default still flips dark', () => {
    const doc = createDoc('WhitePaper', 600, 600, '#ffffff');
    addDoc(sid, doc);

    // Untouched default (#ffffff) on white page -> flips dark for legibility
    textTool.down({
      state: { sessionId: sid, doc, setEditingText: () => undefined, textStyle: { ...DEFAULT_TEXT_STYLE, color: '#ffffff' } } as never,
      current: getDoc(sid, doc.id)!,
      p: { x: 100, y: 100 },
    } as never);
    const first = getDoc(sid, doc.id)!.layers.find((l): l is TextLayer => l.type === 'text')!;
    expect(first.color).toBe('#141418');

    // User explicitly picks white -> stays #ffffff on a white page
    const doc2 = createDoc('WhitePaper2', 600, 600, '#ffffff');
    addDoc(sid, doc2);
    setUi({ text: { ...DEFAULT_TEXT_STYLE, color: '#ffffff' }, textColorCustom: true });
    textTool.down({
      state: { sessionId: sid, doc: doc2, setEditingText: () => undefined, textStyle: { ...DEFAULT_TEXT_STYLE, color: '#ffffff' } } as never,
      current: getDoc(sid, doc2.id)!,
      p: { x: 250, y: 250 },
    } as never);
    const second = getDoc(sid, doc2.id)!.layers.find((l): l is TextLayer => l.type === 'text')!;
    expect(second.color).toBe('#ffffff');
  });

  it('3.2: eraser on Page 2 resolves Page 2 raster layer or shows clear toast when Page 2 has no raster layer', () => {
    const doc = createDoc('TwoPages', 400, 400, '#ffffff');
    addDoc(sid, doc);
    const p2 = addPageAction(sid, doc.id, { x: 440, y: 0, width: 400, height: 400 })!;

    // Only Page 1 has a raster layer (active). Page 2 has NO raster layer yet.
    const r1 = newRasterLayer('Paint P1', { x: 0, y: 0, width: 400, height: 400 }, { width: 400, height: 400 });
    mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [r1], activeLayerId: r1.id }));

    const cur1 = getDoc(sid, doc.id)!;
    // Candidate on Page 2 must be null (NOT r1 on Page 1!)
    expect(paintCandidate(cur1, true, { x: p2.x + 100, y: 100 })).toBeNull();

    // Clicking eraser on Page 2 shows a clear toast mentioning Page 2
    eraserTool.down({
      state: { sessionId: sid, doc: cur1, blocked: null, drag: { current: null }, brush: { size: 20, opacity: 1, color: '#000' } } as never,
      current: cur1,
      act: r1,
      p: { x: p2.x + 100, y: 100 },
      e: { clientX: 540, clientY: 100, shiftKey: false, timeStamp: 1 },
    } as never);
    expect(useStore.getState().ui.toasts.some((t) => /Page 2/i.test(t.text))).toBe(true);

    // Now add a raster layer on Page 2 while keeping r1 (Page 1) active -> candidate on Page 2 must resolve r2!
    const r2 = newRasterLayer('Paint P2', { x: p2.x, y: p2.y, width: 400, height: 400 }, { width: 400, height: 400 });
    mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [r1, r2], activeLayerId: r1.id }));
    const cur2 = getDoc(sid, doc.id)!;
    expect(paintCandidate(cur2, true, { x: p2.x + 100, y: 100 })?.id).toBe(r2.id);
  });

  it('3.3: Shape Builder scopes to active page without selection and highlights hovered region before click', () => {
    const doc = createDoc('SB', 400, 400, '#ffffff');
    addDoc(sid, doc);
    const p2 = addPageAction(sid, doc.id, { x: 440, y: 0, width: 400, height: 400 })!;

    // Layer 1 (active) has 2 overlapping shapes on Page 1; Layer 2 has 2 overlapping shapes on Page 2.
    const l1 = newVectorLayer('P1 Shapes');
    l1.shapes = [makeRect('p1a', 20, 20, 120, 120, '#ff0000'), makeRect('p1b', 80, 60, 120, 120, '#00ff00')];
    const l2 = newVectorLayer('P2 Shapes');
    l2.shapes = [makeRect('p2a', p2.x + 20, 20, 120, 120, '#0066ff'), makeRect('p2b', p2.x + 80, 60, 120, 120, '#ffaa00')];
    mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [l1, l2], activeLayerId: l1.id }));
    selectPageAction(sid, doc.id, p2.id);

    const liveDoc = getDoc(sid, doc.id)!;
    expect(pagesOf(liveDoc)[1].id).toBe(p2.id);

    // Without any selection, Shape Builder must pick Page 2's shapes (NOT Page 1's active layer)!
    const set = builderSet(liveDoc, [], true);
    expect(set?.ids.sort()).toEqual(['p2a', 'p2b']);

    // Mount ShapeBuilder and hover over the overlap region on Page 2 -> renders .sb-face.is-hover BEFORE any click!
    const container = mount(createElement(ShapeBuilder, { sessionId: sid, doc: liveDoc, view: { x: 0, y: 0, zoom: 1 } }));
    const svg = container.querySelector('svg.shape-builder') as SVGSVGElement;
    expect(svg).toBeTruthy();
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 1200, height: 800, right: 1200, bottom: 800, x: 0, y: 0, toJSON: () => ({}) });

    act(() => {
      svg.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: p2.x + 100, clientY: 90 }));
    });
    const hovered = svg.querySelector('path.sb-face.is-hover');
    expect(hovered).toBeTruthy();
  });

  it('3.4: EmbeddedDesignerBar marks textColorCustom: true when text color is changed', () => {
    const src = readFileSync('src/components/studio/EmbeddedDesignerBar.tsx', 'utf8');
    expect(src).toMatch(/tool === 'text'[\s\S]*?textColorCustom:\s*true/);
  });
});
