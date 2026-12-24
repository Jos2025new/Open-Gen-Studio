import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Eraser, GripHorizontal, Undo2, X } from '../ui/icons';
import { setUi, useStore } from '../../store/store';
import { useViewportTier } from '../../lib/breakpoints';
import { BRUSH_MAX_SIZE } from '../../engine/design/brushEngine';
import { activeLayer, isDesignDoc } from '../../engine/design/doc';
import type { DesignTool } from '../../engine/design/rules';
import { InlineSlider } from './InlineControls';
import { pickTool } from './pickTool';
import {
  normalizePanelLayout,
  PANEL_LAYOUT_SYNC_EVENT,
  readStoredPanelLayout,
  togglePanelSide,
  writeStoredPanelLayout,
  type PanelLayout,
  type PanelSide,
} from './panelModules';

const THUMB_RAIL_PREF_KEY = 'ogs:thumb-rail-enabled';
const THUMB_RAIL_DISMISSED_KEY = 'ogs:thumb-rail-dismissed';
const DRAW_TOOLS: ReadonlySet<DesignTool> = new Set(['brush', 'lineart', 'eraser']);

function readThumbRailPref(): boolean {
  try {
    return localStorage.getItem(THUMB_RAIL_PREF_KEY) === '1';
  } catch {
    return false;
  }
}

