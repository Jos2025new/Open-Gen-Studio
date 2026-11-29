import { Fragment } from 'react';
import {
  ArrowLeftRight,
  Crop,
  DraftingCompass,
  Layers as LayersIcon,
  MoreHorizontal,
  Palette,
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
  pendingPaintLayer,
  onToggleModule,
  onHoverModule,
  onLeaveRail,
  onToggleCollapse,
  onToggleRailSide,
  onDockAll,
  onRestoreLayout,
}: {
  layout: PanelLayout;
  collapsed: boolean;
  standalone?: boolean;
  pendingPaintLayer: Extract<Layer, { type: 'raster' }> | undefined;
  onToggleModule: (id: PanelModuleId) => void;
  onHoverModule?: (id: PanelModuleId) => void;
  onLeaveRail?: () => void;
  onToggleCollapse: () => void;
  onToggleRailSide: () => void;
  onDockAll: () => void;
  onRestoreLayout: () => void;
}) {
  const morePop = usePopover();
  const floatingCount = Object.keys(layout.floating).length;

  return (
    <nav
      className={`panel-rail${standalone ? ' is-standalone' : ''}`}
      aria-label="Inspector modules"
      onMouseLeave={onLeaveRail}
    >
      <div className="panel-rail-group">
        {PANEL_MODULES.map((m, idx) => {
          const prevGroup = idx > 0 ? PANEL_MODULES[idx - 1].group : m.group;
          const isOpen = layout.openModules.includes(m.id);
          const isFloating = Boolean(layout.floating[m.id]);
          return (
            <Fragment key={m.id}>
              {idx > 0 && prevGroup !== m.group && <span className="panel-rail-sep" aria-hidden="true" />}
              <button
                type="button"
                className={`panel-rail-btn${isOpen ? ' is-open' : ''}${isFloating ? ' is-floating' : ''}`}
                aria-label={m.label}
                aria-pressed={isOpen}
                data-tip={isFloating ? `${m.label} (floating) · click to close` : standalone ? `${m.label} · click to pin` : m.tip}
                data-tip-side="left"
                onMouseEnter={onHoverModule ? () => onHoverModule(m.id) : undefined}
                onFocus={onHoverModule ? () => onHoverModule(m.id) : undefined}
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
          label="Panel layout options"
          size="sm"
          aria-haspopup="menu"
          aria-expanded={morePop.open}
          data-tip="Rail side, floating panels & layout"
          onClick={morePop.toggle}
        />
        <Popover open={morePop.open} anchor={morePop.ref} onClose={morePop.close} placement="top-start" width={230} label="Panel layout options">
          <div className="menu" role="menu">
            <MenuItem
              icon={ArrowLeftRight}
              label={layout.railSide === 'inner' ? 'Move rail to outer edge' : 'Move rail to inner edge'}
              detail={layout.railSide === 'inner' ? 'Currently Blender-style (next to canvas)' : 'Currently on outer right edge'}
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
        <IconButton
          icon={collapsed ? PanelRightOpen : PanelRightClose}
          label={collapsed ? 'Pin layers panel' : 'Collapse layers panel'}
          size="sm"
          onClick={onToggleCollapse}
        />
      </div>
    </nav>
  );
}
