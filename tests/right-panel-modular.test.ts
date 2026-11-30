// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import {
  hasCameraTransform,
  normalizeAngle,
  screenToDocument,
  stageCanvasPadding,
  unprojectViewportDelta,
  unprojectViewportPoint,
  zoomAt,
  type View,
} from '../src/engine/design/viewCoordinates';
import { visibleDocRect } from '../src/engine/design/snapSession';
import {
  DEFAULT_PANEL_LAYOUT,
  bringFloatingToFront,
  clampAllFloating,
  dockAllModules,
  dockModule,
  dockedOpenModules,
  ensureModuleOpen,
  floatModule,
  floatingOpenModules,
  normalizePanelLayout,
  reorderDockedModule,
  setModuleHeight,
  toggleModule,
  toggleModuleCollapse,
  toggleRailSide,
  updateFloatingRect,
} from '../src/components/designer/panelModules';
import { publishStageView, subscribeStageCommands, type StageViewCommand } from '../src/components/designer/stageViewBus';
import { NavigatorModule, navigatorMetrics, navigatorPointToDoc } from '../src/components/designer/NavigatorModule';
import { PanelRail } from '../src/components/designer/PanelRail';
import { ZoomPill } from '../src/components/designer/ZoomPill';
import { zoom as zoomTool } from '../src/components/designer/tools/zoom';
import { DockedModuleCard, FloatingModuleDialog } from '../src/components/designer/PanelModuleCard';
import type { DesignDoc } from '../src/engine/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('viewCoordinates camera transform (non-destructive flip & rotate)', () => {
  const origin = { left: 100, top: 50, width: 800, height: 600 };

  it('identity camera matches exact legacy screenToDocument & zoomAt', () => {
    const view: View = { zoom: 2, x: 40, y: 20 };
    expect(hasCameraTransform(view)).toBe(false);
    const pt = screenToDocument({ x: 340, y: 170 }, view, origin);
    expect(pt).toEqual({ x: 100, y: 50 });
    const z = zoomAt(view, 400, 300, 1.5);
    expect(z.zoom).toBeCloseTo(3);
    expect(z.flipX).toBeUndefined();
  });

  it('flipX and flipY mirror pointer coordinates around viewport center', () => {
    const view: View = { zoom: 1, x: 0, y: 0, flipX: true, flipY: false };
    expect(hasCameraTransform(view)).toBe(true);
    // Viewport center is (origin.left + 400, origin.top + 300) = (500, 350).
    // A point 100px right of center in screen space maps to 100px left of center in local space (x = 300).
    const local = unprojectViewportPoint({ x: 600, y: 350 }, origin, view);
    expect(local.x).toBeCloseTo(300);
    expect(local.y).toBeCloseTo(350 - 50);

    const viewY: View = { zoom: 1, x: 0, y: 0, flipY: true };
    const localY = unprojectViewportPoint({ x: 500, y: 450 }, origin, viewY);
    expect(localY.x).toBeCloseTo(400);
    expect(localY.y).toBeCloseTo(200);
  });

  it('90° rotation maps screen right delta to local up/down cleanly and preserves camera on zoomAt', () => {
    expect(normalizeAngle(-15)).toBe(345);
    expect(normalizeAngle(375)).toBe(15);
    const view: View = { zoom: 2, x: 10, y: 20, rotate: 90, flipX: true };
    const zoomed = zoomAt(view, 400, 300, 2);
    expect(zoomed.rotate).toBe(90);
    expect(zoomed.flipX).toBe(true);

    // Visual rotate(90deg): screen (+10, 0) corresponds to unrotated (0, -10) before flipX.
    const dRot = unprojectViewportDelta(10, 0, { rotate: 90 });
    expect(dRot.x).toBeCloseTo(0);
    expect(dRot.y).toBeCloseTo(-10);
  });
});

