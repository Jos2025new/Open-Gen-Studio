// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
  peekAssetUrl: () => undefined,
  loadAssetUrl: async () => undefined,
}));
const keys = vi.hoisted(() => ({ designerKey: vi.fn() }));
vi.mock('../src/components/designer/designerKeys', async (orig) => ({ ...(await orig<typeof import('../src/components/designer/designerKeys')>()), designerKey: keys.designerKey }));
const file = vi.hoisted(() => ({ importDesignFiles: vi.fn(async () => undefined), runDesignOutput: vi.fn(async () => undefined) }));
vi.mock('../src/components/designer/designerFile', async (orig) => ({ ...(await orig<typeof import('../src/components/designer/designerFile')>()), ...file }));
const download = vi.hoisted(() => ({
  preview: vi.fn(async () => new Blob(['png'], { type: 'image/png' })),
  prepare: vi.fn(async () => ({
    files: [{ name: 'design.jpg', mime: 'image/jpeg', bytes: new Blob(['jpeg'], { type: 'image/jpeg' }) }],
    notices: [],
  })),
  deliver: vi.fn(() => 'design.jpg'),
}));
vi.mock('../src/engine/design/exportDesign', async (original) => ({
  ...await original<typeof import('../src/engine/design/exportDesign')>(),
  prepareDesignExport: download.prepare,
  prepareDesignPreview: download.preview,
  deliverDesignExport: download.deliver,
}));
const upload = vi.hoisted(() => ({ uploadFiles: vi.fn(async () => [] as string[]) }));
vi.mock('../src/engine/actions', async (orig) => ({ ...(await orig<typeof import('../src/engine/actions')>()), ...upload }));

