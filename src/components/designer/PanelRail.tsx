import { Fragment, useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Check,
  Crop,
  Eye,
  Layers as LayersIcon,
  LayoutPanelTop,
  Maximize,
  MoreHorizontal,
  Palette,
  PanelRight,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  Plus,
  RotateCcw,
  Ruler,
  Settings2,
  SlidersHorizontal,
  Type,
  Upload,
  Wrench,
  type LucideIcon,
} from '../ui/icons';
import type { Layer } from '../../engine/types';
import { IconButton, MenuItem } from '../ui/primitives';
import { MenuConfirm } from '../ui/PanelControls';
import { Popover, usePopover } from '../ui/Popover';
import { ViewToggles } from './ToolHelp';
import { RasterLimitApproval } from './RasterLimitControls';
import { MODULE_BY_ID, OPTIONAL_MODULE_IDS, type PanelLayout, type PanelModuleId } from './panelModules';
import { cycleDesignerToolbarPlace, toolbarPlaceLabel, useDesignerToolbarPlace } from './ToolPalette';
import { cycleZoomControlPlace, useZoomControlPlace, zoomPlaceLabel } from './ZoomPill';

/** Standard navigation compass (brújula) matching Lucide's 24×24 stroke aesthetic. */
function CompassIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
    </svg>
  );
}

const MODULE_ICONS: Record<Exclude<PanelModuleId, 'fx' | 'navigator'>, LucideIcon> = {
  pages: BookOpen,
  layers: LayersIcon,
  frames: LayoutPanelTop,
  adjust: SlidersHorizontal,
  uploads: Upload,
  props: Settings2,
  tool: Wrench,
  color: Palette,
  transform: Crop,
  guides: Ruler,
  ai: Wrench,
  type: Type,
};

export function ModuleIcon({ id, size = 15 }: { id: PanelModuleId; size?: number }) {
  if (id === 'fx') return <span className="panel-fx-glyph" aria-hidden="true">fx</span>;
  if (id === 'navigator') return <CompassIcon size={size} />;
  const Icon = MODULE_ICONS[id];
  return <Icon size={size} />;
}