describe('panelModules layout state (docked stack, reorder, float & dock)', () => {
  it('normalizes partial or corrupt storage without losing modules', () => {
    const clean = normalizePanelLayout({ railSide: 'outer', openModules: ['layers', 'bogus' as never] });
    expect(clean.railSide).toBe('outer');
    expect(clean.openModules).toEqual(['layers']);
    expect(clean.dockedOrder).toContain('navigator');
    expect(clean.dockedOrder).toContain('fx');
  });

  it('defaults to sketch stack (navigator, layers, props) with outer right rail', () => {
    expect(DEFAULT_PANEL_LAYOUT.railSide).toBe('outer');
    expect(dockedOpenModules(DEFAULT_PANEL_LAYOUT)).toEqual(['navigator', 'layers', 'props']);
    expect(floatingOpenModules(DEFAULT_PANEL_LAYOUT)).toEqual([]);
  });

  it('toggles, collapses, reorders, floats, clamps, and re-docks modules', () => {
    let layout = toggleModule(DEFAULT_PANEL_LAYOUT, 'color');
    expect(dockedOpenModules(layout)).toContain('color');

    layout = toggleModuleCollapse(layout, 'navigator');
    expect(layout.collapsedModules).toContain('navigator');

    layout = reorderDockedModule(layout, 'color', 'navigator', 'before');
    expect(dockedOpenModules(layout)[0]).toBe('color');

    layout = floatModule(layout, 'color', { x: 9999, y: -50 }, { w: 1000, h: 700 });
    expect(dockedOpenModules(layout)).not.toContain('color');
    expect(floatingOpenModules(layout)).toEqual(['color']);
    // Clamped inside viewport bounds
    expect(layout.floating.color!.x).toBeLessThanOrEqual(1000 - layout.floating.color!.w);
    expect(layout.floating.color!.y).toBeGreaterThanOrEqual(48);

    layout = floatModule(layout, 'fx', { x: 200, y: 120 }, { w: 1000, h: 700 });
    const zBefore = layout.floating.color!.z;
    layout = bringFloatingToFront(layout, 'color');
    expect(layout.floating.color!.z).toBeGreaterThan(zBefore);
    expect(layout.floating.color!.z).toBeGreaterThan(layout.floating.fx!.z);

    layout = updateFloatingRect(layout, 'color', { x: 120, y: 140, w: 320, h: 360 }, { w: 1000, h: 700 });
    expect(layout.floating.color).toMatchObject({ x: 120, y: 140, w: 320, h: 360 });

    layout = dockModule(layout, 'color');
    expect(floatingOpenModules(layout)).toEqual(['fx']);
    expect(dockedOpenModules(layout)).toContain('color');

    layout = dockAllModules(layout);
    expect(floatingOpenModules(layout)).toEqual([]);

    layout = ensureModuleOpen(layout, 'ai');
    expect(dockedOpenModules(layout)).toContain('ai');

    layout = setModuleHeight(layout, 'layers', 320);
    expect(layout.heights.layers).toBe(320);
    layout = setModuleHeight(layout, 'layers', null);
    expect(layout.heights.layers).toBeUndefined();

    layout = toggleRailSide(layout);
    expect(layout.railSide).toBe('inner');
  });
});

