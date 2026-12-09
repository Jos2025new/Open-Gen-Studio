// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Profiler, StrictMode, act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

const drawDocSpy = vi.fn();
vi.mock('../src/engine/design/render', async (orig) => {
  const actual = await orig<typeof import('../src/engine/design/render')>();
  return { ...actual, drawDoc: (...a: Parameters<typeof actual.drawDoc>) => { drawDocSpy(...a); return actual.drawDoc(...a); } };
});

import { getStageViewSnapshot, publishStageView, useStageViewSelector } from '../src/components/designer/stageViewBus';
import { ZoomPill } from '../src/components/designer/ZoomPill';
import { GuidesMenuButton } from '../src/components/designer/GuidesCard';
import { NavigatorModule } from '../src/components/designer/NavigatorModule';
import { clearInspectorIntent, consumeInspectorIntent, requestInspectorFocus } from '../src/components/designer/inspectorBus';
import { AiOpsModule, TransformModule } from '../src/components/designer/PanelExtraModules';
import { LayersPanel } from '../src/components/designer/LayersPanel';
import { CanvasSize } from '../src/components/designer/CanvasSize';
import { designerClipboard } from '../src/components/designer/designerClipboard';
import { DesignerWorkspace } from '../src/components/designer/DesignerWorkspace';
import { TopBar } from '../src/components/shell/TopBar';
import { TopBarRightMenu } from '../src/components/shell/TopBarHub';
import { addDoc, getDoc, mutateDoc } from '../src/engine/design/actions';
import { trimToContent } from '../src/engine/design/canvasSize';
import { createDoc, newRasterLayer, newVectorLayer } from '../src/engine/design/doc';
import { selectAll, setSelection } from '../src/engine/design/pixelSelection';
import { beginLiveStroke, commitEdit, getBuffer, setBuffer, touchRaster } from '../src/engine/design/raster';
import { createCanvas } from '../src/lib/media';
import { newSession, setUi, useStore } from '../src/store/store';
import type { DesignDoc, VectorLayer } from '../src/engine/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const roots: Array<{ root: Root; host: HTMLDivElement }> = [];
function mount(node: React.ReactElement) {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  roots.push({ root, host });
  act(() => root.render(node));
  return { host, rerender: (n: React.ReactElement) => act(() => root.render(n)), unmount: () => { act(() => root.unmount()); host.remove(); } };
}

function fakeCtx() {
  return {
    fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1,
    globalCompositeOperation: 'source-over', filter: 'none', imageSmoothingEnabled: true,
    save: vi.fn(), restore: vi.fn(), clearRect: vi.fn(), fillRect: vi.fn(), strokeRect: vi.fn(),
    drawImage: vi.fn(), scale: vi.fn(), translate: vi.fn(), rotate: vi.fn(),
    beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(),
    fill: vi.fn(), stroke: vi.fn(), clip: vi.fn(), rect: vi.fn(), roundRect: vi.fn(), setTransform: vi.fn(),
    getTransform: vi.fn(() => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })),
    getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h })),
    putImageData: vi.fn(),
  };
}

const rect = (name: string, x: number, y: number, w: number, h: number): VectorLayer =>
  newVectorLayer(name, [{ type: 'rect', x, y, w, h, fill: '#ff0000', stroke: null, strokeWidth: 0, radius: 0 }]);

afterEach(() => {
  while (roots.length) { const r = roots.pop()!; act(() => r.root.unmount()); r.host.remove(); }
  clearInspectorIntent();
  vi.useRealTimers();
  vi.restoreAllMocks();
  drawDocSpy.mockClear();
  delete document.documentElement.dataset.panelSide;
});

