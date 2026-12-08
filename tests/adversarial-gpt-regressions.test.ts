// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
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

import { DesignerWorkspace } from '../src/components/designer/DesignerWorkspace';
import { designerClipboard } from '../src/components/designer/designerClipboard';
import { CanvasSize } from '../src/components/designer/CanvasSize';
import { NavigatorModule } from '../src/components/designer/NavigatorModule';
import { LayersPanel } from '../src/components/designer/LayersPanel';
import { ContextualActionStrip } from '../src/components/designer/ContextualActionStrip';
import { TransformModule } from '../src/components/designer/PanelExtraModules';
import { clearInspectorIntent, requestInspectorFocus } from '../src/components/designer/inspectorBus';
import { ImportFromChat } from '../src/components/ui/ImportFromChat';
import { addDoc, getDoc, setActiveLayer } from '../src/engine/design/actions';
import { measureTrimBox, trimRasterKey, trimToContent } from '../src/engine/design/canvasSize';
import { createDoc, newRasterLayer } from '../src/engine/design/doc';
import { selectAll, setSelection } from '../src/engine/design/pixelSelection';
import { beginLiveStroke, commitEdit, setBuffer, touchRaster } from '../src/engine/design/raster';
import { createCanvas } from '../src/lib/media';
import { newSession, setUi, useStore } from '../src/store/store';
import type { DesignDoc } from '../src/engine/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const origInnerWidth = window.innerWidth;
const roots: Array<{ root: Root; host: HTMLDivElement }> = [];
const cleanups: Array<() => void> = [];

function mount(node: React.ReactElement) {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  roots.push({ root, host });
  act(() => root.render(node));
  return {
    host,
    rerender: (n: React.ReactElement) => act(() => root.render(n)),
    unmount: () => { act(() => root.unmount()); host.remove(); },
  };
}