import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { StudioBoard } from '../src/components/studio/StudioBoard';
import { EMBEDDED_TOOLS } from '../src/components/studio/EmbeddedDesigner';
import { Stage } from '../src/components/designer/Stage';
import { getStudioBoard, reloadStudioBoard, setStudioBoard } from '../src/lib/studioBoard';
import { addEmptyLayer, newBlankDoc } from '../src/engine/design/actions';
import { setDoc, setUi, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let sid: string;
const q = (s: string) => host.querySelector<HTMLElement>(s);
const render = (el: ReturnType<typeof createElement>) => act(() => root.render(el));
const doc = () => { const s = useStore.getState().sessions[sid]; return s.docs.find((d) => d.id === s.activeDocId)!; };
let seenZoom: number[] = [];
const onView = (e: Event) => seenZoom.push((e as CustomEvent<number>).detail);

beforeEach(() => {
  const noop: unknown = new Proxy(function () {}, { get: (_t, k) => (k === 'canvas' ? document.createElement('canvas') : k === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : noop), apply: () => noop, set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => noop) as never);
  vi.stubGlobal('DOMMatrix', class { translate() { return this; } });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 600 });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 });
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
  localStorage.clear(); reloadStudioBoard();
  sid = useStore.getState().activeSessionId;
  useStore.setState((s) => ({ sessions: { ...s.sessions, [sid]: { ...s.sessions[sid], docs: [], activeDocId: null } } }));
  newBlankDoc(sid, { label: 'Square', width: 1000, height: 1000 });
  seenZoom = [];
  window.addEventListener('ogs:designer-view', onView);
  keys.designerKey.mockClear();
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { window.removeEventListener('ogs:designer-view', onView); act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

describe('the Designer view of the Studio board', () => {
  it('is enabled, mounts the embedded Designer with a top bar and a bottom bar, and keeps the workspace', () => {
    setStudioBoard({ view: 'assets' });
    render(createElement(StudioBoard));
    const tab = [...host.querySelectorAll<HTMLButtonElement>('.studio-view')][2];
    expect(tab.textContent).toBe('Designer');
    expect(tab.disabled).toBe(false);
    const ws = useStore.getState().ui.workspace;
    act(() => tab.click());
    expect(getStudioBoard().view).toBe('designer');
    expect(useStore.getState().ui.workspace).toBe(ws);
    expect(q('.studio-designer .stage')).not.toBeNull();
    for (const label of ['File', 'New design', 'Pages', 'Download / Export', 'More actions', 'Undo', 'Redo', 'Select (Auto-select)', 'Elements & shapes', 'Lineart', 'Eraser', 'Text', 'Opacity', 'Layers']) {
      expect(q(`[aria-label="${label}"]`), label).not.toBeNull();
    }
    expect(q('[aria-label^="Pan"]')).not.toBeNull();
    expect(q('.studio-designer-bar .zoom-pill-wrap')).not.toBeNull();
    expect(q('.studio-canvas-tools')).toBeNull();
    expect(q('.studio-palette .studio-dock-row')).not.toBeNull();
    for (const sel of ['.designer-view', '.layers-panel', '.document-picker', '.studio-layers']) expect(q(sel), sel).toBeNull();
    expect([...EMBEDDED_TOOLS]).toEqual(expect.arrayContaining(['move', 'hand', 'lineart', 'eraser', 'text', 'rect', 'ellipse', 'line']));
    for (const no of ['brush', 'fill', 'select', 'ruler', 'eyedropper', 'gradient']) expect(EMBEDDED_TOOLS.has(no as never), no).toBe(false);
  });
  it('the Layers popover lists layers: eye hides, click selects, and Delete is disabled on locked layers', () => {
    addEmptyLayer(sid, doc().id, 'raster');
    const second = addEmptyLayer(sid, doc().id, 'raster')!;
    setStudioBoard({ view: 'designer' });
    render(createElement(StudioBoard));
    expect(document.querySelector('.studio-layers')).toBeNull();
    act(() => q('[aria-label="Layers"]')!.click());
    const rows = document.querySelectorAll('.studio-layer');
    expect(rows.length).toBe(doc().layers.length);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    act(() => document.querySelector<HTMLElement>('.studio-layer [aria-label^="Hide"]')!.click());
    expect(doc().layers.filter((l) => !l.visible).length).toBe(1);
    act(() => document.querySelector<HTMLElement>('.studio-layer [aria-label^="Lock"]')!.click());
    expect(document.querySelector<HTMLButtonElement>('.studio-layer [aria-label^="Delete"]')?.disabled).toBe(true);
    act(() => document.querySelectorAll<HTMLElement>('.studio-layer-name')[rows.length - 1].click());
    expect(doc().activeLayerId).not.toBe(second);
  });
  it('edits picked shape opacity/stroke with Undo and supports picked Lineart strokes in Select mode', async () => {
    const { setObjectPick } = await import('../src/engine/design/objectSelection');
    const { undoDoc } = await import('../src/engine/design/actions');
    const { newStroke } = await import('../src/engine/design/strokes');
    const { EmbeddedDesignerBar } = await import('../src/components/studio/EmbeddedDesignerBar');
    const shape1 = { id: 'sh1', type: 'rect' as const, x: 10, y: 10, w: 100, h: 100, fill: '#3b82f6', stroke: '#ffffff', strokeWidth: 4, strokeToken: { kit: 'k1', token: 't1', value: '#ffffff' }, radius: 0 };
    const shape2 = { id: 'sh2', type: 'rect' as const, x: 140, y: 10, w: 100, h: 100, fill: '#ef4444', stroke: null, strokeWidth: 0, radius: 0 };
    const stroke1 = newStroke([[0, 0, 0.5], [50, 50, 0.5]], useStore.getState().ui.lineart, false);
    const lid = addEmptyLayer(sid, doc().id, 'vector')!;
    setDoc(sid, doc().id, (d) => ({
      ...d,
      layers: d.layers.map((l) => (l.id === lid && l.type === 'vector' ? { ...l, shapes: [shape1, shape2], strokes: [stroke1] } : l)),
    }));
    setUi({ tool: 'move' });
    setObjectPick(doc().id, { layerId: lid, ids: ['sh1'] });
    function LiveBar() {
      const liveDoc = useStore((s) => s.sessions[sid].docs[0]);
      return createElement(EmbeddedDesignerBar, { sessionId: sid, doc: liveDoc });
    }
    render(createElement(LiveBar));

    // Change opacity on sh1 only (not sh2) and verify Undo reverts it.
    act(() => q('button[aria-label="Opacity"]')!.click());
    const opInput = document.querySelector<HTMLInputElement>('.popover input[type="range"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(opInput, '40');
      opInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const vecAfterOp = doc().layers.find((l) => l.id === lid)!;
    expect(vecAfterOp.type === 'vector' && vecAfterOp.shapes[0].fillOpacity).toBeCloseTo(0.4, 2);
    expect(vecAfterOp.type === 'vector' && vecAfterOp.shapes[1].fillOpacity).toBeUndefined();
    act(() => undoDoc(sid, doc().id));
    const vecAfterUndo = doc().layers.find((l) => l.id === lid)!;
    expect(vecAfterUndo.type === 'vector' && vecAfterUndo.shapes[0].fillOpacity).toBeUndefined();

    // Clear stroke via None and verify strokeToken is cleared too.
    act(() => q('button[aria-label="Stroke"]')!.click());
    act(() => document.querySelector<HTMLButtonElement>('.studio-stroke-clear')!.click());
    const vecNoStroke = doc().layers.find((l) => l.id === lid)!;
    expect(vecNoStroke.type === 'vector' && vecNoStroke.shapes[0].stroke).toBeNull();
    expect(vecNoStroke.type === 'vector' && vecNoStroke.shapes[0].strokeToken).toBeUndefined();

    // Pick Lineart stroke and verify Line size + Opacity are enabled.
    act(() => { setObjectPick(doc().id, { layerId: lid, ids: [stroke1.id] }); });
    expect((q('button[aria-label="Line size"]') as HTMLButtonElement | null)?.disabled).toBe(false);
    expect((q('button[aria-label="Opacity"]') as HTMLButtonElement | null)?.disabled).toBe(false);
    setObjectPick(doc().id, null);
  });
  it('the compact whiteboard bottom bar switches tools, opens Elements and Transparency, and disables Color on Eraser', () => {
    addEmptyLayer(sid, doc().id, 'raster');
    setStudioBoard({ view: 'designer' });
    render(createElement(StudioBoard));
    const tool = () => useStore.getState().ui.tool;
    const bar = q('.studio-palette')!;
    const pick = (label: string) => act(() => (bar.querySelector<HTMLElement>(`button[aria-label="${label}"]`)!).click());
    pick('Lineart');
    expect(tool()).toBe('lineart');
    expect(bar.querySelector('button[aria-haspopup][aria-label="Line size"]')).toBeTruthy();
    expect(bar.querySelector('button[aria-label^="Color · "]')).toBeTruthy();
    act(() => (bar.querySelector('button[aria-haspopup][aria-label="Line size"]') as HTMLElement).click());
    expect(bar.querySelector('button[aria-haspopup][aria-label="Line size"]')!.getAttribute('aria-expanded')).toBe('true');
    pick('Eraser');
    expect(tool()).toBe('eraser');
    expect((bar.querySelector('button[aria-label="Color"]') as HTMLButtonElement | null)?.disabled).toBe(true);
    pick('Text');
    expect(tool()).toBe('text');
    pick('Elements & shapes');
    expect(document.querySelector('.elements-card')).not.toBeNull();
    pick('Select (Auto-select)');
    expect(tool()).toBe('move');
    act(() => q('[aria-label^="Pan"]')!.click());
    expect(tool()).toBe('hand');
  });
  it('a tool left over from the full Designer is replaced by pick and move', () => {
    setUi({ tool: 'brush' });
    setStudioBoard({ view: 'designer' });
    render(createElement(StudioBoard));
    expect(useStore.getState().ui.tool).toBe('move');
  });
  it('without a design it says so instead of mounting a stage', () => {
    useStore.setState((s) => ({ sessions: { ...s.sessions, [sid]: { ...s.sessions[sid], docs: [], activeDocId: null } } }));
    setStudioBoard({ view: 'designer' });
    render(createElement(StudioBoard));
    expect(q('.stage')).toBeNull();
    expect(host.textContent).toContain('No design in this session yet');
  });
});

describe('keyboard scope', () => {
  const press = (target: EventTarget, init: KeyboardEventInit) => act(() => { target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })); });
  it('Ctrl+Z typed in the chat composer does not reach the board; after pressing inside the board it does', () => {
    setStudioBoard({ view: 'designer' });
    const chat = document.createElement('textarea');
    document.body.append(chat);
    render(createElement(StudioBoard));
    act(() => chat.focus());
    press(chat, { key: 'z', ctrlKey: true });
    expect(keys.designerKey).not.toHaveBeenCalled();
    act(() => { q('.studio-designer-bar')!.dispatchEvent(new Event('pointerdown', { bubbles: true })); });
    press(document.body, { key: 'z', ctrlKey: true });
    expect(keys.designerKey).toHaveBeenCalledTimes(1);
    expect(keys.designerKey.mock.calls[0][3]).toBe(EMBEDDED_TOOLS);
    act(() => { chat.blur(); chat.focus(); });
    press(chat, { key: 'Delete' });
    expect(keys.designerKey).toHaveBeenCalledTimes(1);
    chat.remove();
  });
  it('the embedded key set never opens another tool or the rulers', async () => {
    const real = await vi.importActual<typeof import('../src/components/designer/designerKeys')>('../src/components/designer/designerKeys');
    addEmptyLayer(sid, doc().id, 'raster');
    setUi({ tool: 'move', rulers: false });
    const d = doc();
    real.designerKey(new KeyboardEvent('keydown', { key: 'b' }), sid, d, EMBEDDED_TOOLS);
    real.designerKey(new KeyboardEvent('keydown', { key: 'R', shiftKey: true }), sid, d, EMBEDDED_TOOLS);
    expect(useStore.getState().ui.tool).toBe('move');
    expect(useStore.getState().ui.rulers).toBeFalsy();
    real.designerKey(new KeyboardEvent('keydown', { key: 'R', shiftKey: true }), sid, d);
    expect(useStore.getState().ui.rulers).toBe(true);
    setUi({ rulers: false });
  });
});

