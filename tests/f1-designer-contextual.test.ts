// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('../src/engine/color/lcmsEngine', () => ({}));
vi.mock('../src/engine/color/proofEngine', () => ({}));
vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { computeContextualStripPos, ContextualActionStrip } from '../src/components/designer/ContextualActionStrip';
import { DocumentMenu } from '../src/components/designer/DocumentMenu';
import { ToolDock } from '../src/components/designer/ToolDock';
import { ToolHelpLine } from '../src/components/designer/ToolHelp';
import { addDoc, addEmptyLayer, addTextLayer, addVectorLayer, getDoc, setActiveLayer } from '../src/engine/design/actions';
import { createDoc } from '../src/engine/design/doc';
import { setObjectPick } from '../src/engine/design/objectSelection';
import { setUi, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
}
HTMLCanvasElement.prototype.getContext = (() => ({
  font: '',
  measureText: (s: string) => ({ width: s.length * 8, actualBoundingBoxAscent: 12, actualBoundingBoxDescent: 4 }),
  getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(Math.max(4, w * h * 4)) }),
  putImageData() {},
  clearRect() {}, fillRect() {}, drawImage() {}, save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
})) as unknown as typeof HTMLCanvasElement.prototype.getContext;
const initialUi = useStore.getState().ui;

let root: Root;
let host: HTMLDivElement;
let sid: string;
let docId: string;

beforeEach(() => {
  localStorage.clear();
  sid = useStore.getState().activeSessionId;
  const doc = createDoc('CtxTest', 800, 600);
  docId = doc.id;
  addDoc(sid, doc);
  setUi({ tool: 'move', selectMode: 'objects', toolHelp: undefined, designerCropActive: false });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  useStore.setState({ ui: initialUi });
});

describe('computeContextualStripPos', () => {
  const view = { x: 0, y: 0, zoom: 1 };
  const size = { w: 1000, h: 700 };

  it('places the strip 12px (0.75rem) above the projected AABB when room allows', () => {
    const pos = computeContextualStripPos({ x: 200, y: 200, w: 200, h: 120 }, view, size, false);
    expect(pos.placement).toBe('above');
    expect(pos.left).toBe(300);
    expect(pos.top).toBe(200 - 38 - 12);
  });

  it('flips 12px below the AABB when too close to TopBar', () => {
    const pos = computeContextualStripPos({ x: 200, y: 20, w: 200, h: 100 }, view, size, false);
    expect(pos.placement).toBe('below');
    expect(pos.top).toBe(120 + 12);
  });

  it('parks centered at top when pinned', () => {
    const pos = computeContextualStripPos({ x: 200, y: 200, w: 200, h: 120 }, view, size, true);
    expect(pos.placement).toBe('pinned');
    expect(pos.left).toBe(500);
    expect(pos.top).toBe(12);
  });
});

describe('ContextualActionStrip', () => {
  const view = { x: 0, y: 0, zoom: 1 };
  const size = { w: 1000, h: 700 };
  const tBox = { x: 200, y: 200, w: 240, h: 120 };

  it('renders Font, Weight, Size, Color, Align and Pin for a selected Text layer', async () => {
    const textId = addTextLayer(sid, docId, 'Hello', { x: 200, y: 200, width: 200 }, {})!;
    setActiveLayer(sid, docId, textId);
    await act(async () => {
      root.render(createElement(ContextualActionStrip, { sessionId: sid, doc: getDoc(sid, docId)!, view, size, tBox, dragging: false }));
    });
    const strip = host.querySelector('.contextual-action-strip')!;
    expect(strip).toBeTruthy();
    expect(strip.classList.contains('is-hidden')).toBe(false);
    const text = strip.textContent ?? '';
    expect(text).toContain('Font');
    expect(text).toContain('Weight');
    expect(text).toContain('Size');
    expect(text).toContain('Align');
    expect(strip.querySelector('[aria-label="Pin contextual strip"]')).toBeTruthy();
  });

  it('auto-hides during drag/paint and toggles Pin state', async () => {
    const textId = addTextLayer(sid, docId, 'DragMe', { x: 200, y: 200, width: 200 }, {})!;
    setActiveLayer(sid, docId, textId);
    await act(async () => {
      root.render(createElement(ContextualActionStrip, { sessionId: sid, doc: getDoc(sid, docId)!, view, size, tBox, dragging: true }));
    });
    expect(host.querySelector('.contextual-action-strip')!.classList.contains('is-hidden')).toBe(true);
    await act(async () => {
      root.render(createElement(ContextualActionStrip, { sessionId: sid, doc: getDoc(sid, docId)!, view, size, tBox, dragging: false }));
    });
    const pinBtn = host.querySelector<HTMLButtonElement>('[aria-label="Pin contextual strip"]')!;
    await act(async () => pinBtn.click());
    expect(host.querySelector('.contextual-action-strip')!.classList.contains('is-pinned')).toBe(true);
  });

  it('renders Fill, Stroke, Width and Radius for a selected rectangle shape', async () => {
    const vId = addVectorLayer(sid, docId, [{ type: 'rect', x: 200, y: 200, w: 120, h: 80, fill: '#d8ff3a', stroke: '#ffffff', strokeWidth: 2, radius: 8 }], 'Shapes')!;
    const layer = getDoc(sid, docId)!.layers.find((l) => l.id === vId)!;
    const shapeId = layer.type === 'vector' ? layer.shapes[0].id : '';
    setActiveLayer(sid, docId, vId);
    setObjectPick(docId, { layerId: vId, ids: [shapeId] });
    await act(async () => {
      root.render(createElement(ContextualActionStrip, { sessionId: sid, doc: getDoc(sid, docId)!, view, size, tBox, dragging: false }));
    });
    const strip = host.querySelector('.contextual-action-strip')!;
    expect(strip.textContent).toContain('Fill');
    expect(strip.textContent).toContain('Stroke');
    expect(strip.textContent).toContain('Width');
    expect(strip.textContent).toContain('Radius');
  });

  it('renders Develop, Crop, Remove BG and Remove object for a Raster layer without any persona switch', async () => {
    const rasterId = addEmptyLayer(sid, docId, 'raster')!;
    setActiveLayer(sid, docId, rasterId);
    const panels: string[] = [];
    const onPanel = (e: Event) => panels.push((e as CustomEvent<string>).detail);
    window.addEventListener('ogs:designer-panel', onPanel);
    try {
      await act(async () => {
        root.render(createElement(ContextualActionStrip, { sessionId: sid, doc: getDoc(sid, docId)!, view, size, tBox, dragging: false }));
      });
      const btns = [...host.querySelectorAll<HTMLButtonElement>('.contextual-action-strip button')];
      const labels = btns.map((b) => b.textContent?.trim());
      expect(labels).toEqual(expect.arrayContaining(['Develop', 'Crop', 'Remove BG', 'Remove object']));
      await act(async () => btns.find((b) => b.textContent?.includes('Develop'))!.click());
      expect(panels).toContain('props');
      await act(async () => btns.find((b) => b.textContent?.includes('Crop'))!.click());
      expect(useStore.getState().ui.designerCropActive).toBe(true);
    } finally {
      window.removeEventListener('ogs:designer-panel', onPanel);
    }
  });
});

