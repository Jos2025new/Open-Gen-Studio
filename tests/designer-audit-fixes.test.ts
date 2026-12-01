// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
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
import { FxModule } from '../src/components/designer/PanelExtraModules';
import { DockedModuleCard, FloatingModuleDialog } from '../src/components/designer/PanelModuleCard';
import { ZoomPill } from '../src/components/designer/ZoomPill';
import { NavigatorModule } from '../src/components/designer/NavigatorModule';
import { DesignerCorner, setDesignerChatDraft, useCorner } from '../src/components/node/NodeSide';
import { createDoc, NEW_DOC_BACKGROUND_PREF } from '../src/engine/design/doc';
import { publishStageView, subscribeStageCommands } from '../src/components/designer/stageViewBus';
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
      expect(host.textContent).toContain('New effect layer');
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
});
