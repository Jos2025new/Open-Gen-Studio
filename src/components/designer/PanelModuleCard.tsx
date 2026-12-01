import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, ExternalLink, GripVertical, Minimize2, Pin, X } from '../ui/icons';
import { IconButton } from '../ui/primitives';
import { ModuleIcon } from './PanelRail';
import { MODULE_BY_ID, bringFloatingSurface, clampFloatingRect, floatingSurfaceZ, subscribeFloatingOrder, type FloatingRect, type PanelModuleId } from './panelModules';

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
  const [draftHeight, setDraftHeight] = useState<number | null>(null);
  const draftHeightRef = useRef<number | null>(null);
  const liveHeight = draftHeight ?? height;

  return (
    <section
      ref={cardRef}
      data-module={id}
      className={`dock-module${collapsed ? ' is-folded' : ''}${isDragging ? ' is-dragging' : ''}${dropEdge === 'before' ? ' drop-before' : ''}${dropEdge === 'after' ? ' drop-after' : ''}`}
      style={!collapsed && liveHeight ? { flex: `0 0 ${liveHeight}px`, height: `${liveHeight}px` } : undefined}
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
          tabIndex={0}
          aria-orientation="horizontal"
          aria-valuemin={100}
          aria-valuemax={640}
          aria-valuenow={Math.round(liveHeight ?? meta.defaultHeight)}
          aria-label={`Resize ${meta.label}`}
          title="Drag or use Up/Down arrows to resize · double-click or Home/0 to reset"
          onPointerDown={(e) => {
            if (e.button !== 0 || !cardRef.current) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            resize.current = { y: e.clientY, h: cardRef.current.getBoundingClientRect().height };
          }}
          onPointerMove={(e) => {
            const r = resize.current;
            if (!r) return;
            const next = Math.round(Math.min(640, Math.max(100, r.h + (e.clientY - r.y))));
            draftHeightRef.current = next;
            setDraftHeight(next);
          }}
          onPointerUp={() => {
            if (!resize.current) return;
            resize.current = null;
            const committed = draftHeightRef.current;
            draftHeightRef.current = null;
            setDraftHeight(null);
            if (committed != null) onResizeHeight(committed);
          }}
          onPointerCancel={() => { resize.current = null; draftHeightRef.current = null; setDraftHeight(null); }}
          onDoubleClick={() => { draftHeightRef.current = null; setDraftHeight(null); onResizeHeight(null); }}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 48 : 16;
            const currentH = Math.round(liveHeight ?? cardRef.current?.getBoundingClientRect().height ?? meta.defaultHeight);
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              onResizeHeight(Math.min(640, Math.max(100, currentH + step)));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              onResizeHeight(Math.min(640, Math.max(100, currentH - step)));
            } else if (e.key === 'Home' || e.key === '0') {
              e.preventDefault();
              draftHeightRef.current = null;
              setDraftHeight(null);
              onResizeHeight(null);
            }
          }}
        />
      )}
    </section>
  );
}

