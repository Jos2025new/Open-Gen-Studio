import { Fragment } from 'react';
import {
  ArrowLeftRight,
  Crop,
  DraftingCompass,
  Eye,
  Layers as LayersIcon,
  MoreHorizontal,
  Palette,
  PanelRight,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Wrench,
} from '../ui/icons';
import type { Layer } from '../../engine/types';
import { IconButton, MenuItem } from '../ui/primitives';
import { Popover, usePopover } from '../ui/Popover';
import { ViewToggles } from './ToolHelp';
import { RasterLimitApproval } from './RasterLimitControls';
import { PANEL_MODULES, type PanelLayout, type PanelModuleId } from './panelModules';

export function ModuleIcon({ id, size = 15 }: { id: PanelModuleId; size?: number }) {
  if (id === 'fx') return <span className="panel-fx-glyph" aria-hidden="true">fx</span>;
  const Icon =
    id === 'navigator' ? DraftingCompass
    : id === 'layers' ? LayersIcon
    : id === 'tool' ? Wrench
    : id === 'color' ? Palette
    : id === 'transform' ? Crop
    : id === 'ai' ? Sparkles
    : SlidersHorizontal;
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
  onHoverModule,
  onLeaveRail,
  onToggleCollapse,
  onTogglePanelSide,
  onToggleRailSide,
  onToggleHoverPeek,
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
  onHoverModule?: (id: PanelModuleId) => void;
  onLeaveRail?: () => void;
  onToggleCollapse: () => void;
  onTogglePanelSide?: () => void;
  onToggleRailSide: () => void;
  onToggleHoverPeek?: () => void;
  onDockAll: () => void;
  onRestoreLayout: () => void;
}) {
  const morePop = usePopover();
  const floatingCount = Object.keys(layout.floating).length;
  const tipSide = layout.panelSide === 'left' ? 'right' : 'left';

  return (
    <nav
      className={`panel-rail panel-side-${layout.panelSide}${standalone ? ' is-standalone' : ''}${dockTarget ? ' is-dock-target' : ''}`}
      aria-label="Inspector modules"
      onMouseLeave={onLeaveRail}
    >
      <div className="panel-rail-group">
        <IconButton
          icon={collapsed ? PanelRightOpen : PanelRightClose}
          label={collapsed ? 'Pin layers panel' : 'Collapse layers panel'}
          size="sm"
          onClick={onToggleCollapse}
        />
        <span className="panel-rail-sep" aria-hidden="true" />
        {PANEL_MODULES.map((m, idx) => {
          const prevGroup = idx > 0 ? PANEL_MODULES[idx - 1].group : m.group;
          const isFloating = Boolean(layout.floating[m.id]);
          const isOpen = standalone
            ? drawerModule === m.id || isFloating
            : layout.openModules.includes(m.id);
          return (
            <Fragment key={m.id}>
              {idx > 0 && prevGroup !== m.group && <span className="panel-rail-sep" aria-hidden="true" />}
              <button
                type="button"
                className={`panel-rail-btn${isOpen ? ' is-open' : ''}${isFloating ? ' is-floating' : ''}`}
                aria-label={m.label}
                aria-pressed={isOpen}
                data-tip={isFloating ? `${m.label} (floating) · click to close` : standalone ? `${m.label} · click to toggle drawer` : m.tip}
                data-tip-side={tipSide}
                onMouseEnter={standalone && layout.hoverPeek && onHoverModule ? () => onHoverModule(m.id) : undefined}
                onClick={() => onToggleModule(m.id)}
              >
                <ModuleIcon id={m.id} size={18} />
                {isFloating && <span className="panel-rail-float-dot" aria-hidden="true" />}
              </button>
            </Fragment>
          );
        })}
      </div>

      <div className="panel-rail-foot">
        <RasterLimitApproval layer={pendingPaintLayer} />
        <ViewToggles />
        <IconButton
          ref={morePop.ref}
          icon={MoreHorizontal}
          className="panel-rail-more"
          label="Panel settings & layout"
          size="sm"
          aria-haspopup="menu"
          aria-expanded={morePop.open}
          data-tip="Rail settings, hover preview & layout"
          onClick={morePop.toggle}
        />
        <Popover open={morePop.open} anchor={morePop.ref} onClose={morePop.close} placement="top-start" width={250} label="Panel settings & layout">
          <div className="menu" role="menu">
            {onToggleHoverPeek && (
              <MenuItem
                icon={Eye}
                label="Peek panels on hover"
                right={<span className="kbd">{layout.hoverPeek ? 'On' : 'Off'}</span>}
                detail="Preview a floating panel when hovering rail icons"
                onClick={() => { onToggleHoverPeek(); }}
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
              detail="Navigator, Layers & Properties stacked"
              onClick={() => { onRestoreLayout(); morePop.close(); }}
            />
          </div>
        </Popover>
      </div>
    </nav>
  );
}