describe('NavigatorModule, PanelRail, DockedModuleCard & FloatingModuleDialog DOM interactions', () => {
  it('NavigatorModule dispatches flip, rotate, zoom, and reset commands to stageViewBus', () => {
    const doc = { id: 'doc-1', name: 'Test', width: 800, height: 600, layers: [] } as unknown as DesignDoc;
    publishStageView({ docId: 'doc-1', view: { zoom: 1, x: 0, y: 0 }, size: { w: 800, h: 600 } });
    const cmds: StageViewCommand[] = [];
    const unsub = subscribeStageCommands((c) => cmds.push(c));

    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(createElement(NavigatorModule, { doc })));

    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Flip view horizontally (non-destructive)"]')!.click());
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Rotate view 15° clockwise"]')!.click());
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Zoom in"]')!.click());
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Fit canvas"]')!.click());

    expect(cmds).toEqual([
      { kind: 'camera', patch: { flipX: true } },
      { kind: 'camera', patch: { rotate: 15 } },
      { kind: 'setZoom', zoom: 1.25 },
      { kind: 'fit' },
    ]);

    unsub();
    act(() => root.unmount());
    host.remove();
  });

  it('PanelRail, DockedModuleCard and FloatingModuleDialog expose grip, float, dock, and rail-side controls', () => {
    const onToggleModule = vi.fn();
    const onFloat = vi.fn();
    const onDock = vi.fn();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);

    act(() => root.render(createElement('div', null,
      createElement(PanelRail, {
        layout: DEFAULT_PANEL_LAYOUT,
        collapsed: false,
        pendingPaintLayer: undefined,
        onToggleModule,
        onToggleCollapse: vi.fn(),
        onToggleRailSide: vi.fn(),
        onDockAll: vi.fn(),
        onRestoreLayout: vi.fn(),
      }),
      createElement(DockedModuleCard, {
        id: 'color',
        collapsed: false,
        isDragging: false,
        dropEdge: null,
        onToggleCollapse: vi.fn(),
        onFloat,
        onClose: vi.fn(),
        onResizeHeight: vi.fn(),
        onGripPointerDown: vi.fn(),
        children: createElement('div', null, 'color-body'),
      }),
      createElement(FloatingModuleDialog, {
        id: 'fx',
        rect: { x: 100, y: 80, w: 280, h: 320, z: 12 },
        onFocus: vi.fn(),
        onCommitRect: vi.fn(),
        onDock,
        onClose: vi.fn(),
        onDockZoneHover: vi.fn(),
        isOverDock: () => false,
        children: createElement('div', null, 'fx-body'),
      }),
    )));

    act(() => host.querySelector<HTMLButtonElement>('.panel-rail-btn[aria-label="Color"]')!.click());
    expect(onToggleModule).toHaveBeenCalledWith('color');

    expect(host.querySelector('.dock-module-grip')).not.toBeNull();
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Float Color as dialog"]')!.click());
    expect(onFloat).toHaveBeenCalledTimes(1);

    expect(host.querySelector('.floating-module[data-floating-module="fx"]')).not.toBeNull();
    expect(host.querySelector('[aria-label="Pin Effects (FX) in place"]')).not.toBeNull();
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Return Effects (FX) to dock"]')!.click());
    expect(onDock).toHaveBeenCalledTimes(1);

    act(() => root.unmount());
    host.remove();
  });

  it('adversarial: Navigator pan inverts flipX, flipY, 90deg and 30deg and fits rotated page inside 220x120', () => {
    const W = 220, H = 120;
    const forward = (docX: number, docY: number, docW: number, docH: number, cam: { flipX?: boolean; flipY?: boolean; rotate?: number }) => {
      const m = navigatorMetrics(docW, docH, cam, W, H);
      const lx = m.ox + docX * m.scale;
      const ly = m.oy + docY * m.scale;
      const sx = (cam.flipX ? -1 : 1) * (lx - W / 2);
      const sy = (cam.flipY ? -1 : 1) * (ly - H / 2);
      const rad = ((cam.rotate ?? 0) * Math.PI) / 180;
      return { x: W / 2 + sx * Math.cos(rad) - sy * Math.sin(rad), y: H / 2 + sx * Math.sin(rad) + sy * Math.cos(rad) };
    };

    // Terra #1: 1080x1080 doc with flipX, clicking where x=806.4 is drawn must map back to 806.4 (not 273.6).
    for (const cam of [{ flipX: true }, { flipY: true }, { rotate: 90 }, { rotate: 30 }, { rotate: 45, flipX: true }]) {
      const drawn = forward(806.4, 210, 1080, 1080, cam);
      const mapped = navigatorPointToDoc(drawn.x, drawn.y, 1080, 1080, cam, W, H);
      expect(mapped.x).toBeCloseTo(806.4, 3);
      expect(mapped.y).toBeCloseTo(210, 3);
    }

    // At 90deg on a wide 1000x500 doc, the rotated page still fits inside 220x120 without clipping.
    const m90 = navigatorMetrics(1000, 500, { rotate: 90 }, W, H);
    expect(m90.dw).toBeLessThanOrEqual(H - 12 + 0.01);
    expect(m90.dh).toBeLessThanOrEqual(W - 12 + 0.01);
  });

  it('adversarial: z-index stays bounded below popovers (100), resize does not shift x, and floating rect is preserved on close/reopen', () => {
    let layout = floatModule(DEFAULT_PANEL_LAYOUT, 'color', { x: 600, y: 120 }, { w: 1000, h: 700 });
    layout = floatModule(layout, 'fx', { x: 200, y: 140 }, { w: 1000, h: 700 });
    for (let i = 0; i < 200; i++) {
      layout = bringFloatingToFront(layout, i % 2 === 0 ? 'color' : 'fx');
    }
    expect(layout.floating.color!.z).toBeLessThanOrEqual(2);
    expect(layout.floating.fx!.z).toBeLessThanOrEqual(2);

    // Resizing width near right edge clamps w to fit without shifting x left.
    layout = updateFloatingRect(layout, 'color', { w: 900, h: 900 }, { w: 1000, h: 700 });
    expect(layout.floating.color!.x).toBe(600);
    expect(layout.floating.color!.x + layout.floating.color!.w).toBeLessThanOrEqual(992);
    expect(layout.floating.color!.y + layout.floating.color!.h).toBeLessThanOrEqual(692);

    // Shrinking window re-clamps floating dialogs inside viewport.
    layout = clampAllFloating(layout, 500, 400);
    expect(layout.floating.color!.x + layout.floating.color!.w).toBeLessThanOrEqual(492);
    expect(layout.floating.color!.y + layout.floating.color!.h).toBeLessThanOrEqual(392);

    // Closing a floating module via rail preserves its floating position on reopen.
    const savedRect = { ...layout.floating.color! };
    layout = toggleModule(layout, 'color', { w: 500, h: 400 });
    expect(floatingOpenModules(layout)).not.toContain('color');
    layout = toggleModule(layout, 'color', { w: 500, h: 400 });
    expect(floatingOpenModules(layout)).toContain('color');
    expect(layout.floating.color!.x).toBe(savedRect.x);
  });

  it('adversarial: stageCanvasPadding covers rotated corners, visibleDocRect reflects 90deg camera, and normalizePanelLayout rejects NaN/Infinity', () => {
    expect(stageCanvasPadding({ w: 1200, h: 700 }, { rotate: 0 })).toBe(0);
    const pad = stageCanvasPadding({ w: 1200, h: 700 }, { rotate: 45 });
    expect(700 + pad * 2).toBeGreaterThanOrEqual(Math.hypot(1200, 700));

    // At 90deg on 1200x600 with zoom=1, x=0, y=0: visible doc y spans [-300, 900], not [0, 600].
    const rect90 = visibleDocRect({ zoom: 1, x: 0, y: 0, rotate: 90 }, { w: 1200, h: 600 });
    expect(rect90.y0).toBeCloseTo(-300, 3);
    expect(rect90.y1).toBeCloseTo(900, 3);
    expect(rect90.x0).toBeCloseTo(300, 3);
    expect(rect90.x1).toBeCloseTo(900, 3);

    // Reject NaN/Infinity in persisted floating rects.
    const normalized = normalizePanelLayout({
      floating: { color: { x: Number.NaN, y: 100, w: 280, h: Number.POSITIVE_INFINITY, z: 1 } },
    });
    expect(normalized.floating.color).toBeUndefined();
  });

  it('PanelRail settings menu exposes hover-peek and panel-side toggles, and hover fires onHoverModule when standalone + hoverPeek enabled', () => {
    const prevRO = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
    const onHoverModule = vi.fn();
    const onToggleHoverPeek = vi.fn();
    const onTogglePanelSide = vi.fn();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);

    act(() => root.render(createElement(PanelRail, {
      layout: DEFAULT_PANEL_LAYOUT,
      collapsed: true,
      standalone: true,
      pendingPaintLayer: undefined,
      onToggleModule: vi.fn(),
      onHoverModule,
      onLeaveRail: vi.fn(),
      onToggleCollapse: vi.fn(),
      onTogglePanelSide,
      onToggleRailSide: vi.fn(),
      onToggleHoverPeek,
      onDockAll: vi.fn(),
      onRestoreLayout: vi.fn(),
    })));

    // Hovering an icon on standalone rail triggers ephemeral hover preview.
    const navBtn = host.querySelector<HTMLButtonElement>('.panel-rail-btn[aria-label="Navigator"]')!;
    act(() => { navBtn.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); });
    expect(onHoverModule).toHaveBeenCalledWith('navigator');

    // Opening the "..." settings menu renders both new toggles.
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Panel settings & layout"]')!.click());
    const menuItems = [...document.body.querySelectorAll<HTMLButtonElement>('.popover .menu button')];
    const labels = menuItems.map((b) => b.textContent ?? '');
    expect(labels.some((t) => t.includes('Peek panels on hover'))).toBe(true);
    expect(labels.some((t) => t.includes('Move panel to left side'))).toBe(true);

    act(() => menuItems.find((b) => (b.textContent ?? '').includes('Peek panels on hover'))!.click());
    expect(onToggleHoverPeek).toHaveBeenCalledTimes(1);

    act(() => menuItems.find((b) => (b.textContent ?? '').includes('Move panel to left side'))!.click());
    expect(onTogglePanelSide).toHaveBeenCalledTimes(1);

    act(() => root.unmount());
    host.remove();
    globalThis.ResizeObserver = prevRO;
  });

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

    // ensureModuleOpen clears stale lastFloating when opening a module docked.
    let staleLayout = floatModule(DEFAULT_PANEL_LAYOUT, 'props', { x: 100, y: 100 }, { w: 1200, h: 800 });
    staleLayout = toggleModule(staleLayout, 'props', { w: 1200, h: 800 });
    expect(staleLayout.lastFloating?.props).toBeDefined();
    staleLayout = ensureModuleOpen(staleLayout, 'props');
    expect(staleLayout.openModules).toContain('props');
    expect(staleLayout.lastFloating?.props).toBeUndefined();
  });
});
