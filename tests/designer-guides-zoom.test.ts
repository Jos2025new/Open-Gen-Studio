// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
vi.mock('../src/lib/idb', () => ({ stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined }, cacheDb: { get: async () => undefined, set: async () => undefined }, getAssetBlob: async () => undefined, putAssetBlob: async () => undefined }));
import { subscribeStageCommands, type StageViewCommand } from '../src/components/designer/stageViewBus';
import { GuidesMenuButton, focusGuidesInPanel } from '../src/components/designer/GuidesCard';
import { NavigatorModule } from '../src/components/designer/NavigatorModule';
import { TransformModule } from '../src/components/designer/PanelExtraModules';
import { ZoomPill } from '../src/components/designer/ZoomPill';
import { zoom as zoomTool } from '../src/components/designer/tools/zoom';
import { addDoc } from '../src/engine/design/actions';
import { createDoc } from '../src/engine/design/doc';
import { setUi, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('ZoomPill, GuidesMenuButton, NavigatorModule guides footer & TransformModule', () => {
  it('ZoomPill renders inline -/+ and vertical dropdown with Fit page, Fit width and presets, and Zoom tool scrubs dynamically', () => {
    const prevRO = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
    const cmds: StageViewCommand[] = [];
    const unsub = subscribeStageCommands((cmd) => cmds.push(cmd));
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);

    act(() => root.render(createElement(ZoomPill, { docId: 'd1', variant: 'corner' })));
    act(() => host.querySelector<HTMLButtonElement>('.zoom-pill-btn')!.click());

    const items = [...document.body.querySelectorAll<HTMLButtonElement>('.zoom-pill-item')];
    const texts = items.map((b) => b.textContent?.trim());
    expect(texts.slice(0, 4)).toEqual(['Fit page', 'Fit width', '50%', '70%']);
    expect(texts).toContain('150%');
    expect(texts).toContain('400%');

    act(() => items.find((b) => b.textContent?.trim() === 'Fit width')!.click());
    expect(cmds.at(-1)).toEqual({ kind: 'fitWidth' });

    act(() => root.unmount());
    host.remove();
    unsub();
    globalThis.ResizeObserver = prevRO;

    // Scrubby Zoom tool: drag up zooms in, drag down zooms out, and resets scrubbingZoom on pointerup.
    let currentView = { zoom: 1, x: 0, y: 0 };
    let scrubbing = false;
    const dragRef: { current: unknown } = { current: null };
    const fakeEl = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) };
    const state = {
      drag: dragRef,
      view: currentView,
      wrapRef: { current: fakeEl },
      canvasRef: { current: null },
      setScrubbingZoom: (v: boolean) => { scrubbing = v; },
      setView: (fn: (v: typeof currentView) => typeof currentView) => { currentView = fn(currentView); },
    } as never;

    zoomTool.down({ state, current: {} as never, act: null, p: { x: 400, y: 300 }, e: { clientX: 400, clientY: 300 } as never });
    const d = dragRef.current as never;
    zoomTool.gestures.zoom.move({ state, d, p: { x: 400, y: 200 }, e: { clientX: 400, clientY: 200 } as never });
    expect(scrubbing).toBe(true);
    expect(currentView.zoom).toBeGreaterThan(1.5);
    zoomTool.gestures.zoom.move({ state, d, p: { x: 400, y: 420 }, e: { clientX: 400, clientY: 420 } as never });
    expect(currentView.zoom).toBeLessThan(0.7);
    zoomTool.gestures.zoom.up({ state, d, e: { clientX: 400, clientY: 420 } as never });
    expect(scrubbing).toBe(false);
  });

  it('GuidesMenuButton provides dedicated TopBar controls, quick page guides, and panel focus link', () => {
    const prevRO = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
    const sid = useStore.getState().activeSessionId;
    const prevSession = useStore.getState().sessions[sid];
    const prevUi = useStore.getState().ui;
    const doc = createDoc('GuidesTop', 600, 400);
    addDoc(sid, doc);
    useStore.setState((s) => ({ ui: { ...s.ui, rulers: false, showGuides: true, lockGuides: false } }));

    const focused: string[] = [];
    const onFocusModule = (e: Event) => focused.push((e as CustomEvent<string>).detail);
    window.addEventListener('ogs:panel-focus-module', onFocusModule);
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);

    const renderLive = () => {
      const liveDoc = useStore.getState().sessions[sid].docs.find((d) => d.id === doc.id)!;
      act(() => root.render(createElement(GuidesMenuButton, { sessionId: sid, doc: liveDoc })));
    };

    try {
      renderLive();
      const btn = host.querySelector<HTMLButtonElement>('.topbar-guides-btn')!;
      expect(btn).not.toBeNull();
      act(() => btn.click());

      const popSel = '.popover[aria-label="Guides & rulers"]';
      const switches = [...document.body.querySelectorAll<HTMLButtonElement>(`${popSel} [role="switch"]`)];
      expect(switches.map((s) => s.textContent)).toEqual(['Show rulers', 'Show guides', 'Lock guides', 'Snap to guides', 'Show grid', 'Snap to grid']);

      act(() => switches[0].click());
      expect(useStore.getState().ui.rulers).toBe(true);
      act(() => switches[1].click());
      expect(useStore.getState().ui.showGuides).toBe(false);
      act(() => switches[2].click());
      expect(useStore.getState().ui.lockGuides).toBe(true);
      act(() => switches[3].click());
      expect(useStore.getState().ui.snapByMode?.drawing).toMatchObject({ on: true, guides: true });
      act(() => switches[3].click());
      expect(useStore.getState().ui.snapByMode?.drawing?.guides).toBe(false);

      const aroundBtn = [...document.body.querySelectorAll<HTMLButtonElement>(`${popSel} button`)].find((b) => b.textContent?.includes('Guides around page'))!;
      act(() => aroundBtn.click());
      renderLive();
      expect(document.body.querySelector(`${popSel} .pop-sub`)?.textContent).toBe('4 guides');

      const clearBtn = () => [...document.body.querySelectorAll<HTMLButtonElement>(`${popSel} button`)].find((b) => b.textContent === 'Clear all')!;
      // Guides are locked above: Clear all is off and says why; unlocked, it clears.
      expect(clearBtn().disabled).toBe(true);
      expect(clearBtn().getAttribute('data-tip')).toBe('Guides are locked');
      act(() => setUi({ lockGuides: false }));
      act(() => clearBtn().click());
      renderLive();
      expect(document.body.querySelector(`${popSel} .pop-sub`)).toBeNull();

      const moreBtn = document.body.querySelector<HTMLButtonElement>('.guides-pop-more')!;
      act(() => moreBtn.click());
      expect(focused).toEqual(['transform']);
      expect(document.body.querySelector(popSel)).toBeNull();
    } finally {
      window.removeEventListener('ogs:panel-focus-module', onFocusModule);
      act(() => root.unmount());
      host.remove();
      useStore.setState((s) => ({ sessions: { ...s.sessions, [sid]: prevSession }, ui: prevUi }));
      globalThis.ResizeObserver = prevRO;
    }
  });

  it('NavigatorModule exposes single Guides… panel jump without redundant chips, and TransformModule hosts Guides & rulers', () => {
    const prevRO = globalThis.ResizeObserver;
    const prevGetCtx = HTMLCanvasElement.prototype.getContext;
    globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
    HTMLCanvasElement.prototype.getContext = () => null;
    const sid = useStore.getState().activeSessionId;
    const prevSession = useStore.getState().sessions[sid];
    const prevUi = useStore.getState().ui;
    const doc = { ...createDoc('GuidesNav', 600, 400), guides: { x: [100], y: [200] } };
    addDoc(sid, doc);
    useStore.setState((s) => ({ ui: { ...s.ui, rulers: false, showGuides: true } }));

    const focused: string[] = [];
    const onFocusModule = (e: Event) => focused.push((e as CustomEvent<string>).detail);
    window.addEventListener('ogs:panel-focus-module', onFocusModule);
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);

    try {
      act(() => root.render(createElement(NavigatorModule, { doc })));
      expect(host.querySelector('[aria-label="Toggle rulers (Shift+R)"]')).toBeNull();
      expect(host.querySelector('[aria-label="Toggle guides"]')).toBeNull();
      const moreBtn = host.querySelector<HTMLButtonElement>('[aria-label="Open Guides & rulers panel"]')!;
      expect(moreBtn.textContent).toBe('Guides · 2…');

      act(() => moreBtn.click());
      expect(focused).toEqual(['transform']);

      // Cold mount of TransformModule consumes pending focus signal and opens Guides & rulers.
      act(() => root.render(createElement(TransformModule, { sessionId: sid, doc })));
      const section = host.querySelector<HTMLDetailsElement>('details[data-section="guides"]')!;
      expect(section).not.toBeNull();
      expect(section.open).toBe(true);
      expect(section.querySelector('.guides-card')).not.toBeNull();

      // Re-opens automatically when manually folded and re-focused.
      act(() => {
        section.open = false;
        section.dispatchEvent(new Event('toggle'));
      });
      expect(section.open).toBe(false);
      act(() => focusGuidesInPanel());
      expect(section.open).toBe(true);
    } finally {
      window.removeEventListener('ogs:panel-focus-module', onFocusModule);
      act(() => root.unmount());
      host.remove();
      HTMLCanvasElement.prototype.getContext = prevGetCtx;
      useStore.setState((s) => ({ sessions: { ...s.sessions, [sid]: prevSession }, ui: prevUi }));
      globalThis.ResizeObserver = prevRO;
    }
  });
});
