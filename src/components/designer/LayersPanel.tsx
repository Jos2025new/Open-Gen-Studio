import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import '../../styles/layers-peek.css';
import type { DesignDoc, Layer } from '../../engine/types';
import { getViewportTier, notifyOverlayOpen, onOtherOverlayOpen, useViewportTier } from '../../lib/breakpoints';
import { usePref } from '../ui/hooks';
import { pendingRasterPaintLayer, subscribeRasterPaintGate } from '../../engine/design/rasterLimit';
import { layerSelection, useLayerSelection } from '../../engine/design/selection';
import { usePropsOnPick } from './usePropsOnPick';
import {
  DEFAULT_PANEL_LAYOUT,
  PANEL_LAYOUT_KEY,
  PANEL_LAYOUT_SYNC_EVENT,
  bringFloatingToFront,
  clampFloatingRect,
  dockAllModules,
  dockModule,
  dockedOpenModules,
  ensureModuleOpen,
  floatModule,
  floatingOpenModules,
  isPanelModuleId,
  normalizePanelLayout,
  reorderDockedModule,
  reorderRailModule,
  setModuleHeight,
  toggleEnabledModule,
  toggleFloatingTransform,
  toggleFlushDock,
  toggleHoverPeek,
  toggleModule,
  toggleModuleCollapse,
  togglePanelSide,
  toggleRailSide,
  updateFloatingRect,
  type PanelLayout,
  type PanelModuleId,
} from './panelModules';
import { PanelRail } from './PanelRail';
import { DockedModuleCard, FloatingModuleDialog } from './PanelModuleCard';
import { NavigatorModule } from './NavigatorModule';
import { PagesModule } from './PagesModule';
import { LayersModule } from './LayersModule';
import { AdjustModule } from './AdjustModule';
import { UploadsModule } from './UploadsModule';
import { PropertiesModule } from './PropertiesModule';
import { ColorModule } from './ColorModule';
import { AiOpsModule, FxModule, GuidesModule, ToolModule, TransformModule } from './PanelExtraModules';
import { MobileBottomSheet, type SheetDetent } from './MobileBottomSheet';
import { FramesCard } from './FramesCard';
import { TypePanelModule } from './TypePanelModule';

const MIN_W = 248;
const MAX_W = 540;
const DEFAULT_W = 280;