function readThumbRailDismissed(): boolean {
  try {
    return sessionStorage.getItem(THUMB_RAIL_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export interface ThumbQuickRailProps {
  canUndo: boolean;
  onUndo: () => void;
  /** Force render regardless of viewport width (useful for explicit opt-in or tests). */
  forceVisible?: boolean;
}

/**
 * Compact auxiliary-hand capsule for Tablet + Stylus (768px–1180px, or manually activated).
 * Shown only while a drawing tool (brush, lineart, eraser) is active, unless `forceVisible`.
 */
export function ThumbQuickRail({ canUndo: undoReady, onUndo, forceVisible = false }: ThumbQuickRailProps) {
  const [panelSide, setPanelSide] = useState<PanelSide>(() => readStoredPanelLayout().panelSide);
  const [enabledPref] = useState<boolean>(readThumbRailPref);
  const [dismissed, setDismissed] = useState<boolean>(readThumbRailDismissed);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const tier = useViewportTier();
  const prevToolRef = useRef<DesignTool>('brush');

  useEffect(() => () => { dragCleanupRef.current?.(); }, []);

  const tool = useStore((s) => s.ui.tool);
  const brush = useStore((s) => s.ui.brush);
  const lineart = useStore((s) => s.ui.lineart);
  const paint = tool === 'lineart' ? lineart : brush;

  useEffect(() => {
    if (tool !== 'eraser') prevToolRef.current = tool;
  }, [tool]);

  useEffect(() => {
    const onLayoutSync = (e: Event) => {
      const detail = (e as CustomEvent<PanelLayout | undefined>).detail;
      setPanelSide(detail ? normalizePanelLayout(detail).panelSide : readStoredPanelLayout().panelSide);
    };
    window.addEventListener(PANEL_LAYOUT_SYNC_EVENT, onLayoutSync);
    return () => {
      window.removeEventListener(PANEL_LAYOUT_SYNC_EVENT, onLayoutSync);
    };
  }, []);

  const onToggleHandedness = useCallback(() => {
    const nextLayout = togglePanelSide(readStoredPanelLayout());
    setPanelSide(nextLayout.panelSide);
    setOffset({ x: 0, y: 0 });
    writeStoredPanelLayout(nextLayout);
  }, []);

  const onDismiss = useCallback(() => {
    setDismissed(true);
    try { sessionStorage.setItem(THUMB_RAIL_DISMISSED_KEY, '1'); } catch { /* ignore */ }
  }, []);

  const visible = forceVisible || (!dismissed && DRAW_TOOLS.has(tool) && (enabledPref || tier === 'tablet'));
  useEffect(() => {
    if (!visible) dragCleanupRef.current?.();
  }, [visible]);

  const startDrag = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dragCleanupRef.current?.();
    dragRef.current = { sx: e.clientX, sy: e.clientY, ox: offset.x, oy: offset.y };
    const onMove = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const maxX = Math.max(0, (window.innerWidth || 1024) - 80);
      const maxY = Math.max(0, Math.round((window.innerHeight || 768) / 2) - 48);
      const nx = Math.max(-maxX, Math.min(maxX, d.ox + (ev.clientX - d.sx)));
      const ny = Math.max(-maxY, Math.min(maxY, d.oy + (ev.clientY - d.sy)));
      setOffset({ x: nx, y: ny });
    };
    const onEnd = () => {
      dragRef.current = null;
      dragCleanupRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
    };
    dragCleanupRef.current = onEnd;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  }, [offset.x, offset.y]);

  if (!visible) return null;

  // Auxiliary hand sits opposite to the inspector panel side.
  const railEdge = panelSide === 'right' ? 'left' : 'right';
  const isLeftHanded = panelSide === 'left';
  const isEraser = tool === 'eraser';

  const setBrush = (patch: { size?: number; opacity?: number }) => {
    if (tool === 'lineart') setUi({ lineart: { ...useStore.getState().ui.lineart, ...patch } });
    else setUi({ brush: { ...useStore.getState().ui.brush, ...patch } });
  };

  const toggleEraser = () => {
    const st = useStore.getState();
    const sess = st.sessions[st.activeSessionId];
    const visibleDocs = sess?.docs.filter(isDesignDoc) ?? [];
    const doc = visibleDocs.find((d) => d.id === sess?.activeDocId) ?? visibleDocs[0];
    pickTool(isEraser ? prevToolRef.current : 'eraser', doc ? activeLayer(doc) : null);
  };

  return (
    <aside
      className={`thumb-quick-rail tqr-edge-${railEdge}`}
      aria-label="Thumb quick rail"
      data-panel-side={panelSide}
      data-rail-edge={railEdge}
      style={offset.x || offset.y ? { transform: `translate(${offset.x}px, calc(-50% + ${offset.y}px))` } : undefined}
    >
      <div className="tqr-head">
        <div
          className="tqr-grip"
          role="presentation"
          data-tip="Drag to move"
          onPointerDown={startDrag}
        >
          <GripHorizontal size={14} aria-hidden="true" />
        </div>
        <div className="tqr-head-actions">
          <button
            type="button"
            className={`tqr-mini-btn tqr-hand-btn${isLeftHanded ? ' is-active' : ''}`}
            aria-label={isLeftHanded ? 'Left-handed · switch to right-handed' : 'Right-handed · switch to left-handed'}
            aria-pressed={isLeftHanded}
            data-tip={isLeftHanded ? 'Left-handed · switch side' : 'Right-handed · switch side'}
            data-tqr-action="handedness"
            onClick={onToggleHandedness}
          >
            <ArrowLeftRight size={13} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="tqr-mini-btn"
            aria-label="Close quick brush controls"
            data-tip="Close"
            data-tqr-action="close"
            onClick={onDismiss}
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="tqr-sliders">
        <InlineSlider
          label="Size"
          unit="px"
          min={1}
          max={100}
          step={1}
          typedRange={[1, BRUSH_MAX_SIZE]}
          value={paint.size}
          onChange={(v) => setBrush({ size: Math.round(v) })}
        />
        <InlineSlider
          label="Opacity"
          unit="%"
          scale={100}
          min={0.01}
          max={1}
          step={0.01}
          value={paint.opacity}
          onChange={(v) => setBrush({ opacity: v })}
        />
      </div>

      <div className="tqr-actions">
        <button
          type="button"
          className="tqr-btn tqr-icon-btn"
          aria-label="Undo"
          data-tip="Undo"
          disabled={!undoReady}
          data-tqr-action="undo"
          onClick={onUndo}
        >
          <Undo2 size={16} aria-hidden="true" />
        </button>

        <button
          type="button"
          className={`tqr-btn tqr-icon-btn${isEraser ? ' is-active' : ''}`}
          aria-label="Eraser"
          data-tip="Eraser (E)"
          aria-pressed={isEraser}
          data-tqr-action="eraser"
          onClick={toggleEraser}
        >
          <Eraser size={16} aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}