describe('Designer cleanup (DocumentMenu Export & ToolHelp default)', () => {
  it('DocumentMenu includes Import, Export, Document setup (Page + Color), and excludes Guides & rulers', async () => {
    const sources: Array<unknown> = [];
    let uploads = 0;
    const onExport = (e: Event) => { sources.push((e as CustomEvent).detail); };
    const onUpload = () => { uploads += 1; };
    window.addEventListener('ogs:designer-export', onExport);
    window.addEventListener('ogs:upload', onUpload);
    try {
      await act(async () => {
        root.render(createElement(DocumentMenu, { sessionId: sid, doc: getDoc(sid, docId), busy: false, setBusy: () => undefined }));
      });
      await act(async () => host.querySelector<HTMLButtonElement>('.topbar-doc-btn')!.click());
      const menu = document.querySelector<HTMLElement>('.topbar-touch-menu')!;
      expect(menu.querySelector('.pc-menu-label')?.textContent).toBe('Document setup');

      const menuItems = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
      const labels = menuItems.map((b) => b.textContent ?? '');
      expect(labels.some((t) => t.includes('Import image / SVG…'))).toBe(true);
      expect(labels.some((t) => t.includes('Guides & rulers'))).toBe(false);

      const pageItem = menuItems.find((b) => b.textContent?.includes('Page & background'))!;
      expect(pageItem).toBeTruthy();
      expect(pageItem.querySelector('.lucide-frame')).not.toBeNull();
      expect(pageItem.querySelector('.lucide-crop')).toBeNull();
      expect(menuItems.some((b) => b.textContent?.includes('Color & Soft-Proof'))).toBe(true);

      await act(async () => document.querySelector<HTMLButtonElement>('.designer-doc-import')!.click());
      expect(uploads).toBe(1);

      await act(async () => host.querySelector<HTMLButtonElement>('.topbar-doc-btn')!.click());
      const exportItem = document.querySelector<HTMLButtonElement>('.designer-doc-export')!;
      expect(exportItem).toBeTruthy();
      expect(exportItem.textContent).toContain('Export');
      await act(async () => exportItem.click());
      expect(sources).toEqual([{ source: 'document' }]);
    } finally {
      window.removeEventListener('ogs:designer-export', onExport);
      window.removeEventListener('ogs:upload', onUpload);
    }
  });

  it('ToolHelpLine is folded by default and opens when toolHelp is enabled', async () => {
    await act(async () => root.render(createElement(ToolHelpLine)));
    expect(host.querySelector('.tool-help')).toBeNull();
    await act(async () => { setUi({ toolHelp: true }); root.render(createElement(ToolHelpLine)); });
    expect(host.querySelector('.tool-help')).toBeTruthy();
  });

  it('ToolsGridButton shows the Bézier pen and hides unavailable variants', async () => {
    const slot = document.createElement('div');
    host.append(slot);
    await act(async () => {
      root.render(createElement(ToolDock, { sessionId: sid, doc: getDoc(sid, docId)!, designer: true, optionsSlot: slot }));
    });
    const toolsBtn = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.getAttribute('aria-label')?.startsWith('Tools · '))!;
    expect(toolsBtn).toBeTruthy();
    await act(async () => toolsBtn.click());
    const cells = [...document.querySelectorAll('.tools-grid-pop .menu-item')].map((b) => b.textContent);
    expect(cells).toEqual(expect.arrayContaining(['Brush', 'Pencil', 'Lineart', 'Bezier pen', 'Eraser']));
    for (const planned of ['Cutter', 'Sculpt', 'Blur']) expect(cells).not.toContain(planned);
  });
});