export function LayersPanel({
  sessionId,
  doc,
  selectedCurve,
}: {
  sessionId: string;
  doc: DesignDoc;
  selectedCurve: { layerId: string; strokeId: string } | null;
}) {
  const pendingPaintId = useSyncExternalStore(subscribeRasterPaintGate, pendingRasterPaintLayer);
  const pendingPaintLayer = doc.layers.find((item): item is Extract<Layer, { type: 'raster' }> => item.id === pendingPaintId && item.type === 'raster');

  const [savedWidth, setSavedWidth] = usePref('ogs:layers-width', DEFAULT_W);
  const clampedSavedWidth = typeof savedWidth === 'number' && Number.isFinite(savedWidth)
    ? Math.min(MAX_W, Math.max(MIN_W, savedWidth))
    : DEFAULT_W;
  const [draftWidth, setDraftWidth] = useState<number | null>(null);
  const draftWidthRef = useRef<number | null>(null);
  const width = draftWidth ?? clampedSavedWidth;

  const [savedCollapsed, setCollapsed] = usePref('ogs:layers-collapsed', false);
  const tier = useViewportTier();
  const isMobile = tier === 'mobile';
  const isTablet = tier === 'tablet';
  const collapsed = savedCollapsed;
  const [savedLayout, setSavedLayout] = usePref<PanelLayout>(PANEL_LAYOUT_KEY, DEFAULT_PANEL_LAYOUT);
  const layout = useMemo(() => normalizePanelLayout(savedLayout), [savedLayout]);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const updateLayout = useCallback((fn: (cur: PanelLayout) => PanelLayout) => {
    const next = fn(layoutRef.current);
    if (next === layoutRef.current) return;
    layoutRef.current = next;
    setSavedLayout(next);
    window.dispatchEvent(new CustomEvent<PanelLayout>(PANEL_LAYOUT_SYNC_EVENT, { detail: next }));
  }, [setSavedLayout]);

  useEffect(() => {
    const onSync = (e: Event) => {
      const detail = (e as CustomEvent<PanelLayout | undefined>).detail;
      if (!detail) return;
      const normalized = normalizePanelLayout(detail);
      if (normalized.panelSide === layoutRef.current.panelSide) return;
      layoutRef.current = normalized;
      setSavedLayout(normalized);
    };
    window.addEventListener(PANEL_LAYOUT_SYNC_EVENT, onSync);
    return () => window.removeEventListener(PANEL_LAYOUT_SYNC_EVENT, onSync);
  }, [setSavedLayout]);

  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [mobileSheetDetent, setMobileSheetDetent] = useState<SheetDetent>('half');
  const [mobileSheetModule, setMobileSheetModule] = usePref<PanelModuleId>('ogs:mbs-module', 'layers');

  // Ephemeral drawer when collapsed: hover previews without mutating openModules; click locks the drawer open without auto-pinning.
  const [drawerModule, setDrawerModule] = useState<PanelModuleId | null>(null);
  const [drawerLocked, setDrawerLocked] = useState(false);
  const hoverCloseTimer = useRef<number | undefined>(undefined);
  const clearHoverTimer = useCallback(() => { window.clearTimeout(hoverCloseTimer.current); }, []);
  const scheduleHoverClose = useCallback(() => {
    window.clearTimeout(hoverCloseTimer.current);
    hoverCloseTimer.current = window.setTimeout(() => {
      const activeEl = document.activeElement;
      const selectFocused = Boolean(activeEl && activeEl.tagName === 'SELECT' && panelRef.current?.contains(activeEl));
      if (selectFocused || panelRef.current?.querySelector('[aria-haspopup][aria-expanded="true"]')) {
        scheduleHoverClose();
        return;
      }
      setDrawerModule((cur) => (cur ? null : cur));
    }, 260);
  }, []);
  useEffect(() => () => window.clearTimeout(hoverCloseTimer.current), []);
  useEffect(() => { if (!drawerModule) setDrawerLocked(false); }, [drawerModule]);
  useEffect(() => { if (!collapsed) { clearHoverTimer(); setDrawerModule(null); setDrawerLocked(false); } }, [collapsed, clearHoverTimer]);
  useEffect(() => {
    if (isTablet && (!collapsed || drawerModule)) notifyOverlayOpen('inspector');
  }, [isTablet, collapsed, drawerModule]);
  useEffect(() => {
    if (!isTablet) return;
    return onOtherOverlayOpen('inspector', () => { setDrawerModule(null); setDrawerLocked(false); setCollapsed(true); });
  }, [isTablet, setCollapsed]);

  const collapsedRef = useRef(collapsed);
  collapsedRef.current = collapsed;

  const panelRef = useRef<HTMLElement | null>(null);
  const resize = useRef<{ x: number; w: number } | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const [dockDropHighlight, setDockDropHighlight] = useState(false);
  const [floatDropSlot, setFloatDropSlot] = useState<{ targetId: PanelModuleId; edge: 'before' | 'after' } | null>(null);

  const [moduleDrag, setModuleDrag] = useState<{
    id: PanelModuleId;
    startX: number;
    startY: number;
    active: boolean;
    willFloat: boolean;
    targetId: PanelModuleId | null;
    edge: 'before' | 'after';
  } | null>(null);
  const moduleDragRef = useRef(moduleDrag);
  moduleDragRef.current = moduleDrag;

  useEffect(() => () => { dragCleanupRef.current?.(); }, []);

  const scrollModuleIntoView = useCallback((id: PanelModuleId) => {
    requestAnimationFrame(() => {
      const el = panelRef.current?.querySelector<HTMLElement>(`.dock-module[data-module="${id}"]`);
      el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }, []);

  // Restore usePropsOnPick (selecting an object with Edit focuses Properties without mutating when already open).
  useLayerSelection((st) => st.byDoc[doc.id]);
  const picked = layerSelection(doc.id, doc.activeLayerId, doc.layers.map((l) => l.id));
  const propsTabState = layout.openModules.includes('props') && !layout.collapsedModules.includes('props') ? 'props' : 'layers';
  usePropsOnPick(propsTabState, (next) => {
    if (next === 'props' && !collapsedRef.current) {
      updateLayout((cur) => ensureModuleOpen(cur, 'props'));
      scrollModuleIntoView('props');
    }
  }, picked, doc.id);

  useEffect(() => {
    const focusModule = (ev: Event) => {
      const id = (ev as CustomEvent).detail;
      if (!isPanelModuleId(id)) return;
      if (getViewportTier() === 'mobile') {
        setMobileSheetModule(id);
        setMobileSheetOpen(true);
        return;
      }
      setDrawerModule(null);
      setDrawerLocked(false);
      if (collapsedRef.current) setCollapsed(false);
      updateLayout((cur) => ensureModuleOpen(cur, id));
      scrollModuleIntoView(id);
    };
    window.addEventListener('ogs:panel-focus-module', focusModule);
    return () => {
      window.removeEventListener('ogs:panel-focus-module', focusModule);
    };
  }, [setCollapsed, updateLayout, scrollModuleIntoView]);

  useEffect(() => {
    const open = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (isPanelModuleId(detail)) {
        if (getViewportTier() === 'mobile') {
          setMobileSheetModule(detail);
          setMobileSheetOpen(true);
          return;
        }
        setDrawerModule(null);
        setDrawerLocked(false);
        if (collapsedRef.current) setCollapsed(false);
        updateLayout((cur) => ensureModuleOpen(cur, detail));
        scrollModuleIntoView(detail);
      }
    };
    window.addEventListener('ogs:designer-panel', open);
    return () => window.removeEventListener('ogs:designer-panel', open);
  }, [setCollapsed, updateLayout, scrollModuleIntoView]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('ogs:mobile-sheet-state', { detail: mobileSheetOpen }));
  }, [mobileSheetOpen]);

  useEffect(() => {
    const toggle = () => setMobileSheetOpen((v) => !v);
    window.addEventListener('ogs:mobile-panels-toggle', toggle);
    return () => window.removeEventListener('ogs:mobile-panels-toggle', toggle);
  }, []);

  useEffect(() => {
    const toggleNPanel = () => {
      if (getViewportTier() === 'mobile') return;
      const rightInset = collapsedRef.current ? 56 : (panelRef.current?.offsetWidth || 280);
      updateLayout((cur) => toggleFloatingTransform(cur, { w: window.innerWidth, h: window.innerHeight }, rightInset));
    };
    window.addEventListener('ogs:designer-toggle-n-panel', toggleNPanel);
    return () => window.removeEventListener('ogs:designer-toggle-n-panel', toggleNPanel);
  }, [updateLayout]);

  // Escape closes temporary collapsed drawer (only if no inner Popover/input already handled it).
  useEffect(() => {
    if (!drawerModule) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) { setDrawerModule(null); setDrawerLocked(false); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerModule]);

  // Clamp floating dialogs on render only so shrinking the window temporarily never overwrites saved coordinates.
  const [vp, setVp] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const onResize = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Keep --layers-w and --layers-peek-w accurate for fitView, bottom dock, and notices.
  useLayoutEffect(() => {
    const root = document.documentElement.style;
    root.setProperty('--layers-w', collapsed ? '0px' : `${width}px`);
    root.setProperty('--layers-peek-w', `${width}px`);
    if (isMobile) root.setProperty('--layers-w', '0px');
    document.documentElement.dataset.panelSide = layout.panelSide;
    window.dispatchEvent(new Event('ogs:designer-layout'));
    return () => {
      root.removeProperty('--layers-w');
      root.removeProperty('--layers-peek-w');
      delete document.documentElement.dataset.panelSide;
    };
  }, [width, collapsed, isMobile, layout.panelSide]);

  const docked = dockedOpenModules(layout);
  const floating = floatingOpenModules(layout);
  const viewport = () => ({ w: window.innerWidth, h: window.innerHeight });

  const restoreLayout = () => {
    setSavedWidth(DEFAULT_W);
    setDraftWidth(null);
    setSavedLayout(DEFAULT_PANEL_LAYOUT);
    window.dispatchEvent(new CustomEvent<PanelLayout>(PANEL_LAYOUT_SYNC_EVENT, { detail: DEFAULT_PANEL_LAYOUT }));
    setDrawerModule(null);
    setCollapsed(false);
  };

  const renderModuleBody = (id: PanelModuleId): ReactNode => {
    switch (id) {
      case 'navigator': return <NavigatorModule doc={doc} />;
      case 'pages': return <PagesModule sessionId={sessionId} doc={doc} />;
      case 'layers': return (
        <LayersModule
          sessionId={sessionId}
          doc={doc}
          onOpenFx={() => {
            if (isMobile) {
              setMobileSheetModule('fx');
              setMobileSheetOpen(true);
            } else if (collapsedRef.current) {
              setDrawerModule('fx');
              setDrawerLocked(true);
            } else {
              updateLayout((cur) => ensureModuleOpen(cur, 'fx'));
              scrollModuleIntoView('fx');
            }
          }}
          onRestoreLayout={restoreLayout}
        />
      );
      case 'frames': return <FramesCard sessionId={sessionId} doc={doc} />;
      case 'adjust': return <AdjustModule sessionId={sessionId} doc={doc} />;
      case 'uploads': return <UploadsModule sessionId={sessionId} doc={doc} />;
      case 'tool': return <ToolModule sessionId={sessionId} doc={doc} selectedCurve={selectedCurve} />;
      case 'color': return <ColorModule doc={doc} />;
      case 'transform': return <TransformModule sessionId={sessionId} doc={doc} />;
      case 'guides': return <GuidesModule sessionId={sessionId} doc={doc} />;
      case 'type': return <TypePanelModule sessionId={sessionId} doc={doc} />;
      case 'ai': return <AiOpsModule sessionId={sessionId} doc={doc} />;
      case 'fx': return <FxModule sessionId={sessionId} doc={doc} />;
      case 'props': {
        const isExpanded = (mod: PanelModuleId) => layout.openModules.includes(mod) && (Boolean(layout.floating[mod]) || (!collapsed && !layout.collapsedModules.includes(mod)));
        return <PropertiesModule sessionId={sessionId} doc={doc} fxOpen={isExpanded('fx')} />;
      }
    }
  };

  const onGripPointerDown = (e: React.PointerEvent, id: PanelModuleId) => {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragCleanupRef.current?.();
    const startX = e.clientX;
    const startY = e.clientY;
    setModuleDrag({ id, startX, startY, active: false, willFloat: false, targetId: null, edge: 'before' });

    const onMove = (ev: PointerEvent) => {
      const moved = Math.hypot(ev.clientX - startX, ev.clientY - startY) > 6;
      if (!moved) return;
      const panelRect = panelRef.current?.getBoundingClientRect();
      const onLeft = layoutRef.current.panelSide === 'left';
      const willFloat = Boolean(panelRect && (onLeft ? ev.clientX > panelRect.right + 44 : ev.clientX < panelRect.left - 44));
      const slot = willFloat ? null : findDockSlot(ev.clientY, id);
      const nextDrag = {
        id,
        startX,
        startY,
        active: true,
        willFloat,
        targetId: slot?.targetId ?? null,
        edge: slot?.edge ?? ('before' as const),
      };
      moduleDragRef.current = nextDrag;
      setModuleDrag(nextDrag);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      dragCleanupRef.current = null;
    };

    const onUp = (ev: PointerEvent) => {
      cleanup();
      const cur = moduleDragRef.current;
      moduleDragRef.current = null;
      setModuleDrag(null);
      if (cur?.active) {
        if (cur.willFloat) {
          if (collapsedRef.current) setDrawerModule(null);
          updateLayout((l) => floatModule(l, id, { x: ev.clientX - 140, y: ev.clientY - 18 }, viewport()));
        } else if (cur.targetId && cur.targetId !== id) {
          updateLayout((l) => reorderDockedModule(l, id, cur.targetId!, cur.edge));
        }
      }
    };

    const onCancel = () => {
      cleanup();
      setModuleDrag(null);
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  const isOverDock = (clientX: number, clientY: number) => {
    if (collapsedRef.current) return false;
    const onLeft = layoutRef.current.panelSide === 'left';
    const r = panelRef.current?.getBoundingClientRect();
    if (!r) return false;
    return (onLeft ? clientX <= r.right + 24 : clientX >= r.left - 24) && clientY >= r.top && clientY <= r.bottom;
  };

  const findDockSlot = (clientY: number, excludeId?: PanelModuleId): { targetId: PanelModuleId; edge: 'before' | 'after' } | null => {
    if (!panelRef.current) return null;
    const otherCards = [...panelRef.current.querySelectorAll<HTMLElement>('.dock-module[data-module]')]
      .filter((card) => card.dataset.module !== excludeId);
    let targetId: PanelModuleId | null = null;
    let edge: 'before' | 'after' = 'before';
    for (const card of otherCards) {
      const mid = card.dataset.module as PanelModuleId;
      const r = card.getBoundingClientRect();
      if (clientY <= r.top + Math.min(r.height / 2, 28)) {
        targetId = mid;
        edge = 'before';
        break;
      }
      targetId = mid;
      edge = 'after';
    }
    return targetId ? { targetId, edge } : null;
  };

  const floatingDialogs = floating.map((id) => {
    const rect = clampFloatingRect(layout.floating[id]!, vp.w, vp.h);
    return (
      <FloatingModuleDialog
        key={id}
        id={id}
        rect={rect}
        onFocus={() => updateLayout((cur) => bringFloatingToFront(cur, id))}
        onCommitRect={(patch) => updateLayout((cur) => updateFloatingRect(cur, id, patch, viewport()))}
        onDock={(dropY) => {
          const slot = dropY != null ? findDockSlot(dropY, id) : null;
          setFloatDropSlot(null);
          updateLayout((cur) => {
            const dockedLayout = dockModule(cur, id);
            return slot ? reorderDockedModule(dockedLayout, id, slot.targetId, slot.edge) : dockedLayout;
          });
          setCollapsed(false);
        }}
        onClose={() => updateLayout((cur) => toggleModule(cur, id, viewport()))}
        onDockZoneHover={(over, dropY) => {
          setDockDropHighlight(over);
          setFloatDropSlot(over && dropY != null ? findDockSlot(dropY, id) : null);
        }}
        isOverDock={isOverDock}
      >
        {renderModuleBody(id)}
      </FloatingModuleDialog>
    );
  });

  const sharedRailProps = {
    layout,
    collapsed,
    pendingPaintLayer,
    onReorderRail: (id: PanelModuleId, targetId: PanelModuleId, edge: 'before' | 'after') =>
      updateLayout((cur) => reorderRailModule(cur, id, targetId, edge)),
    onToggleEnabledModule: (id: PanelModuleId) => updateLayout((cur) => toggleEnabledModule(cur, id)),
    onTogglePanelSide: () => updateLayout(togglePanelSide),
    onToggleRailSide: () => updateLayout(toggleRailSide),
    onToggleHoverPeek: () => updateLayout(toggleHoverPeek),
    onToggleFlushDock: () => updateLayout(toggleFlushDock),
    onDockAll: () => updateLayout(dockAllModules),
    onRestoreLayout: restoreLayout,
  };

  // Single unified rail when collapsed: hover previews without mutating openModules; click pins/stacks the module in the dock.
  const collapsedRail = collapsed && (
    <PanelRail
      {...sharedRailProps}
      standalone
      dockTarget={dockDropHighlight}
      drawerModule={drawerModule}
      onHoverModule={(id) => {
        const isSavedFloat = Boolean(layoutRef.current.floating[id] || (!layoutRef.current.openModules.includes(id) && layoutRef.current.lastFloating?.[id]));
        if (isSavedFloat || drawerLocked) return;
        clearHoverTimer();
        setDrawerModule(id);
      }}
      onLeaveRail={() => {
        if (!drawerLocked) scheduleHoverClose();
      }}
      onToggleModule={(id) => {
        clearHoverTimer();
        // If this module is floating OR was closed while floating, toggle it right in its saved floating spot (never yank it back to the dock).
        const isSavedFloat = Boolean(layoutRef.current.floating[id] || (!layoutRef.current.openModules.includes(id) && layoutRef.current.lastFloating?.[id]));
        if (isSavedFloat) {
          updateLayout((cur) => toggleModule(cur, id, viewport()));
          return;
        }
        setDrawerModule(null);
        setDrawerLocked(false);
        updateLayout((cur) => ensureModuleOpen(cur, id));
        setCollapsed(false);
        scrollModuleIntoView(id);
      }}
      onToggleCollapse={() => {
        clearHoverTimer();
        const fallback = drawerModule ?? (dockedOpenModules(layoutRef.current).length === 0 ? 'layers' : null);
        if (fallback) {
          updateLayout((cur) => ensureModuleOpen(cur, fallback));
          setDrawerModule(null);
          setDrawerLocked(false);
        }
        setCollapsed(false);
      }}
    />
  );

  if (isMobile) {
    return (
      <MobileBottomSheet
        renderModule={renderModuleBody}
        open={mobileSheetOpen}
        onOpenChange={setMobileSheetOpen}
        detent={mobileSheetDetent}
        onDetentChange={setMobileSheetDetent}
        activeModule={mobileSheetModule}
        onActiveModuleChange={setMobileSheetModule}
      />
    );
  }

  const isPeekDrawer = collapsed && drawerModule != null;
  if (collapsed && !isPeekDrawer) return <>{collapsedRail}{floatingDialogs}</>;

  const visibleModules = isPeekDrawer ? [drawerModule] : docked;

  return (
    <>
      {collapsedRail}
      <aside
        ref={panelRef}
        className={`layers-panel modular-panel panel-side-${layout.panelSide} rail-${layout.railSide}${layout.flushDock ? ' is-flush' : ''}${isPeekDrawer ? ' is-peek' : ''}${dockDropHighlight ? ' is-dock-target' : ''}${moduleDrag?.willFloat ? ' is-undocking' : ''}`}
        aria-label="Layers"
        onMouseEnter={isPeekDrawer && !drawerLocked ? clearHoverTimer : undefined}
        onMouseLeave={isPeekDrawer && !drawerLocked ? scheduleHoverClose : undefined}
      >
        <div
          className="layers-resize"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize layers panel"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); resize.current = { x: e.clientX, w: width }; }}
          onPointerMove={(e) => {
            const r = resize.current;
            if (!r) return;
            const delta = layout.panelSide === 'left' ? e.clientX - r.x : r.x - e.clientX;
            const next = Math.round(Math.min(MAX_W, Math.max(MIN_W, r.w + delta)));
            draftWidthRef.current = next;
            setDraftWidth(next);
          }}
          onPointerUp={() => {
            if (!resize.current) return;
            resize.current = null;
            const committed = draftWidthRef.current;
            draftWidthRef.current = null;
            setDraftWidth(null);
            if (committed != null) setSavedWidth(committed);
          }}
          onPointerCancel={() => { resize.current = null; draftWidthRef.current = null; setDraftWidth(null); }}
          onDoubleClick={() => { draftWidthRef.current = null; setDraftWidth(null); setSavedWidth(DEFAULT_W); }}
        />

        {!collapsed && (
          <PanelRail
            {...sharedRailProps}
            onToggleModule={(id) => {
              const wasOpen = layoutRef.current.openModules.includes(id);
              const wasFolded = layoutRef.current.collapsedModules.includes(id);
              let emptyDocked = false;
              updateLayout((cur) => {
                const next = toggleModule(cur, id, viewport());
                emptyDocked = dockedOpenModules(next).length === 0;
                return next;
              });
              if (emptyDocked) setCollapsed(true);
              else if (!wasOpen || wasFolded) scrollModuleIntoView(id);
            }}
            onToggleCollapse={() => setCollapsed(true)}
          />
        )}

        <div className="modular-stack">
          {visibleModules.length === 0 ? (
            <div className="modular-stack-empty">
              <p className="muted">Pick a module from the vertical rail, or dock a floating panel here.</p>
            </div>
          ) : (
            visibleModules.map((id) => (
              <DockedModuleCard
                key={id}
                id={id}
                collapsed={!isPeekDrawer && layout.collapsedModules.includes(id)}
                height={isPeekDrawer ? undefined : layout.heights[id]}
                isDragging={Boolean(moduleDrag?.active && moduleDrag.id === id)}
                dropEdge={
                  moduleDrag?.active && !moduleDrag.willFloat && moduleDrag.targetId === id && moduleDrag.id !== id
                    ? moduleDrag.edge
                    : floatDropSlot?.targetId === id
                      ? floatDropSlot.edge
                      : null
                }
                onToggleCollapse={() => {
                  if (isPeekDrawer) setDrawerModule(null);
                  else updateLayout((cur) => toggleModuleCollapse(cur, id));
                }}
                onFloat={(at) => {
                  if (isPeekDrawer) setDrawerModule(null);
                  updateLayout((cur) => floatModule(cur, id, at, viewport()));
                }}
                onClose={() => {
                  if (isPeekDrawer) setDrawerModule(null);
                  else {
                    let emptyDocked = false;
                    updateLayout((cur) => {
                      const next = toggleModule(cur, id, viewport());
                      emptyDocked = dockedOpenModules(next).length === 0;
                      return next;
                    });
                    if (emptyDocked) setCollapsed(true);
                  }
                }}
                onResizeHeight={(h) => updateLayout((cur) => setModuleHeight(cur, id, h))}
                onGripPointerDown={onGripPointerDown}
              >
                {renderModuleBody(id)}
              </DockedModuleCard>
            ))
          )}
        </div>
      </aside>
      {floatingDialogs}
    </>
  );
}
