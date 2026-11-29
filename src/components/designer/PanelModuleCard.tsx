import { useRef, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, ExternalLink, GripVertical, Pin, X } from '../ui/icons';
import { IconButton } from '../ui/primitives';
import { ModuleIcon } from './PanelRail';
import { MODULE_BY_ID, type FloatingRect, type PanelModuleId } from './panelModules';

export function DockedModuleCard({
  id,
  collapsed,
  height,
  isDragging,
  dropEdge,
  onToggleCollapse,
  onFloat,
  onClose,
  onResizeHeight,
  onGripPointerDown,
  children,
}: {
  id: PanelModuleId;
  collapsed: boolean;
  height?: number;
  isDragging: boolean;
  dropEdge: 'before' | 'after' | null;
  onToggleCollapse: () => void;
  onFloat: (at?: { x: number; y: number }) => void;
  onClose: () => void;
  onResizeHeight: (nextHeight: number | null) => void;
  onGripPointerDown: (e: React.PointerEvent, id: PanelModuleId) => void;
  children: ReactNode;
}) {
  const meta = MODULE_BY_ID[id];
  const cardRef = useRef<HTMLElement>(null);
  const resize = useRef<{ y: number; h: number } | null>(null);

  return (
    <section
      ref={cardRef}
      data-module={id}
      className={`dock-module${collapsed ? ' is-folded' : ''}${isDragging ? ' is-dragging' : ''}${dropEdge === 'before' ? ' drop-before' : ''}${dropEdge === 'after' ? ' drop-after' : ''}`}
      style={!collapsed && height ? { flex: `0 0 ${height}px`, height: `${height}px` } : undefined}
      aria-label={meta.label}
    >
      <header className="dock-module-head">
        <button
          type="button"
          className="dock-module-toggle"
          aria-expanded={!collapsed}
          onClick={onToggleCollapse}
        >
          {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
          <ModuleIcon id={id} size={13} />
          <span className="dock-module-title">{meta.label}</span>
        </button>
        <div className="dock-module-actions">
          <IconButton
            icon={ExternalLink}
            label={`Float ${meta.label} as dialog`}
            size="sm"
            onClick={() => onFloat()}
          />
          <IconButton
            icon={X}
            label={`Hide ${meta.label}`}
            size="sm"
            onClick={onClose}
          />
          <button
            type="button"
            className="dock-module-grip"
            aria-label={`Drag ${meta.label} to reorder or undock`}
            title="Drag up/down to reorder · drag left onto canvas to float"
            onPointerDown={(e) => onGripPointerDown(e, id)}
          >
            <GripVertical size={14} />
          </button>
        </div>
      </header>
      {!collapsed && <div className="dock-module-body">{children}</div>}
      {!collapsed && (
        <div
          className="dock-module-resizer"
          role="separator"
          aria-orientation="horizontal"
          aria-label={`Resize ${meta.label}`}
          title="Drag to resize · double-click to reset"
          onPointerDown={(e) => {
            if (e.button !== 0 || !cardRef.current) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            resize.current = { y: e.clientY, h: cardRef.current.getBoundingClientRect().height };
          }}
          onPointerMove={(e) => {
            const r = resize.current;
            if (!r) return;
            onResizeHeight(Math.round(Math.min(640, Math.max(100, r.h + (e.clientY - r.y)))));
          }}
          onPointerUp={() => { resize.current = null; }}
          onPointerCancel={() => { resize.current = null; }}
          onDoubleClick={() => onResizeHeight(null)}
        />
      )}
    </section>
  );
}

export function FloatingModuleDialog({
  id,
  rect,
  onFocus,
  onMove,
  onResize,
  onDock,
  onClose,
  onDockZoneHover,
  isOverDock,
  children,
}: {
  id: PanelModuleId;
  rect: FloatingRect;
  onFocus: () => void;
  onMove: (x: number, y: number) => void;
  onResize: (w: number, h: number) => void;
  onDock: () => void;
  onClose: () => void;
  onDockZoneHover: (over: boolean) => void;
  isOverDock: (clientX: number, clientY: number) => boolean;
  children: ReactNode;
}) {
  const meta = MODULE_BY_ID[id];
  const moveDrag = useRef<{ sx: number; sy: number; x: number; y: number } | null>(null);
  const sizeDrag = useRef<{ sx: number; sy: number; w: number; h: number } | null>(null);

  return (
    <section
      className="floating-module"
      data-floating-module={id}
      role="dialog"
      aria-label={`${meta.label} floating panel`}
      style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h, zIndex: 40 + rect.z }}
      onPointerDown={onFocus}
    >
      <header
        className="floating-module-head"
        onPointerDown={(e) => {
          if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          moveDrag.current = { sx: e.clientX, sy: e.clientY, x: rect.x, y: rect.y };
        }}
        onPointerMove={(e) => {
          const d = moveDrag.current;
          if (!d) return;
          onMove(d.x + (e.clientX - d.sx), d.y + (e.clientY - d.sy));
          onDockZoneHover(isOverDock(e.clientX, e.clientY));
        }}
        onPointerUp={(e) => {
          if (!moveDrag.current) return;
          moveDrag.current = null;
          onDockZoneHover(false);
          if (isOverDock(e.clientX, e.clientY)) onDock();
        }}
        onPointerCancel={() => { moveDrag.current = null; onDockZoneHover(false); }}
      >
        <span className="floating-module-title">
          <GripVertical size={13} className="faint" />
          <ModuleIcon id={id} size={13} />
          <span>{meta.label}</span>
        </span>
        <div className="dock-module-actions">
          <IconButton icon={Pin} label={`Dock ${meta.label}`} size="sm" onClick={onDock} />
          <IconButton icon={X} label={`Close ${meta.label}`} size="sm" onClick={onClose} />
        </div>
      </header>
      <div className="floating-module-body">{children}</div>
      <div
        className="floating-module-resize"
        aria-label={`Resize ${meta.label} dialog`}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          sizeDrag.current = { sx: e.clientX, sy: e.clientY, w: rect.w, h: rect.h };
        }}
        onPointerMove={(e) => {
          const d = sizeDrag.current;
          if (!d) return;
          onResize(d.w + (e.clientX - d.sx), d.h + (e.clientY - d.sy));
        }}
        onPointerUp={() => { sizeDrag.current = null; }}
        onPointerCancel={() => { sizeDrag.current = null; }}
      />
    </section>
  );
}