describe('image paste, copy and cut', () => {
  const pasteImage = (target: EventTarget) => {
    const ev = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'clipboardData', { value: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } });
    act(() => { target.dispatchEvent(ev); });
  };
  it('paste works with focus inside the board and never from the chat composer or outside it', () => {
    setStudioBoard({ view: 'designer' });
    upload.uploadFiles.mockClear();
    const chat = document.createElement('textarea');
    document.body.append(chat);
    render(createElement(StudioBoard));
    act(() => chat.focus());
    pasteImage(chat);
    expect(upload.uploadFiles).not.toHaveBeenCalled();
    act(() => { chat.blur(); document.body.focus(); });
    pasteImage(document.body);
    expect(upload.uploadFiles).not.toHaveBeenCalled();
    act(() => { q('.studio-designer-bar')!.dispatchEvent(new Event('pointerdown', { bubbles: true })); });
    pasteImage(q('.studio-designer')!);
    expect(upload.uploadFiles).toHaveBeenCalledTimes(1);
    act(() => { chat.blur(); chat.focus(); });
    pasteImage(chat);
    expect(upload.uploadFiles).toHaveBeenCalledTimes(1);
    chat.remove();
  });
  it('copy is handled by the same Designer clipboard code, gated by the focus guard', async () => {
    const real = await vi.importActual<typeof import('../src/components/designer/designerClipboard')>('../src/components/designer/designerClipboard');
    const off = real.designerClipboard(sid, doc(), () => false);
    const ev = new Event('copy', { bubbles: true, cancelable: true });
    act(() => { document.dispatchEvent(ev); });
    expect(ev.defaultPrevented).toBe(false);
    off();
  });
});