function installPixelCanvasMock() {
  const pixels = new WeakMap<HTMLCanvasElement, Uint8ClampedArray>();
  const ensureBuf = (c: HTMLCanvasElement) => {
    const size = Math.max(1, c.width) * Math.max(1, c.height) * 4;
    let buf = pixels.get(c);
    if (!buf || buf.length !== size) {
      buf = new Uint8ClampedArray(size);
      pixels.set(c, buf);
    }
    return buf;
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const canvas = this;
    ensureBuf(canvas);
    const ctxObj = {
      canvas,
      fillStyle: '#000000',
      strokeStyle: '#000000',
      lineWidth: 1,
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      filter: 'none',
      imageSmoothingEnabled: true,
      save: vi.fn(),
      restore: vi.fn(),
      scale: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      clip: vi.fn(),
      rect: vi.fn(),
      roundRect: vi.fn(),
      setTransform: vi.fn(),
      getTransform: vi.fn(() => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })),
      strokeRect: vi.fn(),
      clearRect: (rx: number, ry: number, rw: number, rh: number) => {
        const buf = ensureBuf(canvas);
        const x0 = Math.max(0, Math.floor(rx)), y0 = Math.max(0, Math.floor(ry));
        const x1 = Math.min(canvas.width, Math.ceil(rx + rw)), y1 = Math.min(canvas.height, Math.ceil(ry + rh));
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            const i = (y * canvas.width + x) * 4;
            buf[i] = 0; buf[i + 1] = 0; buf[i + 2] = 0; buf[i + 3] = 0;
          }
        }
      },
      fillRect: (rx: number, ry: number, rw: number, rh: number) => {
        const buf = ensureBuf(canvas);
        const x0 = Math.max(0, Math.floor(rx)), y0 = Math.max(0, Math.floor(ry));
        const x1 = Math.min(canvas.width, Math.ceil(rx + rw)), y1 = Math.min(canvas.height, Math.ceil(ry + rh));
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            const i = (y * canvas.width + x) * 4;
            buf[i] = 255; buf[i + 1] = 0; buf[i + 2] = 0; buf[i + 3] = 255;
          }
        }
      },
      drawImage: (src: CanvasImageSource, ...args: number[]) => {
        if (!(src instanceof HTMLCanvasElement)) return;
        const buf = ensureBuf(canvas);
        const sbuf = ensureBuf(src);
        let sx = 0, sy = 0, sw = src.width, sh = src.height, dx = 0, dy = 0, dw = src.width, dh = src.height;
        if (args.length === 2) [dx, dy] = args;
        else if (args.length === 4) [dx, dy, dw, dh] = args;
        else if (args.length >= 8) [sx, sy, sw, sh, dx, dy, dw, dh] = args;
        if (dw <= 0 || dh <= 0 || sw <= 0 || sh <= 0) return;
        const gco = ctxObj.globalCompositeOperation;
        for (let y = 0; y < dh; y++) {
          const cy = Math.floor(dy + y);
          if (cy < 0 || cy >= canvas.height) continue;
          const srcY = Math.min(src.height - 1, Math.max(0, Math.floor(sy + (y * sh) / dh)));
          for (let x = 0; x < dw; x++) {
            const cx = Math.floor(dx + x);
            if (cx < 0 || cx >= canvas.width) continue;
            const srcX = Math.min(src.width - 1, Math.max(0, Math.floor(sx + (x * sw) / dw)));
            const si = (srcY * src.width + srcX) * 4;
            const di = (cy * canvas.width + cx) * 4;
            if (gco === 'destination-in') {
              buf[di + 3] = Math.round((buf[di + 3] * sbuf[si + 3]) / 255);
            } else if (gco === 'destination-out') {
              buf[di + 3] = Math.round((buf[di + 3] * (255 - sbuf[si + 3])) / 255);
            } else if (sbuf[si + 3] > 0) {
              buf[di] = sbuf[si]; buf[di + 1] = sbuf[si + 1]; buf[di + 2] = sbuf[si + 2]; buf[di + 3] = sbuf[si + 3];
            }
          }
        }
      },
      getImageData: (sx: number, sy: number, sw: number, sh: number) => {
        const buf = ensureBuf(canvas);
        const out = new Uint8ClampedArray(Math.max(1, sw * sh * 4));
        for (let y = 0; y < sh; y++) {
          const cy = sy + y;
          if (cy < 0 || cy >= canvas.height) continue;
          for (let x = 0; x < sw; x++) {
            const cx = sx + x;
            if (cx < 0 || cx >= canvas.width) continue;
            const si = (cy * canvas.width + cx) * 4;
            const di = (y * sw + x) * 4;
            out[di] = buf[si]; out[di + 1] = buf[si + 1]; out[di + 2] = buf[si + 2]; out[di + 3] = buf[si + 3];
          }
        }
        return { data: out, width: sw, height: sh } as ImageData;
      },
      putImageData: (img: ImageData, dx: number, dy: number) => {
        const buf = ensureBuf(canvas);
        for (let y = 0; y < img.height; y++) {
          const cy = dy + y;
          if (cy < 0 || cy >= canvas.height) continue;
          for (let x = 0; x < img.width; x++) {
            const cx = dx + x;
            if (cx < 0 || cx >= canvas.width) continue;
            const si = (y * img.width + x) * 4;
            const di = (cy * canvas.width + cx) * 4;
            buf[di] = img.data[si]; buf[di + 1] = img.data[si + 1]; buf[di + 2] = img.data[si + 2]; buf[di + 3] = img.data[si + 3];
          }
        }
      },
    };
    return ctxObj as unknown as CanvasRenderingContext2D;
  });
}

afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
  while (roots.length) { const r = roots.pop()!; act(() => r.root.unmount()); r.host.remove(); }
  commitEdit('');
  clearInspectorIntent();
  vi.useRealTimers();
  vi.restoreAllMocks();
  drawDocSpy.mockClear();
  document.body.innerHTML = '';
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: origInnerWidth });
});

