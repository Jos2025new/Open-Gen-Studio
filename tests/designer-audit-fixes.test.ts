// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
vi.mock('../src/lib/idb', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/idb')>();
  return {
    ...actual,
    stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
    cacheDb: { get: async () => undefined, set: async () => undefined },
  };
});
import { fitView, fitWidthView } from '../src/components/designer/fitView';
import { DocBackgroundChoice } from '../src/components/designer/DocBackgroundChoice';
import { CanvasSize } from '../src/components/designer/CanvasSize';
import { LayersPanel } from '../src/components/designer/LayersPanel';
import { FxModule } from '../src/components/designer/PanelExtraModules';
import { DockedModuleCard, FloatingModuleDialog } from '../src/components/designer/PanelModuleCard';
import { Stage } from '../src/components/designer/Stage';
import { DEFAULT_PANEL_LAYOUT, type PanelLayout } from '../src/components/designer/panelModules';
import { PANEL_LAYOUT_SYNC_EVENT } from '../src/components/designer/panelModules';
import { ZoomPill, setZoomControlPlace } from '../src/components/designer/ZoomPill';
import { NavigatorModule } from '../src/components/designer/NavigatorModule';
import { useCorner } from '../src/components/node/NodeSide';
import { DesignerCorner, setDesignerChatDraft } from '../src/components/designer/DesignerSideFrame';
import { createDoc, NEW_DOC_BACKGROUND_PREF } from '../src/engine/design/doc';
import { dispatchStageCommand, getStageViewSnapshot, publishStageView, subscribeStageCommands } from '../src/components/designer/stageViewBus';
import { sendAgentMessage } from '../src/engine/agent/conversation';
import { useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const initialUi = useStore.getState().ui;
const initialComposer = useStore.getState().composer;

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  localStorage.clear();
  useStore.setState({ ui: { ...initialUi, workspace: 'designer' }, composer: { ...initialComposer, text: '', attachments: [] } });
});