describe('Vector 1: useStageViewSelector + ZoomPill / GuidesMenuButton', () => {
  it('1a: switches docId prop under StrictMode without publishStageView', () => {
    const sid = newSession();
    const d1 = createDoc('Doc1', 600, 400), d2 = createDoc('Doc2', 600, 400);
    addDoc(sid, d1); addDoc(sid, d2); setUi({ rulers: true });
    publishStageView({ docId: d1.id, view: { zoom: 2, x: 10, y: 20, rotate: 45, flipX: true }, size: { w: 800, h: 600 }, fitMode: 'width' });

    const pair = (doc: DesignDoc) => createElement(StrictMode, null,
      createElement(ZoomPill, { docId: doc.id, variant: 'corner' }),
      createElement(GuidesMenuButton, { sessionId: sid, doc }),
    );
    const v = mount(pair(d1));
    expect(v.host.querySelector('.zoom-pill-btn')?.textContent).toContain('200%');
    expect(v.host.querySelector('.zoom-pill-cam')?.textContent).toContain('45°');
    expect(v.host.querySelector('.topbar-guides-btn')?.className).not.toContain('is-active');

    v.rerender(pair(d2));
    expect(v.host.querySelector('.zoom-pill-btn')?.textContent).toContain('100%');
    expect(v.host.querySelector('.zoom-pill-cam')).toBeNull();
    expect(v.host.querySelector('.topbar-guides-btn')?.className).toContain('is-active');

    v.rerender(pair(d1));
    expect(v.host.querySelector('.zoom-pill-btn')?.textContent).toContain('200%');
    expect(v.host.querySelector('.zoom-pill-cam')?.textContent).toContain('45°');
    expect(v.host.querySelector('.topbar-guides-btn')?.className).not.toContain('is-active');
  });

  it('1b: pure pan causes 0 extra renders in ZoomPill and GuidesMenuButton', () => {
    const sid = newSession();
    const doc = createDoc('PanDoc', 600, 400);
    addDoc(sid, doc);
    publishStageView({ docId: doc.id, view: { zoom: 1, x: 0, y: 0, rotate: 0 }, size: { w: 800, h: 600 } });

    let [zR, gR, sR] = [0, 0, 0];
    function Probe({ docId }: { docId: string }) {
      sR += 1;
      return createElement('span', { 'data-z': useStageViewSelector((s) => (s.docId === docId ? s.view.zoom : 1)) });
    }
    mount(createElement('div', null,
      createElement(Profiler, { id: 'z', onRender: () => { zR += 1; } }, createElement(ZoomPill, { docId: doc.id, variant: 'corner' })),
      createElement(Profiler, { id: 'g', onRender: () => { gR += 1; } }, createElement(GuidesMenuButton, { sessionId: sid, doc })),
      createElement(Probe, { docId: doc.id }),
    ));
    const [z0, g0, p0] = [zR, gR, sR];
    for (let i = 1; i <= 5; i++) act(() => publishStageView({ ...getStageViewSnapshot(), view: { zoom: 1, x: i * 25, y: -i * 15, rotate: 0 } }));
    expect([zR, gR, sR]).toEqual([z0, g0, p0]);

    act(() => publishStageView({ ...getStageViewSnapshot(), view: { zoom: 1.5, x: 125, y: -75, rotate: 0 } }));
    expect([zR, gR, sR]).toEqual([z0 + 1, g0, p0 + 1]);

    act(() => publishStageView({ ...getStageViewSnapshot(), view: { zoom: 1.5, x: 125, y: -75, rotate: 30 } }));
    expect([zR, gR]).toEqual([z0 + 2, g0 + 1]);
  });
});

describe('Vector 2: NavigatorModule drawDoc deps, live-paint & unmount cleanup', () => {
  it('2a: mutating doc.guides or doc.activeLayerId triggers 0 extra drawDoc calls', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx() as unknown as CanvasRenderingContext2D);
    const lA = rect('A', 10, 10, 50, 50), lB = rect('B', 80, 80, 50, 50);
    const base: DesignDoc = { ...createDoc('NavDeps', 400, 300), layers: [lA, lB], activeLayerId: lA.id, guides: { x: [], y: [] } };
    const v = mount(createElement(NavigatorModule, { doc: base }));
    expect(drawDocSpy).toHaveBeenCalledTimes(1);
    v.rerender(createElement(NavigatorModule, { doc: { ...base, guides: { x: [120], y: [80] } } }));
    expect(drawDocSpy).toHaveBeenCalledTimes(1);
    v.rerender(createElement(NavigatorModule, { doc: { ...base, activeLayerId: lB.id } }));
    expect(drawDocSpy).toHaveBeenCalledTimes(1);
  });

  it('2b: unmounting during paintingLive() cancels 100ms timer and zeroes offscreen cache', () => {
    vi.useFakeTimers();
    const created: HTMLCanvasElement[] = [];
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string, o?: ElementCreationOptions) => {
      const el = origCreate(tag, o);
      if (tag === 'canvas') created.push(el as HTMLCanvasElement);
      return el;
    }) as typeof document.createElement);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx() as unknown as CanvasRenderingContext2D);

    const v = mount(createElement(NavigatorModule, { doc: createDoc('NavUnmount', 400, 300) }));
    expect(drawDocSpy).toHaveBeenCalledTimes(1);
    const offscreen = created.find((c) => !c.isConnected)!;
    expect(offscreen.width).toBeGreaterThan(0);

    beginLiveStroke(createCanvas(32, 32), '#ff0000', 1, false);
    try {
      act(() => touchRaster());
      expect(drawDocSpy).toHaveBeenCalledTimes(1);
      act(() => vi.advanceTimersByTime(50));
      v.unmount();
      expect([offscreen.width, offscreen.height]).toEqual([0, 0]);
      act(() => vi.advanceTimersByTime(200));
      expect(drawDocSpy).toHaveBeenCalledTimes(1);
    } finally { act(() => commitEdit('none')); }
  });

  it('2c: deferred 100ms renderCache during paintingLive() must re-composite visible Navigator canvas', () => {
    vi.useFakeTimers();
    const visCtx = fakeCtx(), offCtx = fakeCtx();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      return (this.isConnected ? visCtx : offCtx) as unknown as CanvasRenderingContext2D;
    });
    mount(createElement(NavigatorModule, { doc: createDoc('NavLive', 400, 300) }));
    expect(drawDocSpy).toHaveBeenCalledTimes(1);
    const drawsBefore = visCtx.drawImage.mock.calls.length;

    beginLiveStroke(createCanvas(32, 32), '#00ff00', 1, false);
    try {
      act(() => touchRaster());
      const drawsImmediate = visCtx.drawImage.mock.calls.length;
      expect(drawsImmediate).toBe(drawsBefore + 1);
      expect(drawDocSpy).toHaveBeenCalledTimes(1);

      act(() => vi.advanceTimersByTime(100));
      expect(drawDocSpy).toHaveBeenCalledTimes(2);
      expect(visCtx.drawImage.mock.calls.length).toBeGreaterThan(drawsImmediate);
    } finally { act(() => commitEdit('none')); }
  });
});