describe('GPT 6.2 Sol verified regressions', () => {
  it('1: DesignerWorkspace ImportFromChat updates immediately when only session.feed changes', () => {
    const sid = newSession();
    useStore.setState({ activeSessionId: sid });
    addDoc(sid, createDoc('Design A', 400, 300));
    const slot = document.createElement('div');
    slot.id = 'workspace-actions-left';
    document.body.append(slot);

    const aid = 'asset-chat-1';
    const gid = 'gen-chat-1';
    const nodePlanFeedItem = {
      id: 'feed-plan-node',
      type: 'plan' as const,
      createdAt: 1,
      workspace: 'node' as const,
      plan: { id: 'p-node', title: 'Node plan', summary: '', workspace: 'node' as const, steps: [], adjustments: [] },
      style: 'auto' as const,
      status: 'done' as const,
      stepStates: {},
      stepGenerations: {},
      estimate: { usd: 0, approximate: false },
    };
    useStore.setState((s) => ({
      assets: {
        ...s.assets,
        [aid]: {
          id: aid, kind: 'image', mime: 'image/png', width: 256, height: 256,
          sessionId: sid, generationId: gid, origin: 'generated', stored: true, favorite: false, createdAt: 1,
        },
      },
      generations: {
        ...s.generations,
        [gid]: {
          id: gid, sessionId: sid, kind: 'image', planId: 'p-node', prompt: 'Neon portrait', modelRef: 'fal/flux', modelName: 'Flux',
          provider: 'fal', settings: { count: 1, advanced: {} }, inputs: { refs: [] }, origin: 'agent',
          status: 'done', assetIds: [aid], estimate: { usd: 0.01, approximate: false }, createdAt: 1, finishedAt: 2,
        },
      },
      sessions: {
        ...s.sessions,
        [sid]: {
          ...s.sessions[sid],
          feed: [nodePlanFeedItem],
        },
      },
    }));
    setUi({ toasts: [] });

    mount(createElement(DesignerWorkspace));
    expect(slot.querySelector('.import-chat-btn')).not.toBeNull();
    expect(slot.querySelector('.import-chat-btn .pc-menu-badge')).toBeNull();

    const prevDocs = useStore.getState().sessions[sid].docs;
    const prevNodes = useStore.getState().sessions[sid].graph.nodes;
    const prevAssets = useStore.getState().assets;
    const prevGens = useStore.getState().generations;

    act(() => {
      useStore.setState((s) => ({
        sessions: {
          ...s.sessions,
          [sid]: {
            ...s.sessions[sid],
            feed: [{ id: 'feed-gen-1', type: 'generation', createdAt: 3, workspace: 'chat', generationId: gid }],
          },
        },
      }));
    });

    const st = useStore.getState();
    expect(st.sessions[sid].docs).toBe(prevDocs);
    expect(st.sessions[sid].graph.nodes).toBe(prevNodes);
    expect(st.assets).toBe(prevAssets);
    expect(st.generations).toBe(prevGens);
    const btn = slot.querySelector('.import-chat-btn');
    expect(btn).not.toBeNull();
    expect(btn?.querySelector('.pc-menu-badge')?.textContent).toBe('1');

    act(() => {
      useStore.setState((s) => ({
        sessions: { ...s.sessions, [sid]: { ...s.sessions[sid], feed: [nodePlanFeedItem] } },
      }));
    });
    expect(slot.querySelector('.import-chat-btn .pc-menu-badge')).toBeNull();
  });

  it('2: Ctrl+X with deferred clipboard erases origin layer A (never switched B) and aborts if locked or selection changed', async () => {
    installPixelCanvasMock();
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => cb(new Blob(['png'], { type: 'image/png' })));
    let resolveClip!: () => void;
    const writeSpy = vi.fn(() => new Promise<void>((res) => { resolveClip = res; }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: writeSpy } });
    (globalThis as { ClipboardItem?: unknown }).ClipboardItem = class { constructor(public items: Record<string, unknown>) {} };

    const sid = newSession();
    const doc = createDoc('CutDoc', 100, 100);
    const lA = newRasterLayer('Layer A', { x: 0, y: 0, width: 100, height: 100 }, { width: 100, height: 100 });
    const lB = newRasterLayer('Layer B', { x: 0, y: 0, width: 100, height: 100 }, { width: 100, height: 100 });
    const cA = createCanvas(100, 100); cA.getContext('2d')!.fillRect(0, 0, 100, 100);
    const cB = createCanvas(100, 100); cB.getContext('2d')!.fillRect(0, 0, 100, 100);
    setBuffer(lA.id, cA); setBuffer(lB.id, cB);
    addDoc(sid, { ...doc, layers: [lA, lB], activeLayerId: lA.id });
    selectAll(getDoc(sid, doc.id)!);
    setUi({ toasts: [] });

    cleanups.push(designerClipboard(sid, () => getDoc(sid, doc.id), () => true));

    document.dispatchEvent(new Event('cut', { bubbles: true, cancelable: true }));
    expect(writeSpy).toHaveBeenCalledTimes(1);

    // Switch active layer to B before clipboard confirms.
    setActiveLayer(sid, doc.id, lB.id);
    resolveClip();
    await new Promise((r) => setTimeout(r, 0));

    const afterCut = getDoc(sid, doc.id)!;
    expect(afterCut.activeLayerId).toBe(lB.id);
    expect((afterCut.layers.find((l) => l.id === lA.id) as { rev: number }).rev).toBe(1);
    expect((afterCut.layers.find((l) => l.id === lB.id) as { rev: number }).rev).toBe(0);
    expect(useStore.getState().ui.toasts.some((t) => t.text === 'Selection cut')).toBe(true);

    // Abort case: re-select on layer A, trigger Ctrl+X, clear selection before clipboard resolves.
    setActiveLayer(sid, doc.id, lA.id);
    selectAll(getDoc(sid, doc.id)!);
    setUi({ toasts: [] });
    document.dispatchEvent(new Event('cut', { bubbles: true, cancelable: true }));
    setSelection(doc.id, null);
    resolveClip();
    await new Promise((r) => setTimeout(r, 0));

    const afterAbort = getDoc(sid, doc.id)!;
    expect((afterAbort.layers.find((l) => l.id === lA.id) as { rev: number }).rev).toBe(1);
    expect((afterAbort.layers.find((l) => l.id === lB.id) as { rev: number }).rev).toBe(0);
    expect(useStore.getState().ui.toasts.some((t) => t.text === 'Selection cut')).toBe(false);
    expect(useStore.getState().ui.toasts.some((t) => t.text.includes('cut aborted'))).toBe(true);
  });

  it('3: Trim rejects stale rasterKey even with same DesignDoc ref and invalidates CanvasSize preview on touchRaster', () => {
    installPixelCanvasMock();
    const sid = newSession();
    const r1 = newRasterLayer('Paint', { x: 0, y: 0, width: 400, height: 300 }, { width: 400, height: 300 });
    const cSmall = createCanvas(400, 300); cSmall.getContext('2d')!.fillRect(10, 10, 40, 40);
    setBuffer(r1.id, cSmall);
    const doc = { ...createDoc('TrimRaster', 400, 300), layers: [r1], activeLayerId: r1.id };
    addDoc(sid, doc);

    const liveBefore = getDoc(sid, doc.id)!;
    const box1 = measureTrimBox(liveBefore);
    expect(box1).toEqual({ ok: true, x: 10, y: 10, width: 40, height: 40, changed: true });
    if (!box1.ok) throw new Error('expected ok');
    const staleKey = trimRasterKey(liveBefore);

    const cBig = createCanvas(400, 300); cBig.getContext('2d')!.fillRect(10, 10, 240, 210);
    setBuffer(r1.id, cBig);
    touchRaster();
    expect(getDoc(sid, doc.id)).toBe(liveBefore);

    // Engine rejects stale rasterKey and measures live 240x210 bounds.
    const err = trimToContent(sid, doc.id, { doc: liveBefore, rasterKey: staleKey, box: box1 });
    expect(err).toBeNull();
    const trimmed = getDoc(sid, doc.id)!;
    expect([trimmed.width, trimmed.height]).toEqual([240, 210]);

    // UI preview invalidates automatically when rasterVersion bumps without doc identity change.
    const r2 = newRasterLayer('Paint2', { x: 0, y: 0, width: 400, height: 300 }, { width: 400, height: 300 });
    const cUiSmall = createCanvas(400, 300); cUiSmall.getContext('2d')!.fillRect(10, 10, 50, 60);
    setBuffer(r2.id, cUiSmall);
    const doc2 = createDoc('TrimUi', 400, 300);
    addDoc(sid, { ...doc2, layers: [r2], activeLayerId: r2.id });
    const uiDoc = getDoc(sid, doc2.id)!;

    const v = mount(createElement(CanvasSize, { sessionId: sid, doc: uiDoc, inline: true }));
    const reqBtn = Array.from(v.host.querySelectorAll('button')).find((b) => b.textContent?.includes('Trim to content'));
    expect(reqBtn).toBeDefined();
    act(() => reqBtn!.click());
    expect(v.host.querySelector('.canvas-size-trim-msg')?.textContent).toBe('Trim to 50×60 px?');

    const cUiBig = createCanvas(400, 300); cUiBig.getContext('2d')!.fillRect(10, 10, 180, 140);
    act(() => {
      setBuffer(r2.id, cUiBig);
      touchRaster();
    });
    expect(v.host.querySelector('.canvas-size-trim-confirm')).toBeNull();

    const reqBtn2 = Array.from(v.host.querySelectorAll('button')).find((b) => b.textContent?.includes('Trim to content'));
    act(() => reqBtn2!.click());
    expect(v.host.querySelector('.canvas-size-trim-msg')?.textContent).toBe('Trim to 180×140 px?');
  });

  it('4: NavigatorModule throttles continuous live painting at ~100ms instead of starving behind debounce', () => {
    installPixelCanvasMock();
    vi.useFakeTimers();
    const doc: DesignDoc = createDoc('NavThrottle', 400, 300);
    const v = mount(createElement(NavigatorModule, { doc }));
    expect(drawDocSpy).toHaveBeenCalledTimes(1);
    drawDocSpy.mockClear();

    beginLiveStroke(createCanvas(10, 10), '#000000', 1, false);
    for (let i = 0; i < 6; i++) {
      act(() => {
        touchRaster();
        vi.advanceTimersByTime(50);
      });
    }
    expect(drawDocSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(drawDocSpy.mock.calls.length).toBeLessThanOrEqual(4);

    // Unmount during pending live stroke timer cancels queued render and zeroes offscreen cache.
    act(() => { touchRaster(); });
    const countBeforeUnmount = drawDocSpy.mock.calls.length;
    v.unmount();
    act(() => { vi.advanceTimersByTime(250); });
    expect(drawDocSpy).toHaveBeenCalledTimes(countBeforeUnmount);
  });

  it('5: Mobile 375px ContextualActionStrip Remove BG opens MobileBottomSheet directly on Remove background', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 375 });
    const sid = newSession();
    const layer = newRasterLayer('Photo', { x: 0, y: 0, width: 200, height: 200 }, { width: 200, height: 200 });
    const doc = { ...createDoc('MobileAI', 400, 400), layers: [layer], activeLayerId: layer.id };
    addDoc(sid, doc);
    const liveDoc = getDoc(sid, doc.id)!;
    setUi({ tool: 'move' });

    const v = mount(createElement('div', null,
      createElement(LayersPanel, { sessionId: sid, doc: liveDoc, selectedCurve: null }),
      createElement(ContextualActionStrip, {
        sessionId: sid,
        doc: liveDoc,
        view: { zoom: 1, x: 0, y: 0 },
        size: { w: 375, h: 667 },
        tBox: { x: 20, y: 120, w: 120, h: 120 },
        dragging: false,
      }),
    ));

    const strip = v.host.querySelector('[aria-label="Contextual object actions"]');
    const removeBgBtn = Array.from(strip?.querySelectorAll('button') ?? []).find((b) => b.textContent?.includes('Remove BG'));
    expect(removeBgBtn).toBeDefined();

    act(() => removeBgBtn!.click());

    const sheet = v.host.querySelector('.mbs-sheet');
    expect(sheet).not.toBeNull();
    expect(sheet?.querySelector('.op-form .pop-title')?.textContent).toBe('Remove background');
  });

  it('6: ImportFromChat exposes responsive hooks/texts and TransformModule scrolls guides to start', () => {
    const sid = newSession();
    const doc = createDoc('GuidesScroll', 400, 300);
    addDoc(sid, doc);
    const liveDoc = getDoc(sid, doc.id)!;

    const vImport = mount(createElement(ImportFromChat, {
      sessionId: sid,
      canvas: 'designer',
      items: [{ id: 'a1', label: 'Hero' }],
      noun: 'image',
      modes: [
        { id: 'layer', label: 'As layer' },
        { id: 'doc', label: 'New doc' },
      ],
      onImport: vi.fn(),
    }));
    const banner = vImport.host.querySelector('.node-from-chat');
    expect(banner).not.toBeNull();
    expect(banner?.querySelector('.node-from-chat-msg')?.textContent).toBe('1 image from Chat');
    const actions = banner?.querySelector('.node-from-chat-actions');
    expect(actions).not.toBeNull();
    expect(Array.from(actions?.querySelectorAll('button') ?? []).map((b) => b.textContent)).toEqual([
      'As layer',
      'New doc',
      'Choose…',
    ]);
    const closeBtn = banner?.querySelector('.node-from-chat-close');
    expect(closeBtn).not.toBeNull();
    expect(closeBtn?.getAttribute('aria-label')).toBe('Close');

    const origScroll = HTMLElement.prototype.scrollIntoView;
    const scrollSpy = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollSpy;
    cleanups.push(() => { HTMLElement.prototype.scrollIntoView = origScroll; });
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { cb(0); return 1; });

    mount(createElement(TransformModule, { sessionId: sid, doc: liveDoc }));
    act(() => {
      requestInspectorFocus('transform', { mode: 'focus', section: 'guides' });
    });
    expect(scrollSpy).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' });
  });
});
