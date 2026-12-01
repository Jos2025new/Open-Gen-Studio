import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronDown, Minus, Plus, RotateCcw } from '../ui/icons';
import { hasCameraTransform, normalizeAngle } from '../../engine/design/viewCoordinates';
import { Popover, usePopover } from '../ui/Popover';
import { dispatchStageCommand, getStageViewSnapshot, useStageView } from './stageViewBus';

export type ZoomControlPlace = 'corner' | 'topbar' | 'hidden';

const STORAGE_KEY = 'ogs:zoom-control';
const CHANGE_EVENT = 'ogs:zoom-control-change';

export function readZoomControlPlace(): ZoomControlPlace {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'topbar' || raw === 'hidden' || raw === 'corner') return raw;
  } catch { /* ignore storage errors */ }
  return 'topbar';
}

export function setZoomControlPlace(next: ZoomControlPlace) {
  try { localStorage.setItem(STORAGE_KEY, next); } catch { /* ignore */ }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function cycleZoomControlPlace(): ZoomControlPlace {
  const cur = readZoomControlPlace();
  const next: ZoomControlPlace = cur === 'topbar' ? 'corner' : cur === 'corner' ? 'hidden' : 'topbar';
  setZoomControlPlace(next);
  return next;
}

export function useZoomControlPlace(): ZoomControlPlace {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener(CHANGE_EVENT, cb);
      window.addEventListener('storage', cb);
      return () => {
        window.removeEventListener(CHANGE_EVENT, cb);
        window.removeEventListener('storage', cb);
      };
    },
    readZoomControlPlace,
    () => 'topbar',
  );
}

export function zoomPlaceLabel(place: ZoomControlPlace): string {
  return place === 'corner' ? 'Corner' : place === 'topbar' ? 'Top bar' : 'Hidden';
}

const ZOOM_PRESETS = [50, 70, 85, 100, 125, 150, 175, 200, 300, 400] as const;

type FitMode = 'page' | 'width' | null;
type FitEntry = { fitMode: FitMode; fitRefZoom: number | null };
const docFitState = new Map<string, FitEntry>();