describe('top bar menus (Doc, New, Pages, Download, More)', () => {
  const menu = () => [...document.querySelectorAll<HTMLElement>('.popover [role="menuitem"], .popover button')];
  const item = (text: string) => menu().find((b) => b.textContent?.startsWith(text))!;
  beforeEach(() => { file.importDesignFiles.mockClear(); file.runDesignOutput.mockClear(); setStudioBoard({ view: 'designer' }); });
  it('exposes Doc switcher, New design, Pages, Download and More actions', () => {
    render(createElement(StudioBoard));
    expect(menu().length).toBe(0);
    act(() => q('[aria-label="More actions"]')!.click());
    for (const t of ['Import image', 'Save to Library']) expect(item(t), t).toBeDefined();
  });
  it('New uses the presets and creates a design; Doc trigger lists designs and selects one', () => {
    render(createElement(StudioBoard));
    act(() => q('[aria-label="New design"]')!.click());
    const before = useStore.getState().sessions[sid].docs.length;
    act(() => item('Landscape')!.click());
    expect(useStore.getState().sessions[sid].docs.length).toBe(before + 1);
    const first = useStore.getState().sessions[sid].docs[0].id;
    act(() => q('[aria-label="File"]')!.click());
    for (const t of ['New', 'Open', 'Import image', 'Save to Library', 'Export']) expect(item(t), t).toBeDefined();
    act(() => item('Open')!.click());
    const choices = document.querySelectorAll<HTMLElement>('.popover .document-choice');
    expect(choices.length).toBe(before + 1);
    act(() => choices[0].click());
    expect(useStore.getState().sessions[sid].activeDocId).toBe(first);
  });
  const openExport = () => {
    render(createElement(StudioBoard));
    act(() => q('[aria-label="Download / Export"]')!.click());
    return document.querySelector<HTMLElement>('.export-panel')!;
  };
  const button = (text: string, within: ParentNode = document) => [...within.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text)!;
  const tab = (name: string) => act(() => [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((b) => b.textContent?.trim() === name)!.click());
  const card = (name: string) => act(() => [...document.querySelectorAll<HTMLElement>('.new-doc-preset-card')].find((b) => b.textContent?.includes(name))!.click());
  const choose = (label: string, option: string) => {
    act(() => document.querySelector<HTMLElement>(`button[aria-label="${label}"], button[aria-label^="${label} · "]`)!.click());
    act(() => [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((b) => b.textContent?.startsWith(option))!.click());
  };
  const typeInto = (input: HTMLInputElement, value: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  it('opens the shared Export panel and changes options with the preset and format', () => {
    const panel = openExport();
    expect(panel.querySelectorAll('select').length).toBe(0);
    expect(panel.textContent).toContain('.PNG');
    tab('Share');
    card('WhatsApp');
    expect(panel.textContent).toContain('.JPG');
    tab('Advance');
    act(() => panel.querySelector<HTMLElement>('[aria-label="Format options"]')!.click());
    expect(document.querySelector('[aria-label="Quality"]')?.textContent).toContain('Compress');
    choose('Format', 'PDF');
    if (panel.querySelector('[aria-label="Format options"]')!.getAttribute('aria-expanded') !== 'true') act(() => panel.querySelector<HTMLElement>('[aria-label="Format options"]')!.click());
    choose('PDF page', 'Paper');
    expect(document.querySelector('[aria-label="Orientation"]')).not.toBeNull();
    expect(document.querySelector('[aria-label="Quality"]')).toBeNull();
  });
  it('debounces a thumbnail at the chosen width and prepares the named file only after Export', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:preview', revokeObjectURL: () => undefined });
    download.prepare.mockClear();
    download.preview.mockClear();
    try {
      const panel = openExport();
      tab('Advance');
      typeInto(panel.querySelector('[aria-label="Export width"]')!, '360');
      const filename = panel.querySelector<HTMLInputElement>('input[aria-label="Name"]')!;
      expect(filename.value).toBe(doc().name);
      typeInto(filename, 'Named export');
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });
      expect(download.preview).toHaveBeenCalledOnce();
      expect(download.preview).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ size: 'width', pixels: 360 }), {}, expect.anything());
      expect(download.prepare).not.toHaveBeenCalled();
      await act(async () => button('Export', panel).click());
      expect(download.prepare).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ size: 'width', pixels: 360 }), {}, expect.anything(), expect.anything(), 'Named export');
      expect(panel.textContent).toContain('KB');
      act(() => q('[aria-label="Download / Export"]')!.click());
      expect(document.querySelector('.export-panel')).toBeNull();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
  it('opens Export with Ctrl+Shift+E when the Designer board has focus', async () => {
    const real = await vi.importActual<typeof import('../src/components/designer/designerKeys')>('../src/components/designer/designerKeys');
    keys.designerKey.mockImplementationOnce(real.designerKey);
    render(createElement(StudioBoard));
    act(() => q('.studio-designer')!.focus());
    const key = new KeyboardEvent('keydown', { key: 'E', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true });
    act(() => q('.studio-designer')!.dispatchEvent(key));
    expect(key.defaultPrevented).toBe(true);
    expect(document.querySelector('.export-panel')).not.toBeNull();
  });
  it('remembers a successful download request and saves a custom preset in app settings', async () => {
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:test', revokeObjectURL: () => undefined });
    try {
      const panel = openExport();
      tab('Share');
      card('WhatsApp');
      await act(async () => button('Export', panel).click());
      expect(download.deliver).toHaveBeenCalledWith(expect.objectContaining({ name: 'design.jpg' }));
      expect(doc().lastExport?.settings).toMatchObject({ format: 'jpg', pixels: 1600, quality: 85 });
      tab('Advance');
      act(() => button('Save as preset').click());
      typeInto(document.querySelector('input[aria-label="Preset name"]')!, 'Small JPG');
      act(() => button('Save preset').click());
      expect(useStore.getState().settings.designExportPresets).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: 'Small JPG', settings: expect.objectContaining({ format: 'jpg', pixels: 1600 }) }),
      ]));
      act(() => q('[aria-label="Download / Export"]')!.click());
      act(() => q('[aria-label="Download / Export"]')!.click());
      tab('Advance');
      expect(document.querySelector('[aria-label="Export preset"]')!.textContent).toContain('WhatsApp');
      act(() => q('[aria-label="Download / Export"]')!.click());
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('Simple export page selector exports the chosen second page with custom filename and syncs after preset switch', async () => {
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:test', revokeObjectURL: () => undefined });
    try {
      const p1 = doc().activePageId ?? 'page-1';
      setDoc(sid, doc().id, (d) => ({
        ...d,
        activePageId: p1,
        pages: [{ id: 'page_2', name: 'Page 2', x: d.width + 64, y: 0, width: 640, height: 480, background: '#112233' }],
      }));
      const panel = openExport();
      const select = panel.querySelector<HTMLSelectElement>('select[aria-label="Page to export"]')!;
      expect(select).not.toBeNull();
      expect(select.value).toBe(p1);
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'page_2');
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(select.value).toBe('page_2');
      typeInto(panel.querySelector<HTMLInputElement>('input[aria-label="Name"]')!, 'Second Page Shot');
      download.prepare.mockClear();
      await act(async () => button('Export', panel).click());
      expect(download.prepare).toHaveBeenCalledWith(
        expect.objectContaining({ activePageId: 'page_2' }),
        expect.objectContaining({ format: 'png' }),
        {},
        expect.anything(),
        expect.anything(),
        'Second Page Shot',
      );
      tab('Share');
      card('WhatsApp');
      expect(select.value).toBe(p1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('recovers saved export settings and blocks a missing layer', () => {
    setDoc(sid, doc().id, (d) => ({ ...d, lastExport: { settings: { format: 'webp', size: 2, area: 'layer' }, target: 'missing' } }));
    const panel = openExport();
    expect(panel.textContent).toContain('.WEBP');
    expect(panel.querySelector('[role="alert"]')?.textContent).toContain('layer is unavailable');
    expect(button('Export', panel).disabled).toBe(true);
  });
  it('Save to Library and Import still call their existing actions', async () => {
    render(createElement(StudioBoard));
    act(() => q('[aria-label="More actions"]')!.click());
    act(() => item('Save to Library')!.click());
    expect(file.runDesignOutput).not.toHaveBeenCalled();
    await act(async () => { [...document.querySelectorAll<HTMLElement>('.popover button')].find((b) => b.textContent === 'Save')!.click(); });
    expect(file.runDesignOutput).toHaveBeenLastCalledWith(sid, doc().id, true);
    const input = q('input[type="file"]') as HTMLInputElement;
    const f = new File(['x'], 'a.png', { type: 'image/png' });
    Object.defineProperty(input, 'files', { value: [f], configurable: true });
    act(() => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(file.importDesignFiles).toHaveBeenCalledWith(sid, doc().id, [f]);
  });
});

describe('pending list', () => {
  it('records that keyboard layer delete is closed, and the covering test still presses Delete', async () => {
    const fs = await import('node:fs');
    expect(fs.readFileSync('docs/pendientes-gui.md', 'utf8')).toMatch(/designerKeys\.ts/);
    expect(fs.readFileSync('docs/pendientes-cerrados.md', 'utf8')).toMatch(/designerKeys\.ts/);
    expect(fs.readFileSync('src/components/designer/designerKeys.ts', 'utf8')).toContain("e.key === 'Delete'");
    expect(fs.readFileSync('tests/designer-keys.test.ts', 'utf8')).toMatch(/Delete/);
  });
});

describe('Stage fit reserve', () => {
  const zoomWith = (board?: { bottom: number }) => {
    seenZoom = [];
    render(createElement(Stage, { sessionId: sid, doc: doc(), selectedCurve: null, setSelectedCurve: () => undefined, board: board && { scope: createRef<HTMLElement>(), ...board } }));
    return seenZoom[seenZoom.length - 1];
  };
  it('comes from the props: a small reserve fits larger than the composer default', () => {
    const embedded = zoomWith({ bottom: 12 });
    act(() => root.render(createElement('div')));
    const full = zoomWith();
    act(() => root.render(createElement('div')));
    const tall = zoomWith({ bottom: 200 });
    expect(embedded).toBeCloseTo((600 - 48) / 1000, 3);
    expect(tall).toBeCloseTo((600 - 24 - 200) / 1000, 2);
    expect(embedded).toBeGreaterThan(full);
    expect(full).toBeGreaterThan(tall);
  });
});