describe('Vector 3: inspectorBus TTL, overwrite, cold/warm AiOps & StrictMode', () => {
  it('3a: expired TTL (> 2000ms) drops pending intent before TransformModule or AiOpsModule mounts', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-07T10:00:00Z'));
    const sid = newSession();
    const r = newRasterLayer('Photo', { x: 0, y: 0, width: 64, height: 64 }, { width: 64, height: 64 });
    const doc: DesignDoc = { ...createDoc('TtlDoc', 400, 300), layers: [r], activeLayerId: r.id };
    addDoc(sid, doc);

    requestInspectorFocus('transform', { mode: 'focus', section: 'guides' });
    vi.advanceTimersByTime(2001);
    expect(consumeInspectorIntent('transform')).toBeNull();

    const scrollSpy = vi.fn(), origScroll = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollSpy;
    try {
      requestInspectorFocus('transform', { mode: 'focus', section: 'guides' });
      vi.advanceTimersByTime(2001);
      mount(createElement(TransformModule, { sessionId: sid, doc }));
      vi.runAllTimers();
      expect(scrollSpy).not.toHaveBeenCalled();
    } finally { HTMLElement.prototype.scrollIntoView = origScroll; }

    requestInspectorFocus('ai', { mode: 'panel', aiOp: 'remove_bg' });
    vi.advanceTimersByTime(2001);
    const ai = mount(createElement(AiOpsModule, { sessionId: sid, doc }));
    expect(ai.host.querySelector('.panel-ai-list')).not.toBeNull();
  });

  it('3b: rapid overwrite (transform -> ai) preserves ai for cold mount and supports warm switch', () => {
    const sid = newSession();
    const r = newRasterLayer('Photo', { x: 0, y: 0, width: 64, height: 64 }, { width: 64, height: 64 });
    const doc: DesignDoc = { ...createDoc('OverwriteDoc', 400, 300), layers: [r], activeLayerId: r.id };
    addDoc(sid, doc);

    requestInspectorFocus('transform', { mode: 'focus', section: 'guides' });
    requestInspectorFocus('ai', { mode: 'panel', aiOp: 'remove_bg' });
    expect(consumeInspectorIntent('transform')).toBeNull();

    const ai = mount(createElement(AiOpsModule, { sessionId: sid, doc }));
    expect(ai.host.querySelector('.panel-ai-list')).toBeNull();
    expect(ai.host.textContent).toContain('Remove background');

    act(() => requestInspectorFocus('ai', { mode: 'panel', aiOp: 'upscale' }));
    expect(ai.host.querySelector('.panel-ai-list')).toBeNull();
    expect(ai.host.textContent).toContain('Upscale');
  });

  it('3c: StrictMode cold mount of AiOpsModule preserves pending aiOp intent', () => {
    const sid = newSession();
    const r = newRasterLayer('StrictPhoto', { x: 0, y: 0, width: 64, height: 64 }, { width: 64, height: 64 });
    const doc: DesignDoc = { ...createDoc('StrictAiDoc', 400, 300), layers: [r], activeLayerId: r.id };
    addDoc(sid, doc);

    requestInspectorFocus('ai', { mode: 'panel', aiOp: 'remove_bg' });
    const ai = mount(createElement(StrictMode, null, createElement(AiOpsModule, { sessionId: sid, doc })));
    expect(ai.host.querySelector('.panel-ai-list')).toBeNull();
    expect(ai.host.textContent).toContain('Remove background');
  });
});