export function PanelRail({
  layout,
  collapsed,
  standalone = false,
  dockTarget = false,
  drawerModule = null,
  pendingPaintLayer,
  onToggleModule,
  onToggleEnabledModule,
  onHoverModule,
  onLeaveRail,
  onReorderRail,
  onToggleCollapse,
  onTogglePanelSide,
  onToggleRailSide,
  onToggleHoverPeek,
  onToggleFlushDock,
  onDockAll,
  onRestoreLayout,
}: {
  layout: PanelLayout;
  collapsed: boolean;
  standalone?: boolean;
  dockTarget?: boolean;
  drawerModule?: PanelModuleId | null;
  pendingPaintLayer: Extract<Layer, { type: 'raster' }> | undefined;
  onToggleModule: (id: PanelModuleId) => void;
  onToggleEnabledModule?: (id: PanelModuleId) => void;
  onHoverModule?: (id: PanelModuleId) => void;
  onLeaveRail?: () => void;
  onReorderRail?: (id: PanelModuleId, targetId: PanelModuleId, edge: 'before' | 'after') => void;
  onToggleCollapse: () => void;
  onTogglePanelSide?: () => void;
  onToggleRailSide: () => void;
  onToggleHoverPeek?: () => void;
  onToggleFlushDock?: () => void;
  onDockAll: () => void;
  onRestoreLayout: () => void;
}) {
  const morePop = usePopover();
  const addPop = usePopover();
  const [confirmRestore, setConfirmRestore] = useState(false);
  const toolbarPlace = useDesignerToolbarPlace();
  const zoomPlace = useZoomControlPlace();
  const groupRef = useRef<HTMLDivElement>(null);
  const suppressClick = useRef(false);
  const dragCleanup = useRef<(() => void) | null>(null);
  const [railDrag, setRailDrag] = useState<{ id: PanelModuleId; targetId: PanelModuleId | null; edge: 'before' | 'after' } | null>(null);
  const railDragRef = useRef(railDrag);
  railDragRef.current = railDrag;

  useEffect(() => () => { dragCleanup.current?.(); }, []);

  const floatingCount = Object.keys(layout.floating).length;
  const tipSide = layout.panelSide === 'left' ? 'right' : 'left';
  const enabledSet = new Set(layout.enabledModules);
  const orderedModules = layout.railOrder.filter((id) => enabledSet.has(id)).map((id) => MODULE_BY_ID[id]);

  const startRailDrag = (e: React.PointerEvent, id: PanelModuleId) => {
    if (e.button !== 0 || !onReorderRail) return;
    const startY = e.clientY;
    let moved = false;
    dragCleanup.current?.();

    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientY - startY) < 6) return;
      moved = true;
      suppressClick.current = true;
      const btns = [...(groupRef.current?.querySelectorAll<HTMLElement>('.panel-rail-btn[data-rail-id]') ?? [])]
        .filter((el) => el.dataset.railId !== id);
      let targetId: PanelModuleId | null = null;
      let edge: 'before' | 'after' = 'before';
      for (const btn of btns) {
        const mid = btn.dataset.railId as PanelModuleId;
        const r = btn.getBoundingClientRect();
        if (ev.clientY <= r.top + r.height / 2) {
          targetId = mid;
          edge = 'before';
          break;
        }
        targetId = mid;
        edge = 'after';
      }
      const next = { id, targetId, edge };
      railDragRef.current = next;
      setRailDrag(next);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      dragCleanup.current = null;
    };

    const onUp = () => {
      cleanup();
      const cur = railDragRef.current;
      railDragRef.current = null;
      setRailDrag(null);
      if (moved && cur?.targetId && cur.targetId !== id) {
        onReorderRail(id, cur.targetId, cur.edge);
      }
      if (moved) {
        window.setTimeout(() => { suppressClick.current = false; }, 0);
      }
    };

    const onCancel = () => {
      cleanup();
      railDragRef.current = null;
      setRailDrag(null);
      suppressClick.current = false;
    };

    dragCleanup.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  return (
    <nav
      className={`panel-rail panel-side-${layout.panelSide}${standalone ? ' is-standalone' : ''}${layout.flushDock ? ' is-flush' : ''}${dockTarget ? ' is-dock-target' : ''}`}
      aria-label="Inspector modules"
      onMouseLeave={onLeaveRail}
    >
      <div ref={groupRef} className="panel-rail-group">
        <IconButton
          icon={collapsed ? PanelRightOpen : PanelRightClose}
          label={collapsed ? 'Pin layers panel' : 'Collapse layers panel'}
          size="sm"
          onClick={onToggleCollapse}
        />
        <span className="panel-rail-sep" aria-hidden="true" />
        {orderedModules.map((m) => {
          const isFloating = Boolean(layout.floating[m.id]);
          const isOpen = standalone
            ? drawerModule === m.id || isFloating
            : layout.openModules.includes(m.id);
          const isDragging = railDrag?.id === m.id;
          const dropEdge = railDrag && railDrag.targetId === m.id && railDrag.id !== m.id ? railDrag.edge : null;
          return (
            <Fragment key={m.id}>
              <button
                type="button"
                data-rail-id={m.id}
                className={`panel-rail-btn${isOpen ? ' is-open' : ''}${isFloating ? ' is-floating' : ''}${isDragging ? ' is-dragging' : ''}${dropEdge === 'before' ? ' drop-before' : ''}${dropEdge === 'after' ? ' drop-after' : ''}`}
                aria-label={m.label}
                aria-pressed={isOpen}
                data-tip={isFloating ? `${m.label} (floating) · click to close` : standalone ? `${m.label} · click to toggle drawer · drag to reorder` : `${m.tip} · drag to reorder`}
                data-tip-side={tipSide}
                onPointerDown={(e) => startRailDrag(e, m.id)}
                onMouseEnter={standalone && layout.hoverPeek && onHoverModule && !railDrag ? () => onHoverModule(m.id) : undefined}
                onClick={() => {
                  if (suppressClick.current) return;
                  onToggleModule(m.id);
                }}
              >
                <ModuleIcon id={m.id} size={17} />
                <span className="panel-rail-label">{m.shortLabel}</span>
                {isFloating && <span className="panel-rail-float-dot" aria-hidden="true" />}
              </button>
            </Fragment>
          );
        })}
        {onToggleEnabledModule && (
          <>
            <button
              ref={addPop.ref}
              type="button"
              className={`panel-rail-btn panel-rail-add${addPop.open ? ' is-open' : ''}`}
              aria-label="Add or remove panels"
              aria-haspopup="menu"
              aria-expanded={addPop.open}
              data-tip="More panels"
              data-tip-side={tipSide}
              onClick={addPop.toggle}
            >
              <Plus size={14} strokeWidth={1.7} />
            </button>
            <Popover
              open={addPop.open}
              anchor={addPop.ref}
              onClose={addPop.close}
              placement={layout.panelSide === 'left' ? 'right-start' : 'left-start'}
              width={220}
              label="More panels"
            >
              <div className="menu" role="menu">
                <div className="pc-menu-label" role="presentation">Extra panels</div>
                {OPTIONAL_MODULE_IDS.map((id) => {
                  const meta = MODULE_BY_ID[id];
                  const added = enabledSet.has(id);
                  return (
                    <MenuItem
                      key={id}
                      label={meta.label}
                      right={added ? <Check size={13} /> : undefined}
                      onClick={() => { onToggleEnabledModule(id); }}
                    />
                  );
                })}
              </div>
            </Popover>
          </>
        )}
      </div>

      <div className="panel-rail-foot">
        <RasterLimitApproval layer={pendingPaintLayer} />
        <ViewToggles />
        <IconButton
          ref={morePop.ref}
          icon={MoreHorizontal}
          className="panel-rail-more"
          label="Workspace & layout"
          size="sm"
          aria-haspopup="menu"
          aria-expanded={morePop.open}
          data-tip="Canvas controls & panel layout"
          onClick={morePop.toggle}
        />
        <Popover
          open={morePop.open}
          anchor={morePop.ref}
          onClose={() => { setConfirmRestore(false); morePop.close(); }}
          placement="top-start"
          align={layout.panelSide === 'left' ? 'start' : 'end'}
          edge="slide"
          width={268}
          label="Workspace & layout"
        >
          <div className="menu" role="menu">
            {confirmRestore ? (
              <MenuConfirm
                text="Restore default panel layout? Your custom module order, rail order, side, and floating dialogs will be reset."
                action="Restore"
                onCancel={() => setConfirmRestore(false)}
                onConfirm={() => { setConfirmRestore(false); onRestoreLayout(); morePop.close(); }}
              />
            ) : (
              <>
                <div className="pc-menu-label" role="presentation">Canvas</div>
                <MenuItem
                  icon={Wrench}
                  label="Toolbar position"
                  right={<span className="kbd">{toolbarPlaceLabel(toolbarPlace)}</span>}
                  onClick={() => { cycleDesignerToolbarPlace(); }}
                />
                <MenuItem
                  icon={Maximize}
                  label="Zoom control"
                  right={<span className="kbd">{zoomPlaceLabel(zoomPlace)}</span>}
                  onClick={() => { cycleZoomControlPlace(); }}
                />
                <hr className="pc-menu-sep" />
                <div className="pc-menu-label" role="presentation">Panel</div>
                {onToggleHoverPeek && (
                  <MenuItem
                    icon={Eye}
                    label="Peek panels on hover"
                    right={<span className="kbd">{layout.hoverPeek ? 'On' : 'Off'}</span>}
                    detail="Preview a floating panel when hovering rail icons"
                    onClick={() => { onToggleHoverPeek(); }}
                  />
                )}
                {onToggleFlushDock && (
                  <MenuItem
                    icon={PanelRight}
                    label="Panel style"
                    right={<span className="kbd">{layout.flushDock ? 'Flush' : 'Floating'}</span>}
                    detail="Blend side panel into workspace with a single hairline border"
                    onClick={() => { onToggleFlushDock(); }}
                  />
                )}
                {onTogglePanelSide && (
                  <MenuItem
                    icon={PanelRight}
                    label={layout.panelSide === 'right' ? 'Move panel to left side' : 'Move panel to right side'}
                    detail={`Inspector panel is currently on the ${layout.panelSide}`}
                    onClick={() => { onTogglePanelSide(); morePop.close(); }}
                  />
                )}
                <MenuItem
                  icon={ArrowLeftRight}
                  label={layout.railSide === 'inner' ? 'Move rail to outer edge' : 'Move rail to inner edge'}
                  detail={layout.railSide === 'inner' ? 'Currently inner edge (Blender-style)' : 'Currently outer edge'}
                  onClick={() => { onToggleRailSide(); morePop.close(); }}
                />
                <MenuItem
                  icon={Pin}
                  label={floatingCount ? `Dock all floating (${floatingCount})` : 'Dock all floating'}
                  disabled={!floatingCount}
                  onClick={() => { onDockAll(); morePop.close(); }}
                />
                <MenuItem
                  icon={RotateCcw}
                  label="Restore default layout"
                  detail="Navigator, Layers & Adjust stacked"
                  onClick={() => setConfirmRestore(true)}
                />
              </>
            )}
          </div>
        </Popover>
      </div>
    </nav>
  );
}
