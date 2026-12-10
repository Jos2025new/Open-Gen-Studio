// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
vi.mock('../src/lib/idb', () => ({ stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined }, cacheDb: { get: async () => undefined, set: async () => undefined } }));
import { ToolDock } from '../src/components/designer/ToolDock';
import { setDesignerToolbarPlace } from '../src/components/designer/ToolPalette';
import { Composer } from '../src/components/composer/Composer';
import { useCorner } from '../src/components/node/NodeSide';
import { DesignerCorner } from '../src/components/designer/DesignerSideFrame';
import { bringFloatingSurface, floatingSurfaceZ } from '../src/components/designer/panelModules';
import { createDoc } from '../src/engine/design/doc';
import { setComposer, setUi, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const initialUi = useStore.getState().ui;

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  useStore.setState({ ui: { ...initialUi, tool: 'brush', selectShape: 'rect' } });
});
afterEach(() => {
  useStore.setState({ ui: initialUi });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('right-panel audit fixes', () => {
  it('ToolsGridButton and Layout are never both .is-active at the same time', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(createElement(ToolDock, {
        sessionId: 'test',
        doc: { ...createDoc('Dock', 100, 100), paintMode: 'drawing' },
        vertical: true,
        side: 'right',
      })));
      const toolsBtn = () => [...host.querySelectorAll<HTMLButtonElement>('[aria-label="Tools"] button')].find((b) => b.getAttribute('aria-label')?.startsWith('Tools · '))!;
      const layoutBtn = () => [...host.querySelectorAll<HTMLButtonElement>('[aria-label="Tools"] button')].find((b) => b.getAttribute('aria-label') === 'Layout')!;
      expect(toolsBtn().classList.contains('is-active')).toBe(true);
      expect(layoutBtn().classList.contains('is-active')).toBe(false);

      await act(async () => { layoutBtn().click(); });
      expect(layoutBtn().classList.contains('is-active')).toBe(true);
      expect(toolsBtn().classList.contains('is-active')).toBe(false);
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it('right-docked vertical ToolDock opens variants chevron toward the left', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(createElement(ToolDock, {
        sessionId: 'test',
        doc: { ...createDoc('Dock', 100, 100), paintMode: 'drawing' },
        vertical: true,
        side: 'right',
      })));
      const toolsBtn = [...host.querySelectorAll<HTMLButtonElement>('[aria-label="Tools"] button')].find((b) => b.getAttribute('aria-label')?.startsWith('Tools · '))!;
      await act(async () => { toolsBtn.click(); });
      await act(async () => { [...document.querySelectorAll<HTMLButtonElement>('.tools-grid-pop .menu-item')].find((b) => b.textContent === 'Brush')!.click(); });
      expect(host.querySelector('.lucide-chevron-left')).not.toBeNull();
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it('shared floating z-order brings chat and inspector modules cleanly to front within 41..52', () => {
    bringFloatingSurface('module:layers');
    bringFloatingSurface('chat');
    expect(floatingSurfaceZ('chat')).toBeGreaterThan(floatingSurfaceZ('module:layers'));
    bringFloatingSurface('module:layers');
    expect(floatingSurfaceZ('module:layers')).toBeGreaterThan(floatingSurfaceZ('chat'));
    expect(floatingSurfaceZ('module:layers')).toBeLessThanOrEqual(52);
    expect(floatingSurfaceZ('chat')).toBeGreaterThanOrEqual(41);
  });

  it('static contracts: IME guard, side-right popup direction, docked-side clearance, and render-only clamp', () => {
    const nodeSide = readFileSync('src/components/designer/DesignerSideFrame.tsx', 'utf8');
    const nodeSideCss = readFileSync('src/styles/designer-side.css', 'utf8');
    const toolDockCss = readFileSync('src/styles/tool-dock.css', 'utf8');
    const layersPanel = readFileSync('src/components/designer/LayersPanel.tsx', 'utf8');
    const workspace = readFileSync('src/components/designer/DesignerWorkspace.tsx', 'utf8');

    expect(nodeSide).toContain('!e.nativeEvent.isComposing');
    expect(nodeSide).toContain('useDesignerChatUi');
    expect(nodeSideCss).toContain('.designer-side.is-side-right .node-side.designer-corner');
    expect(nodeSideCss).toContain('body:has(.designer-side:not(.is-side-right)) .node-side.designer-corner.is-chat-float.is-docked-side');
    expect(nodeSideCss).toContain('body:has(.panel-side-left):has(.designer-side.is-side-right) .node-side.designer-corner.is-chat-float.is-docked-side');
    expect(toolDockCss).not.toContain('calc(var(--layers-w, 0px) + 4rem)');
    expect(layersPanel).not.toContain('clampAllFloating');
    expect(workspace).not.toContain('s.hydrated');
  });

  it('focusComposer focuses the side Create/Conversation input and does not re-open on later mode/toolbar/workspace changes', async () => {
    const rafs: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { rafs.push(cb); return rafs.length; });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const sid = useStore.getState().activeSessionId;
    setDesignerToolbarPlace('left');
    useCorner.setState({ open: false, view: 'create' });
    useStore.setState((s) => ({ ui: { ...s.ui, workspace: 'designer', focusComposer: 0 } }));
    setComposer({ mode: 'image' });

    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(createElement(
        'div',
        null,
        createElement(Composer),
        createElement(DesignerCorner, { sessionId: sid, toolbarPlace: 'left' }),
      )));

      // 1) New focusComposer request in image mode opens Create and focuses .side-prompt
      await act(async () => { setUi({ focusComposer: 1 }); });
      expect(useCorner.getState()).toEqual({ open: true, view: 'create' });
      await act(async () => { while (rafs.length) rafs.shift()!(0); });
      expect(document.activeElement).toBe(document.querySelector('.designer-corner .side-prompt'));

      // 2) Close panel, then change mode, toolbarPlace, and workspace -> stale focusComposer=1 must NOT re-open panel
      await act(async () => { useCorner.setState({ open: false }); });
      await act(async () => { setComposer({ mode: 'agent' }); });
      await act(async () => { setDesignerToolbarPlace('right'); });
      await act(async () => { setUi({ workspace: 'chat' }); });
      await act(async () => { setUi({ workspace: 'designer' }); });
      expect(useCorner.getState().open).toBe(false);

      // 3) New focusComposer request in agent mode opens Conversation and focuses .side-chat-input
      await act(async () => { setUi({ focusComposer: 2 }); });
      expect(useCorner.getState()).toEqual({ open: true, view: 'chat' });
      await act(async () => { while (rafs.length) rafs.shift()!(0); });
      expect(document.activeElement).toBe(document.querySelector('.designer-corner .side-chat-input'));
    } finally {
      setDesignerToolbarPlace('bottom');
      useCorner.setState({ open: false, view: 'create' });
      await act(async () => root.unmount());
      host.remove();
    }
  });
});