describe('Vector 4: LayersPanel mobile fallback (<= 768px)', () => {
  it('4a: at innerWidth=375, ogs:designer-panel tool/color opens MobileBottomSheet directly to tool/color', () => {
    const origW = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 375 });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx() as unknown as CanvasRenderingContext2D);
    const sid = newSession(), doc = createDoc('MobilePanel', 400, 300);
    addDoc(sid, doc);
    try {
      mount(createElement(LayersPanel, { sessionId: sid, doc, selectedCurve: null }));
      expect(document.querySelector('.mbs-sheet')).toBeNull();

      act(() => window.dispatchEvent(new CustomEvent('ogs:designer-panel', { detail: 'tool' })));
      const s1 = document.querySelector<HTMLElement>('.mbs-sheet');
      expect(s1?.dataset.module).toBe('tool');

      act(() => (s1!.querySelector('.mbs-close') as HTMLButtonElement).click());
      expect(document.querySelector('.mbs-sheet')).toBeNull();

      act(() => window.dispatchEvent(new CustomEvent('ogs:designer-panel', { detail: 'color' })));
      expect(document.querySelector<HTMLElement>('.mbs-sheet')?.dataset.module).toBe('color');
    } finally { Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: origW }); }
  });
});

describe('Vector 5: Trim (canvasSize.ts + CanvasSize.tsx)', () => {
  it('5a: trimToContent ignores stale precomputed { doc, box } when store doc mutated', () => {
    const sid = newSession();
    const v = rect('Box', 50, 50, 100, 100);
    const doc: DesignDoc = { ...createDoc('TrimStale', 400, 400), layers: [v], activeLayerId: v.id };
    addDoc(sid, doc);
    const stale = getDoc(sid, doc.id)!;
    const wrong = { ok: true as const, x: 0, y: 0, width: 10, height: 10, changed: true };
    mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [rect('Box', 20, 30, 200, 150)] }));

    expect(trimToContent(sid, doc.id, { doc: stale, box: wrong })).toBeNull();
    const live = getDoc(sid, doc.id)!;
    expect([live.width, live.height]).toEqual([200, 150]);
  });

  it('5b: CanvasSize confirmTrim after intermediate mutation trims to live size and toasts live dimensions', () => {
    const sid = newSession();
    const v = rect('Box', 50, 50, 100, 100);
    const doc: DesignDoc = { ...createDoc('TrimUi', 400, 400), layers: [v], activeLayerId: v.id };
    addDoc(sid, doc);
    setUi({ toasts: [] });

    const view = mount(createElement(CanvasSize, { sessionId: sid, doc: getDoc(sid, doc.id)!, inline: true }));
    const trimBtn = [...view.host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Trim to content'))!;
    act(() => trimBtn.click());
    expect(view.host.querySelector('.canvas-size-trim-msg')?.textContent).toContain('100×100');

    mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [rect('Box', 10, 10, 240, 180)] }));
    const confirmBtn = [...view.host.querySelectorAll<HTMLButtonElement>('.canvas-size-trim-btns button')].find((b) => b.textContent?.trim() === 'Trim')!;
    act(() => confirmBtn.click());

    const live = getDoc(sid, doc.id)!;
    expect([live.width, live.height]).toEqual([240, 180]);
    expect(useStore.getState().ui.toasts.at(-1)?.text ?? '').toContain('240×180');
  });
});

