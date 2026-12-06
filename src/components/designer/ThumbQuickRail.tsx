import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Eraser, Undo2 } from '../ui/icons';
import { setUi, useStore } from '../../store/store';
import { BRUSH_MAX_SIZE } from '../../engine/design/brushEngine';
import { activeLayer } from '../../engine/design/doc';
import type { DesignTool } from '../../engine/design/rules';
import { InlineSlider } from './InlineControls';
import { pickTool } from './pickTool';
import {
  DEFAULT_PANEL_LAYOUT,
  normalizePanelLayout,
  togglePanelSide,
  type PanelLayout,
  type PanelSide,
} from './panelModules';

export const PANEL_LAYOUT_KEY = 'ogs:panel-layout-v2';
export const PANEL_LAYOUT_SYNC_EVENT = 'ogs:panel-layout-sync';
const THUMB_RAIL_PREF_KEY = 'ogs:thumb-rail-enabled';

export function readStoredPanelLayout(): PanelLayout {
  try {
    const raw = localStorage.getItem(PANEL_LAYOUT_KEY);
    return raw ? normalizePanelLayout(JSON.parse(raw) as Partial<PanelLayout>) : DEFAULT_PANEL_LAYOUT;
  } catch {
    return DEFAULT_PANEL_LAYOUT;
  }
}

export function writeStoredPanelLayout(next: PanelLayout): void {
  try {
    localStorage.setItem(PANEL_LAYOUT_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new CustomEvent<PanelLayout>(PANEL_LAYOUT_SYNC_EVENT, { detail: next }));
}

function readThumbRailPref(): boolean {
  try {
    return localStorage.getItem(THUMB_RAIL_PREF_KEY) === '1';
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
 * Sits on the opposite edge of `panelSide`: left edge for right-handed (panelSide='right'),
 * right edge for left-handed (panelSide='left').
 */
export function ThumbQuickRail({ canUndo: undoReady, onUndo, forceVisible = false }: ThumbQuickRailProps) {
  const [panelSide, setPanelSide] = useState<PanelSide>(() => readStoredPanelLayout().panelSide);
  const [enabledPref, setEnabledPref] = useState<boolean>(readThumbRailPref);
  const [vpW, setVpW] = useState<number>(() => window.innerWidth);
  const prevToolRef = useRef<DesignTool>('brush');

  const tool = useStore((s) => s.ui.tool);
  const brush = useStore((s) => s.ui.brush);
  const lineart = useStore((s) => s.ui.lineart);
  const paint = tool === 'lineart' ? lineart : brush;

  useEffect(() => {
    if (tool !== 'eraser') prevToolRef.current = tool;
  }, [tool]);

  useEffect(() => {
    const onResize = () => setVpW(window.innerWidth);
    const onLayoutSync = (e: Event) => {
      const detail = (e as CustomEvent<PanelLayout | undefined>).detail;
      setPanelSide(detail ? normalizePanelLayout(detail).panelSide : readStoredPanelLayout().panelSide);
    };
    const onToggleRail = () => {
      setEnabledPref((cur) => {
        const next = !cur;
        try { localStorage.setItem(THUMB_RAIL_PREF_KEY, next ? '1' : '0'); } catch { /* ignore */ }
        return next;
      });
    };
    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    window.addEventListener(PANEL_LAYOUT_SYNC_EVENT, onLayoutSync);
    window.addEventListener('ogs:thumb-rail-toggle', onToggleRail);
    return () => {
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
      window.removeEventListener(PANEL_LAYOUT_SYNC_EVENT, onLayoutSync);
      window.removeEventListener('ogs:thumb-rail-toggle', onToggleRail);
    };
  }, []);

  const onToggleHandedness = useCallback(() => {
    const nextLayout = togglePanelSide(readStoredPanelLayout());
    setPanelSide(nextLayout.panelSide);
    writeStoredPanelLayout(nextLayout);
  }, []);

  const isTabletWidth = vpW >= 768 && vpW <= 1180;
  if (!forceVisible && !enabledPref && !isTabletWidth) return null;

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
    const visibleDocs = sess?.docs.filter((d) => d.view !== 'studio' && d.library?.view !== 'studio') ?? [];
    const doc = visibleDocs.find((d) => d.id === sess?.activeDocId) ?? visibleDocs[0];
    pickTool(isEraser ? prevToolRef.current : 'eraser', doc ? activeLayer(doc) : null);
  };

  return (
    <aside
      className={`thumb-quick-rail tqr-edge-${railEdge}`}
      aria-label="Thumb quick rail"
      data-panel-side={panelSide}
      data-rail-edge={railEdge}
    >
      <button
        type="button"
        className={`tqr-btn tqr-hand-btn${isLeftHanded ? ' is-active' : ''}`}
        aria-label={isLeftHanded ? 'Zurdo (Left-handed) · switch to right-handed' : 'Diestro (Right-handed) · switch to left-handed'}
        aria-pressed={isLeftHanded}
        data-tqr-action="handedness"
        onClick={onToggleHandedness}
      >
        <ArrowLeftRight size={15} />
        <span className="tqr-label">{isLeftHanded ? 'Zurdo' : 'Diestro'}</span>
      </button>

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
