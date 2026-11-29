import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { usePanelPeek } from './LayersPeek';
import type { DesignDoc, Layer } from '../../engine/types';
import { usePref } from '../ui/hooks';
import { pendingRasterPaintLayer, subscribeRasterPaintGate } from '../../engine/design/rasterLimit';
import {
  DEFAULT_PANEL_LAYOUT,
  bringFloatingToFront,
  dockAllModules,
  dockModule,
  dockedOpenModules,
  ensureModuleOpen,
  floatModule,
  floatingOpenModules,
  isPanelModuleId,
  normalizePanelLayout,
  reorderDockedModule,
  setModuleHeight,
  toggleModule,
  toggleModuleCollapse,
  toggleRailSide,
  updateFloatingRect,
  type PanelLayout,
  type PanelModuleId,
} from './panelModules';
import { PanelRail } from './PanelRail';
import { DockedModuleCard, FloatingModuleDialog } from './PanelModuleCard';
import { NavigatorModule } from './NavigatorModule';
import { LayersModule } from './LayersModule';
import { PropertiesModule } from './PropertiesModule';
import { ColorModule } from './ColorModule';
import { AiOpsModule, FxModule, ToolModule, TransformModule } from './PanelExtraModules';

const MIN_W = 260;
const MAX_W = 540;
const DEFAULT_W = 320;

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

  const [width, setWidth] = usePref('ogs:layers-width', DEFAULT_W);
  const [collapsed, setCollapsed] = usePref('ogs:layers-collapsed', false);
  const [savedLayout, setSavedLayout] = usePref<PanelLayout>('ogs:panel-layout-v2', DEFAULT_PANEL_LAYOUT);
  const layout = useMemo(() => normalizePanelLayout(savedLayout), [savedLayout]);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const updateLayout = useCallback((fn: (cur: PanelLayout) => PanelLayout) => {
    const next = fn(layoutRef.current);
    layoutRef.current = next;
    setSavedLayout(next);
  }, [setSavedLayout]);

  const peek = usePanelPeek(collapsed);
  const collapsedRef = useRef(collapsed);
  collapsedRef.current = collapsed;

  const panelRef = useRef<HTMLElement>(null);
  const resize = useRef<{ x: number; w: number } | null>(null);
  const [dockDropHighlight, setDockDropHighlight] = useState(false);

  // Dragging a docked module's 6-dot grip: reorder in stack OR drag left to float!
  const [moduleDrag, setModuleDrag] = useState<{
    id: PanelModuleId;
    startX: number;
    startY: number;
    active: boolean;
    willFloat: boolean;
    targetId: PanelModuleId | null;
    edge: 'before' | 'after';
  } | null>(null);

  useEffect(() => {
    const toggle = () => setCollapsed(!collapsedRef.current);
    window.addEventListener('ogs:layers-toggle', toggle);
    return () => window.removeEventListener('ogs:layers-toggle', toggle);
  }, [setCollapsed]);

  useEffect(() => {
    const open = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (isPanelModuleId(detail)) {
        updateLayout((cur) => ensureModuleOpen(cur, detail));
        setCollapsed(false);
      }
    };
    window.addEventListener('ogs:designer-panel', open);
    return () => window.removeEventListener('ogs:designer-panel', open);
  }, [updateLayout, setCollapsed]);

  // Keep --layers-w and --layers-peek-w accurate for fitView, bottom dock, and notices.
  useEffect(() => {
    const root = document.documentElement.style;
    root.setProperty('--layers-w', collapsed ? '0px' : `${width}px`);
    root.setProperty('--layers-peek-w', `${width}px`);
    return () => {
      root.removeProperty('--layers-w');
      root.removeProperty('--layers-peek-w');
    };
  }, [width, collapsed]);

  const docked = dockedOpenModules(layout);
  const floating = floatingOpenModules(layout);
  const viewport = () => ({ w: window.innerWidth, h: window.innerHeight });

  const restoreLayout = () => {
    setWidth(DEFAULT_W);
    setSavedLayout(DEFAULT_PANEL_LAYOUT);
    setCollapsed(false);
  };

  const renderModuleBody = (id: PanelModuleId) => {
    switch (id) {
      case 'navigator': return <NavigatorModule doc={doc} />;
      case 'layers': return (
        <LayersModule
          sessionId={sessionId}
          doc={doc}
          onOpenFx={() => updateLayout((cur) => ensureModuleOpen(cur, 'fx'))}
          onRestoreLayout={restoreLayout}
        />
      );
      case 'tool': return <ToolModule sessionId={sessionId} doc={doc} selectedCurve={selectedCurve} />;
      case 'color': return <ColorModule doc={doc} />;
      case 'transform': return <TransformModule sessionId={sessionId} doc={doc} />;
      case 'ai': return <AiOpsModule sessionId={sessionId} doc={doc} />;
      case 'fx': return <FxModule sessionId={sessionId} doc={doc} />;
      case 'props': return <PropertiesModule sessionId={sessionId} doc={doc} />;
    }
  };

  const onGripPointerDown = (e: React.PointerEvent, id: PanelModuleId) => {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startY = e.clientY;
    setModuleDrag({ id, startX, startY, active: false, willFloat: false, targetId: null, edge: 'before' });

    const onMove = (ev: PointerEvent) => {
      const moved = Math.hypot(ev.clientX - startX, ev.clientY - startY) > 6;
      if (!moved) return;
      const panelRect = panelRef.current?.getBoundingClientRect();
      const willFloat = Boolean(panelRect && ev.clientX < panelRect.left - 44);
      let targetId: PanelModuleId | null = null;
      let edge: 'before' | 'after' = 'before';
      if (!willFloat && panelRef.current) {
        const cards = [...panelRef.current.querySelectorAll<HTMLElement>('.dock-module[data-module]')];
        for (const card of cards) {
          const mid = card.dataset.module as PanelModuleId;
          const r = card.getBoundingClientRect();
          if (ev.clientY <= r.top + r.height / 2) {
            targetId = mid;
            edge = 'before';
            break;
          }
          targetId = mid;
          edge = 'after';
        }
      }
      setModuleDrag({ id, startX, startY, active: true, willFloat, targetId, edge });
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      setModuleDrag((cur) => {
        if (cur?.active) {
          if (cur.willFloat) {
            updateLayout((l) => floatModule(l, id, { x: ev.clientX - 140, y: ev.clientY - 18 }, viewport()));
          } else if (cur.targetId && cur.targetId !== id) {
            updateLayout((l) => reorderDockedModule(l, id, cur.targetId!, cur.edge));
          }
        }
        return null;
      });
    };

    const onCancel = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      setModuleDrag(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  const isOverDock = (clientX: number, clientY: number) => {
    const r = panelRef.current?.getBoundingClientRect();
    if (r) return clientX >= r.left - 24 && clientY >= r.top && clientY <= r.bottom;
    return clientX >= window.innerWidth - 72;
  };

  const floatingDialogs = floating.map((id) => {
    const rect = layout.floating[id]!;
    return (
      <FloatingModuleDialog
        key={id}
        id={id}
        rect={rect}
        onFocus={() => updateLayout((cur) => bringFloatingToFront(cur, id))}
        onMove={(x, y) => updateLayout((cur) => updateFloatingRect(cur, id, { x, y }, viewport()))}
        onResize={(w, h) => updateLayout((cur) => updateFloatingRect(cur, id, { w, h }, viewport()))}
        onDock={() => { updateLayout((cur) => dockModule(cur, id)); setCollapsed(false); }}
        onClose={() => updateLayout((cur) => toggleModule(cur, id))}
        onDockZoneHover={setDockDropHighlight}
        isOverDock={isOverDock}
      >
        {renderModuleBody(id)}
      </FloatingModuleDialog>
    );
  });

  // Single unified rail: when unpinned/collapsed it stands alone at the right edge; peeking opens only the stack beside it (never two rails).
  const collapsedRail = collapsed && (
    <>
      <div className="layers-peek-edge" aria-hidden onMouseEnter={peek.show} onMouseLeave={peek.hide} />
      <PanelRail
        layout={layout}
        collapsed={collapsed}
        standalone
        pendingPaintLayer={pendingPaintLayer}
        onHoverModule={(id) => {
          updateLayout((cur) => ensureModuleOpen(cur, id));
          peek.show();
        }}
        onLeaveRail={peek.hide}
        onToggleModule={(id) => {
          updateLayout((cur) => ensureModuleOpen(cur, id));
          setCollapsed(false);
        }}
        onToggleCollapse={() => setCollapsed(false)}
        onToggleRailSide={() => updateLayout(toggleRailSide)}
        onDockAll={() => updateLayout(dockAllModules)}
        onRestoreLayout={restoreLayout}
      />
    </>
  );

  if (collapsed && !peek.on) return <>{collapsedRail}{floatingDialogs}</>;

  return (
    <>
      {collapsedRail}
      <aside
        ref={panelRef}
        className={`layers-panel modular-panel rail-${layout.railSide}${peek.on ? ' is-peek' : ''}${dockDropHighlight ? ' is-dock-target' : ''}${moduleDrag?.willFloat ? ' is-undocking' : ''}`}
        aria-label="Layers"
        {...peek.panelProps}
      >
        <div
          className="layers-resize"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize layers panel"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); resize.current = { x: e.clientX, w: width }; }}
          onPointerMove={(e) => { const r = resize.current; if (r) setWidth(Math.round(Math.min(MAX_W, Math.max(MIN_W, r.w + r.x - e.clientX)))); }}
          onPointerUp={() => { resize.current = null; }}
          onPointerCancel={() => { resize.current = null; }}
          onDoubleClick={() => setWidth(DEFAULT_W)}
        />

        {!collapsed && (
          <PanelRail
            layout={layout}
            collapsed={collapsed}
            pendingPaintLayer={pendingPaintLayer}
            onToggleModule={(id) => {
              updateLayout((cur) => toggleModule(cur, id));
            }}
            onToggleCollapse={() => setCollapsed(true)}
            onToggleRailSide={() => updateLayout(toggleRailSide)}
            onDockAll={() => updateLayout(dockAllModules)}
            onRestoreLayout={restoreLayout}
          />
        )}

        <div className="modular-stack">
          {docked.length === 0 ? (
            <div className="modular-stack-empty">
              <p className="muted">Pick a module from the vertical rail, or dock a floating panel here.</p>
            </div>
          ) : (
            docked.map((id) => (
              <DockedModuleCard
                key={id}
                id={id}
                collapsed={layout.collapsedModules.includes(id)}
                height={layout.heights[id]}
                isDragging={Boolean(moduleDrag?.active && moduleDrag.id === id)}
                dropEdge={moduleDrag?.active && !moduleDrag.willFloat && moduleDrag.targetId === id && moduleDrag.id !== id ? moduleDrag.edge : null}
                onToggleCollapse={() => updateLayout((cur) => toggleModuleCollapse(cur, id))}
                onFloat={(at) => updateLayout((cur) => floatModule(cur, id, at, viewport()))}
                onClose={() => updateLayout((cur) => toggleModule(cur, id))}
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