export function FloatingModuleDialog({
  id,
  rect,
  onFocus,
  onCommitRect,
  onDock,
  onClose,
  onDockZoneHover,
  isOverDock,
  children,
}: {
  id: PanelModuleId;
  rect: FloatingRect;
  onFocus: () => void;
  onCommitRect: (patch: Partial<FloatingRect>) => void;
  onDock: (dropY?: number) => void;
  onClose: () => void;
  onDockZoneHover: (over: boolean, dropY?: number) => void;
  isOverDock: (clientX: number, clientY: number) => boolean;
  children: ReactNode;
}) {
  const meta = MODULE_BY_ID[id];
  const moveDrag = useRef<{ sx: number; sy: number; x: number; y: number } | null>(null);
  const sizeDrag = useRef<{ sx: number; sy: number; w: number; h: number } | null>(null);
  const [draft, setDraft] = useState<FloatingRect | null>(null);
  const draftRef = useRef<FloatingRect | null>(null);
  const live = draft ?? rect;
  const pinned = Boolean(live.pinned);
  const DockIcon = Minimize2;
  const surfaceKey = `module:${id}`;
  const zIndex = useSyncExternalStore(subscribeFloatingOrder, () => floatingSurfaceZ(surfaceKey, live.z));
  useEffect(() => { bringFloatingSurface(surfaceKey); }, [surfaceKey]);

  return (
    <section
      className={`floating-module${pinned ? ' is-pinned' : ''}`}
      data-floating-module={id}
      role="dialog"
      aria-label={`${meta.label} floating panel`}
      style={{ left: live.x, top: live.y, width: live.w, height: live.h, zIndex }}
      onPointerDown={() => { bringFloatingSurface(surfaceKey); onFocus(); }}
    >
      <header
        className="floating-module-head"
        onPointerDown={(e) => {
          if (pinned || e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          moveDrag.current = { sx: e.clientX, sy: e.clientY, x: live.x, y: live.y };
        }}
        onPointerMove={(e) => {
          const d = moveDrag.current;
          if (!d) return;
          const next = clampFloatingRect(
            { ...live, x: d.x + (e.clientX - d.sx), y: d.y + (e.clientY - d.sy) },
            window.innerWidth,
            window.innerHeight,
            false,
          );
          draftRef.current = next;
          setDraft(next);
          const over = isOverDock(e.clientX, e.clientY);
          onDockZoneHover(over, over ? e.clientY : undefined);
        }}
        onPointerUp={(e) => {
          const d = moveDrag.current;
          if (!d) return;
          moveDrag.current = null;
          onDockZoneHover(false);
          const committed = draftRef.current;
          draftRef.current = null;
          setDraft(null);
          const dragged = Boolean(committed && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 4);
          if (dragged && isOverDock(e.clientX, e.clientY)) {
            onDock(e.clientY);
            return;
          }
          if (committed) onCommitRect({ x: committed.x, y: committed.y });
        }}
        onPointerCancel={() => { moveDrag.current = null; onDockZoneHover(false); draftRef.current = null; setDraft(null); }}
      >
        <span className="floating-module-title">
          {!pinned && <GripVertical size={13} className="faint" />}
          <ModuleIcon id={id} size={13} />
          <span>{meta.label}</span>
        </span>
        <div className="dock-module-actions">
          <IconButton
            className="floating-pin-btn"
            icon={Pin}
            label={pinned ? `Unpin ${meta.label} position` : `Pin ${meta.label} in place`}
            size="sm"
            active={pinned}
            aria-pressed={pinned}
            onClick={() => onCommitRect({ pinned: !pinned })}
          />
          <IconButton icon={DockIcon} label={`Return ${meta.label} to dock`} size="sm" onClick={() => onDock()} />
          <IconButton icon={X} label={`Close ${meta.label}`} size="sm" onClick={onClose} />
        </div>
      </header>
      <div className="floating-module-body">{children}</div>
      <div
        className="floating-module-resize"
        role="separator"
        tabIndex={0}
        aria-label={`Resize ${meta.label} dialog`}
        aria-valuetext={`${Math.round(live.w)} × ${Math.round(live.h)}`}
        title="Drag or use arrow keys to resize"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          sizeDrag.current = { sx: e.clientX, sy: e.clientY, w: live.w, h: live.h };
        }}
        onPointerMove={(e) => {
          const d = sizeDrag.current;
          if (!d) return;
          const next = clampFloatingRect(
            { ...live, w: d.w + (e.clientX - d.sx), h: d.h + (e.clientY - d.sy) },
            window.innerWidth,
            window.innerHeight,
            true,
          );
          draftRef.current = next;
          setDraft(next);
        }}
        onPointerUp={() => {
          if (!sizeDrag.current) return;
          sizeDrag.current = null;
          const committed = draftRef.current;
          draftRef.current = null;
          setDraft(null);
          if (committed) onCommitRect({ w: committed.w, h: committed.h });
        }}
        onPointerCancel={() => { sizeDrag.current = null; draftRef.current = null; setDraft(null); }}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 48 : 16;
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            onCommitRect({ w: live.w + step });
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            onCommitRect({ w: live.w - step });
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            onCommitRect({ h: live.h + step });
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            onCommitRect({ h: live.h - step });
          }
        }}
      />
    </section>
  );
}