describe('Vector 6: designerClipboard, TopBarRightMenu & Export/DocumentMenu', () => {
  it('6a: designerClipboard live getter uses mutated active layer/selection on copy and cut', async () => {
    const sid = newSession();
    const l1 = newRasterLayer('L1', { x: 0, y: 0, width: 20, height: 20 }, { width: 20, height: 20 });
    const l2 = newRasterLayer('L2', { x: 0, y: 0, width: 40, height: 40 }, { width: 40, height: 40 });
    const doc: DesignDoc = { ...createDoc('ClipDoc', 100, 100), layers: [l1, l2], activeLayerId: l1.id };
    addDoc(sid, doc);

    const b1 = createCanvas(20, 20), b2 = createCanvas(40, 40);
    setBuffer(l1.id, b1, false); setBuffer(l2.id, b2, false);
    const c1 = fakeCtx(), c2 = fakeCtx(), cg = fakeCtx();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      return (this === b1 ? c1 : this === b2 ? c2 : cg) as unknown as CanvasRenderingContext2D;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, cb) {
      cb(new Blob([`${this.width}x${this.height}`], { type: 'image/png' }));
    });

    const written: unknown[] = [];
    const origClip = navigator.clipboard, origItem = globalThis.ClipboardItem;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: vi.fn(async (x: unknown[]) => { written.push(...x); }) } });
    (globalThis as unknown as { ClipboardItem: unknown }).ClipboardItem = class { constructor(public data: Record<string, Promise<Blob> | Blob>) {} };

    const cleanup = designerClipboard(sid, () => getDoc(sid, doc.id));
    try {
      mutateDoc(sid, doc.id, (d) => ({ ...d, activeLayerId: l2.id }));
      const copyEv = new Event('copy', { cancelable: true });
      document.dispatchEvent(copyEv);
      expect(copyEv.defaultPrevented).toBe(true);
      const blob = await (written[0] as { data: Record<string, Promise<Blob>> }).data['image/png'];
      expect(await blob.text()).toBe('40x40');

      selectAll(getDoc(sid, doc.id)!);
      const cutEv = new Event('cut', { cancelable: true });
      document.dispatchEvent(cutEv);
      expect(cutEv.defaultPrevented).toBe(true);
      await Promise.resolve(); await Promise.resolve();
      expect(getBuffer(l1.id)).toBe(b1);
      expect(c1.clearRect).not.toHaveBeenCalled();
    } finally {
      cleanup(); setSelection(doc.id, null);
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: origClip });
      (globalThis as unknown as { ClipboardItem: unknown }).ClipboardItem = origItem;
    }
  });

  it('6b: TopBarRightMenu useShallow skips doc layer mutations, updates on rename/pin', () => {
    const sid = newSession(), v = rect('S1', 10, 10, 40, 40);
    const doc: DesignDoc = { ...createDoc('ShallowDoc', 400, 300), layers: [v], activeLayerId: v.id };
    addDoc(sid, doc);

    let renders = 0;
    mount(createElement(Profiler, { id: 'tm', onRender: () => { renders += 1; } }, createElement(TopBarRightMenu, {
      open: true, subPanel: null, onToggle: () => undefined, onClose: () => undefined, onOpenSub: () => undefined,
      anchorRef: { current: null }, home: false, hasSession: true, onRename: () => undefined,
      link: { on: true, title: 'Connected' }, connectedCount: 1, shownProviders: [], onAddProvider: () => undefined,
    })));
    const r0 = renders;
    act(() => mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [rect('S1', 25, 25, 40, 40)] })));
    expect(renders).toBe(r0);

    act(() => useStore.setState((s) => ({ sessions: { ...s.sessions, [sid]: { ...s.sessions[sid], title: 'Renamed' } } })));
    expect(renders).toBe(r0 + 1);

    act(() => useStore.setState((s) => ({ sessions: { ...s.sessions, [sid]: { ...s.sessions[sid], pinned: true } } })));
    expect(renders).toBe(r0 + 2);
    expect(document.body.textContent).toContain('Unpin');
  });

  it('6c: Ctrl+Shift+E opens Export; first Document click closes Export; second opens DocumentMenu', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const sid = newSession();
    addDoc(sid, createDoc('ExportFlow', 400, 300));
    setUi({ home: false, workspace: 'designer', settingsOpen: false, rulers: false });

    const view = mount(createElement('div', null, createElement(TopBar, { slotRef: () => undefined }), createElement(DesignerWorkspace)));
    const docBtn = view.host.querySelector('.topbar-doc-btn') as HTMLButtonElement;

    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'E', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })));
    expect(document.querySelector('[aria-label="Export design"]')).not.toBeNull();

    act(() => docBtn.click());
    expect(document.querySelector('[aria-label="Export design"]')).toBeNull();
    expect(document.querySelector('.popover[aria-label="Document menu"]')).toBeNull();

    act(() => docBtn.click());
    expect(document.querySelector('.popover[aria-label="Document menu"]')).not.toBeNull();
  });
});