export function ZoomPill({ docId, variant }: { docId: string; variant: 'corner' | 'topbar' }) {
  const pop = usePopover();
  const snap = useStageView();
  const view = snap.docId === docId ? snap.view : { zoom: 1, x: 0, y: 0 };
  const pct = Math.round(view.zoom * 100);
  const angle = normalizeAngle(view.rotate ?? 0);
  const cameraActive = hasCameraTransform(view);
  const saved = docFitState.get(docId);
  const [fitMode, setFitMode] = useState<FitMode>(() => (saved ? saved.fitMode : 'page'));
  const fitZoomRef = useRef<number | null>(saved ? saved.fitRefZoom : null);
  const lastDocRef = useRef<string | null>(saved ? docId : null);
  const pendingFitRef = useRef<'page' | 'width' | null>(null);

  const commitFit = (mode: FitMode, refZoom: number | null) => {
    fitZoomRef.current = refZoom;
    docFitState.set(docId, { fitMode: mode, fitRefZoom: refZoom });
    setFitMode(mode);
  };

  useEffect(() => {
    if (snap.docId !== docId) return;
    if (lastDocRef.current !== docId) {
      lastDocRef.current = docId;
      pendingFitRef.current = null;
      const existing = docFitState.get(docId);
      if (existing) {
        if (existing.fitRefZoom != null && Math.abs(view.zoom - existing.fitRefZoom) > 0.005) {
          commitFit(null, null);
        } else {
          fitZoomRef.current = existing.fitRefZoom;
          setFitMode(existing.fitMode);
        }
      } else {
        commitFit('page', view.zoom);
      }
      return;
    }
    if (pendingFitRef.current) {
      const mode = pendingFitRef.current;
      pendingFitRef.current = null;
      commitFit(mode, view.zoom);
      return;
    }
    if (fitZoomRef.current != null && Math.abs(view.zoom - fitZoomRef.current) > 0.005) {
      commitFit(null, null);
    }
  }, [docId, snap.docId, view.zoom]);

  const applyFit = (mode: 'page' | 'width') => {
    pendingFitRef.current = mode;
    dispatchStageCommand({ kind: mode === 'page' ? 'fit' : 'fitWidth' });
    // If zoom was already equal to the fitted zoom, no effect re-run occurs, so anchor fitZoomRef immediately too.
    commitFit(mode, getStageViewSnapshot().view.zoom);
    pop.close();
  };

  const applyZoom = (zoom: number, closeMenu = false) => {
    pendingFitRef.current = null;
    commitFit(null, null);
    dispatchStageCommand({ kind: 'setZoom', zoom });
    if (closeMenu) pop.close();
  };

  return (
    <div className={`zoom-pill-wrap is-${variant}`}>
      <div className="zoom-pill-group" role="group" aria-label="Canvas zoom">
        <button
          type="button"
          className="zoom-pill-step"
          aria-label="Zoom out"
          title="Zoom out"
          onClick={() => applyZoom(view.zoom * 0.8)}
        >
          <Minus size={13} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="zoom-pill-step"
          aria-label="Zoom in"
          title="Zoom in"
          onClick={() => applyZoom(view.zoom * 1.25)}
        >
          <Plus size={13} aria-hidden="true" />
        </button>
        <button
          ref={pop.ref}
          type="button"
          className={`zoom-pill-btn num${pop.open ? ' is-open' : ''}${cameraActive ? ' has-camera' : ''}`}
          aria-label={`Canvas zoom ${pct}%`}
          aria-haspopup="menu"
          aria-expanded={pop.open}
          title="Canvas zoom presets"
          onClick={pop.toggle}
        >
          <span>{pct}%</span>
          {cameraActive && <span className="zoom-pill-cam">{angle ? `${angle}°` : ''}{view.flipX ? '↔' : ''}{view.flipY ? '↕' : ''}</span>}
          <ChevronDown size={12} aria-hidden="true" />
        </button>
      </div>
      <Popover
        open={pop.open}
        anchor={pop.ref}
        onClose={pop.close}
        placement={variant === 'corner' ? 'top-start' : 'bottom-start'}
        align="end"
        edge="slide"
        width={160}
        label="Canvas zoom"
      >
        <div className="zoom-pill-menu" role="menu">
          <button
            type="button"
            role="menuitemradio"
            aria-checked={fitMode === 'page'}
            className={`zoom-pill-item${fitMode === 'page' ? ' is-active' : ''}`}
            onClick={() => applyFit('page')}
          >
            <span>Fit page</span>
            <span className={`zoom-pill-radio${fitMode === 'page' ? ' is-on' : ''}`} aria-hidden="true" />
          </button>
          <button
            type="button"
            role="menuitemradio"
            aria-checked={fitMode === 'width'}
            className={`zoom-pill-item${fitMode === 'width' ? ' is-active' : ''}`}
            onClick={() => applyFit('width')}
          >
            <span>Fit width</span>
            <span className={`zoom-pill-radio${fitMode === 'width' ? ' is-on' : ''}`} aria-hidden="true" />
          </button>
          <div className="zoom-pill-divider" role="separator" />
          <div className="zoom-pill-list">
            {ZOOM_PRESETS.map((p) => {
              const active = !fitMode && pct === p;
              return (
                <button
                  key={p}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  className={`zoom-pill-item num${active ? ' is-active' : ''}`}
                  onClick={() => applyZoom(p / 100, true)}
                >
                  <span>{p}%</span>
                  {active && <span className="zoom-pill-dot" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
          {cameraActive && (
            <>
              <div className="zoom-pill-divider" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="zoom-pill-item"
                onClick={() => { dispatchStageCommand({ kind: 'resetCamera' }); pop.close(); }}
              >
                <span>Reset orientation</span>
                <RotateCcw size={12} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </Popover>
    </div>
  );
}