afterEach(() => {
  useStore.setState({ ui: initialUi, composer: initialComposer });
  useCorner.setState({ open: false, view: 'create' });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Designer audit fixes (#1-#11 + walkthrough)', () => {
  it('#7: fitView and fitWidthView account for 90-degree rotation with and without flipX/flipY', () => {
    const vp = { w: 1200, h: 700 };
    const wide = { width: 1600, height: 400 };
    const tall = { width: 400, height: 1600 };

    const applyStageTransform = (cx: number, cy: number, rotate: number, flipX: boolean, flipY: boolean) => {
      const px = vp.w / 2, py = vp.h / 2;
      const u = (flipX ? -1 : 1) * (cx - px);
      const v = (flipY ? -1 : 1) * (cy - py);
      const rad = (rotate * Math.PI) / 180;
      return {
        x: px + u * Math.cos(rad) - v * Math.sin(rad),
        y: py + u * Math.sin(rad) + v * Math.cos(rad),
      };
    };

    for (const flipX of [false, true]) {
      for (const flipY of [false, true]) {
        const cam = { rotate: 90, flipX, flipY };
        const fitWide = fitView(vp, wide, undefined, cam);
        expect(1600 * fitWide.zoom).toBeLessThanOrEqual(700);
        expect(400 * fitWide.zoom).toBeLessThanOrEqual(1200);
        const rotW = applyStageTransform(
          fitWide.x + (wide.width * fitWide.zoom) / 2,
          fitWide.y + (wide.height * fitWide.zoom) / 2,
          90, flipX, flipY,
        );
        expect(rotW.x - (wide.height * fitWide.zoom) / 2).toBeGreaterThanOrEqual(0);
        expect(rotW.y + (wide.width * fitWide.zoom) / 2).toBeLessThanOrEqual(vp.h - 120 + 1);

        const fitWidthTall = fitWidthView(vp, tall, undefined, cam);
        expect(1600 * fitWidthTall.zoom).toBeLessThanOrEqual(1200);
        const rotT = applyStageTransform(
          fitWidthTall.x + (tall.width * fitWidthTall.zoom) / 2,
          fitWidthTall.y + (tall.height * fitWidthTall.zoom) / 2,
          90, flipX, flipY,
        );
        expect(rotT.x - (tall.height * fitWidthTall.zoom) / 2).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('#5: FxModule does not auto-select another FX layer when active layer is not FX', async () => {
    const doc = createDoc('Test', 400, 400);
    const rasterLayer = {
      id: 'raster_1',
      name: 'Layer 1',
      type: 'raster' as const,
      visible: true,
      locked: false,
      opacity: 1,
      blend: 'normal' as const,
      x: 0,
      y: 0,
      width: 400,
      height: 400,
      pxWidth: 400,
      pxHeight: 400,
      rev: 1,
      assetId: 'a1',
    };
    const fxLayer = {
      id: 'fx_1',
      name: 'Drop shadow',
      type: 'fx' as const,
      group: 'effect' as const,
      scope: 'layer' as const,
      visible: true,
      locked: false,
      opacity: 1,
      blend: 'normal' as const,
      ops: [{ id: 'item_1', kind: 'shadow' as const, enabled: true, params: { blur: 12, x: 8, y: 8, color: '#000000', opacity: 0.6 } }],
    };
    const withFx = { ...doc, activeLayerId: rasterLayer.id, layers: [rasterLayer, fxLayer] };
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(createElement(FxModule, { sessionId: 'test', doc: withFx })));
      const chip = host.querySelector('.panel-fx-chip');
      expect(chip?.textContent).toContain('Drop shadow');
      expect(chip?.classList.contains('is-active')).toBe(false);
      expect(host.textContent).toContain('Effects');
      expect(host.textContent).not.toContain('All Fx');
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it('#6 & #9: ZoomPill preserves fitMode across remounts and Reset orientation does not call fit', async () => {
    const docId = 'doc_zoom_persist';
    const commands: Array<{ kind: string }> = [];
    const offCmd = subscribeStageCommands((cmd) => commands.push(cmd));

    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
      publishStageView({ docId, view: { zoom: 2, x: 0, y: 0, rotate: 90, flipX: false, flipY: false }, size: { w: 1200, h: 700 } });
      await act(async () => root.render(createElement(ZoomPill, { docId, variant: 'topbar' })));
      await act(async () => { host.querySelector<HTMLButtonElement>('.zoom-pill-btn')?.click(); });
      await act(async () => { [...document.querySelectorAll<HTMLButtonElement>('.zoom-pill-item')].find((b) => b.textContent?.includes('200%'))?.click(); });
      await act(async () => { host.querySelector<HTMLButtonElement>('.zoom-pill-btn')?.click(); });
      commands.length = 0;
      await act(async () => { [...document.querySelectorAll<HTMLButtonElement>('.zoom-pill-item')].find((b) => b.textContent?.includes('Reset orientation'))?.click(); });
      expect(commands.map((c) => c.kind)).toEqual(['resetCamera']);

      // Remount in corner variant: Fit page must NOT be marked active after 200%
      await act(async () => root.render(createElement(ZoomPill, { docId, variant: 'corner' })));
      await act(async () => { host.querySelector<HTMLButtonElement>('.zoom-pill-btn')?.click(); });
      const fitPageBtn = [...document.querySelectorAll<HTMLButtonElement>('.zoom-pill-item')].find((b) => b.textContent?.includes('Fit page'));
      expect(fitPageBtn?.classList.contains('is-active')).toBe(false);
    } finally {
      offCmd();
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it('A1: ZoomPill invalidates fit on pan, avoids premature fitWidth active race, and syncs on published fitMode', async () => {
    const docId = 'doc_zoom_pan_sync';
    const commands: Array<{ kind: string }> = [];
    const offCmd = subscribeStageCommands((cmd) => commands.push(cmd));
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const findItem = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.zoom-pill-item')].find((b) => b.textContent?.includes(label));

    try {
      publishStageView({ docId, view: { zoom: 0.5, x: 24, y: 100 }, size: { w: 1200, h: 700 }, fitMode: 'page' });
      await act(async () => root.render(createElement(ZoomPill, { docId, variant: 'topbar' })));

      await act(async () => { host.querySelector<HTMLButtonElement>('.zoom-pill-btn')?.click(); });
      expect(findItem('Fit page')?.classList.contains('is-active')).toBe(true);
      await act(async () => { host.querySelector<HTMLButtonElement>('.zoom-pill-btn')?.click(); });

      // Panning without changing zoom clears Fit page active state.
      await act(async () => {
        publishStageView({ docId, view: { zoom: 0.5, x: 48, y: 100 }, size: { w: 1200, h: 700 } });
      });
      await act(async () => { host.querySelector<HTMLButtonElement>('.zoom-pill-btn')?.click(); });
      expect(findItem('Fit page')?.classList.contains('is-active')).toBe(false);

      // Clicking Fit width dispatches fitWidth but does NOT mark Fit width active until stage publishes the updated snapshot.
      await act(async () => { findItem('Fit width')?.click(); });
      expect(commands.at(-1)).toEqual({ kind: 'fitWidth' });
      await act(async () => { host.querySelector<HTMLButtonElement>('.zoom-pill-btn')?.click(); });
      expect(findItem('Fit width')?.classList.contains('is-active')).toBe(false);
      await act(async () => { host.querySelector<HTMLButtonElement>('.zoom-pill-btn')?.click(); });

      await act(async () => {
        publishStageView({ docId, view: { zoom: 0.72, x: 24, y: 80 }, size: { w: 1200, h: 700 }, fitMode: 'width' });
      });
      await act(async () => { host.querySelector<HTMLButtonElement>('.zoom-pill-btn')?.click(); });
      expect(findItem('Fit width')?.classList.contains('is-active')).toBe(true);

      // Manual preset clears fit, and external fitMode: 'page' (Ctrl+0 / Navigator) restores it.
      await act(async () => { findItem('200%')?.click(); });
      await act(async () => {
        publishStageView({ docId, view: { zoom: 2, x: -500, y: -200 }, size: { w: 1200, h: 700 } });
      });
      await act(async () => {
        publishStageView({ docId, view: { zoom: 0.5, x: 24, y: 100 }, size: { w: 1200, h: 700 }, fitMode: 'page' });
      });
      await act(async () => { host.querySelector<HTMLButtonElement>('.zoom-pill-btn')?.click(); });
      expect(findItem('Fit page')?.classList.contains('is-active')).toBe(true);
      expect(findItem('Fit width')?.classList.contains('is-active')).toBe(false);
    } finally {
      offCmd();
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it('#8: NavigatorModule reflects hidden rulers when view is rotated and only toggles guides', async () => {
    const doc = createDoc('Rot', 200, 200);
    useStore.setState((s) => ({ ui: { ...s.ui, rulers: false, showGuides: false } }));
    publishStageView({ docId: doc.id, view: { zoom: 1, x: 0, y: 0, rotate: 45, flipX: false, flipY: false }, size: { w: 1200, h: 700 } });
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(createElement(NavigatorModule, { doc })));
      const btn = host.querySelector<HTMLButtonElement>('button[aria-label*="rulers hidden"]');
      expect(btn).not.toBeNull();
      await act(async () => { btn!.click(); });
      expect(useStore.getState().ui.showGuides).toBe(true);
      expect(useStore.getState().ui.rulers).toBe(false);
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it('#10: docked and floating module resizers support keyboard resizing', async () => {
    const onResizeHeight = vi.fn();
    const onCommitRect = vi.fn();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(createElement(
        'div',
        null,
        createElement(DockedModuleCard, {
          id: 'layers',
          collapsed: false,
          height: 240,
          isDragging: false,
          dropEdge: null,
          onToggleCollapse: () => {},
          onFloat: () => {},
          onClose: () => {},
          onResizeHeight,
          onGripPointerDown: () => {},
          children: createElement('div'),
        }),
        createElement(FloatingModuleDialog, {
          id: 'color',
          rect: { x: 40, y: 60, w: 280, h: 320, z: 1 },
          onFocus: () => {},
          onCommitRect,
          onDock: () => {},
          onClose: () => {},
          onDockZoneHover: () => {},
          isOverDock: () => false,
          children: createElement('div'),
        }),
      )));

      const dockResizer = host.querySelector<HTMLElement>('.dock-module-resizer')!;
      expect(dockResizer.tabIndex).toBe(0);
      await act(async () => { dockResizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); });
      expect(onResizeHeight).toHaveBeenCalledWith(256);
      await act(async () => { dockResizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true })); });
      expect(onResizeHeight).toHaveBeenCalledWith(null);

      const floatResizer = host.querySelector<HTMLElement>('.floating-module-resize')!;
      expect(floatResizer.tabIndex).toBe(0);
      await act(async () => { floatResizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); });
      expect(onCommitRect).toHaveBeenCalledWith({ w: 296 });
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it('#2 & #11: sendAgentMessage resolves undefined and skips onAccepted when rejected; Conversation keeps draft and shows attachments', async () => {
    const sid = useStore.getState().activeSessionId;
    let accepted = false;
    await expect(sendAgentMessage('   ', { keepComposerText: true, onAccepted: () => { accepted = true; } })).resolves.toBeUndefined();
    expect(accepted).toBe(false);

    useStore.setState((s) => ({
      assets: {
        ...s.assets,
        att_1: { id: 'att_1', sessionId: sid, kind: 'image', origin: 'upload', stored: true, favorite: false, mime: 'image/png', name: 'ref.png', createdAt: 1, width: 10, height: 10 },
      },
      composer: { ...s.composer, text: 'keep create draft', attachments: ['att_1'] },
    }));
    setDesignerChatDraft(sid, 'hello agent');
    useCorner.setState({ open: true, view: 'chat' });

    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(createElement(DesignerCorner, { sessionId: sid })));
      expect(document.querySelector('.side-chat-composer .composer-attachments')).not.toBeNull();
      const input = document.querySelector<HTMLTextAreaElement>('.side-chat-input')!;
      expect(input.value).toBe('hello agent');
    } finally {
      setDesignerChatDraft(sid, '');
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it('Walkthrough: TransparentSwatch toggles transparency off to #ffffff in DocBackgroundChoice and CanvasSize', async () => {
    const sid = useStore.getState().activeSessionId;
    const doc = { ...createDoc('BG', 400, 400), background: null as string | null };
    useStore.setState((s) => ({
      sessions: { ...s.sessions, [sid]: { ...s.sessions[sid], docs: [doc], activeDocId: doc.id } },
    }));
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(createElement(
        'div',
        null,
        createElement(DocBackgroundChoice),
        createElement(CanvasSize, { sessionId: sid, doc, inline: true }),
      )));
      const swatches = [...host.querySelectorAll<HTMLButtonElement>('.doc-bg-transparent')];
      expect(swatches).toHaveLength(2);
      expect(swatches[0].getAttribute('aria-pressed')).toBe('true');
      await act(async () => { swatches[0].click(); });
      expect(JSON.parse(localStorage.getItem(NEW_DOC_BACKGROUND_PREF) ?? 'null')).toBe('#ffffff');
      expect(swatches[1].getAttribute('aria-pressed')).toBe('true');
      await act(async () => { swatches[1].click(); });
      const updated = useStore.getState().sessions[sid].docs.find((d) => d.id === doc.id);
      expect(updated?.background).toBe('#ffffff');
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it('A1 regression: StrictMode keeps fitMode on fitWidth/fit, layout panelSide refits active fit, and unmounted hidden ZoomPill stays cleared at 200%', async () => {
    const sid = useStore.getState().activeSessionId;
    const doc = createDoc('StrictLayout', 1920, 1080);
    useStore.setState((s) => ({
      sessions: { ...s.sessions, [sid]: { ...s.sessions[sid], docs: [doc], activeDocId: doc.id } },
    }));
    const origW = window.innerWidth;
    const origH = window.innerHeight;
    const origClientW = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    const origClientH = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1440 });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 900 });

    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const findItem = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.zoom-pill-item')].find((b) => b.textContent?.includes(label));

    try {
      await act(async () => root.render(createElement(
        StrictMode,
        null,
        createElement(Stage, { sessionId: sid, doc, selectedCurve: null, setSelectedCurve: () => undefined }),
        createElement(LayersPanel, { sessionId: sid, doc, selectedCurve: null }),
        createElement(ZoomPill, { docId: doc.id, variant: 'topbar' }),
      )));

      expect(getStageViewSnapshot().fitMode).toBe('page');
      await act(async () => { host.querySelector<HTMLButtonElement>('.zoom-pill-btn')?.click(); });
      expect(findItem('Fit page')?.getAttribute('aria-checked')).toBe('true');

      // Fit width under StrictMode keeps fitMode === 'width' and clears right panel (320px).
      await act(async () => { findItem('Fit width')?.click(); });
      expect(getStageViewSnapshot().fitMode).toBe('width');
      expect(getStageViewSnapshot().view.x).toBeCloseTo(24);
      await act(async () => { host.querySelector<HTMLButtonElement>('.zoom-pill-btn')?.click(); });
      expect(findItem('Fit width')?.getAttribute('aria-checked')).toBe('true');
      await act(async () => { host.querySelector<HTMLButtonElement>('.zoom-pill-btn')?.click(); });

      // Moving panel to left side refits active Fit width so the canvas shifts past the 280px left panel.
      await act(async () => {
        window.dispatchEvent(new CustomEvent<PanelLayout>(PANEL_LAYOUT_SYNC_EVENT, { detail: { ...DEFAULT_PANEL_LAYOUT, panelSide: 'left' } }));
      });
      expect(document.documentElement.dataset.panelSide).toBe('left');
      expect(getStageViewSnapshot().fitMode).toBe('width');
      expect(getStageViewSnapshot().view.x).toBeCloseTo(316);
      await act(async () => { host.querySelector<HTMLButtonElement>('.zoom-pill-btn')?.click(); });
      expect(findItem('Fit width')?.getAttribute('aria-checked')).toBe('true');

      // Manual zoom (200%) clears fit, and subsequent panel moves keep the user's custom view.
      await act(async () => { findItem('200%')?.click(); });
      expect(getStageViewSnapshot().fitMode).toBeUndefined();
      const manualX = getStageViewSnapshot().view.x;
      await act(async () => {
        window.dispatchEvent(new CustomEvent<PanelLayout>(PANEL_LAYOUT_SYNC_EVENT, { detail: { ...DEFAULT_PANEL_LAYOUT, panelSide: 'right' } }));
      });
      expect(getStageViewSnapshot().view.zoom).toBeCloseTo(2);
      expect(getStageViewSnapshot().view.x).toBeCloseTo(manualX);

      // Camera rotation (90deg) and flips clear both Stage fitMode and ZoomPill aria-checked on horizontal canvas.
      for (const patch of [{ rotate: 90 }, { flipX: true }, { flipY: true }]) {
        await act(async () => { dispatchStageCommand({ kind: 'resetCamera' }); });
        await act(async () => { dispatchStageCommand({ kind: 'fit' }); });
        expect(getStageViewSnapshot().fitMode).toBe('page');
        await act(async () => { host.querySelector<HTMLButtonElement>('.zoom-pill-btn')?.click(); });
        expect(findItem('Fit page')?.getAttribute('aria-checked')).toBe('true');
        await act(async () => { dispatchStageCommand({ kind: 'camera', patch }); });
        expect(getStageViewSnapshot().fitMode).toBeUndefined();
        expect(findItem('Fit page')?.getAttribute('aria-checked')).toBe('false');
        await act(async () => { host.querySelector<HTMLButtonElement>('.zoom-pill-btn')?.click(); });
        await act(async () => { host.querySelector<HTMLButtonElement>('.zoom-pill-btn')?.click(); });
        expect(findItem('Fit page')?.getAttribute('aria-checked')).toBe('false');
        await act(async () => { host.querySelector<HTMLButtonElement>('.zoom-pill-btn')?.click(); });
      }
    } finally {
      await act(async () => root.unmount());
      host.remove();
      if (origClientW) Object.defineProperty(HTMLElement.prototype, 'clientWidth', origClientW);
      else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
      if (origClientH) Object.defineProperty(HTMLElement.prototype, 'clientHeight', origClientH);
      else delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: origW });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: origH });
    }

    // Starting with ZoomPill hidden, zooming to 200%, then revealing ZoomPill never marks Fit page active.
    const hiddenDocId = 'doc_zoom_hidden_start';
    const host2 = document.createElement('div');
    document.body.append(host2);
    const root2 = createRoot(host2);
    try {
      setZoomControlPlace('hidden');
      publishStageView({ docId: hiddenDocId, view: { zoom: 0.5, x: 24, y: 100 }, size: { w: 1200, h: 700 }, fitMode: 'page' });
      publishStageView({ docId: hiddenDocId, view: { zoom: 2, x: -500, y: -200 }, size: { w: 1200, h: 700 } });
      setZoomControlPlace('topbar');
      await act(async () => root2.render(createElement(ZoomPill, { docId: hiddenDocId, variant: 'topbar' })));
      await act(async () => { host2.querySelector<HTMLButtonElement>('.zoom-pill-btn')?.click(); });
      const items = [...document.querySelectorAll<HTMLButtonElement>('.zoom-pill-item')];
      expect(items.find((b) => b.textContent?.includes('Fit page'))?.getAttribute('aria-checked')).toBe('false');
      expect(items.find((b) => b.textContent?.includes('200%'))?.getAttribute('aria-checked')).toBe('true');
    } finally {
      setZoomControlPlace('topbar');
      await act(async () => root2.unmount());
      host2.remove();
    }
  });
});
