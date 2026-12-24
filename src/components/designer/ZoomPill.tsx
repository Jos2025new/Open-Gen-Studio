import { useSyncExternalStore } from 'react';
import { ChevronDown, Hand, Maximize2, Minus, Plus, RotateCcw } from '../ui/icons';
import { hasCameraTransform, normalizeAngle } from '../../engine/design/viewCoordinates';
import { setUi, useStore } from '../../store/store';
import { Popover, usePopover } from '../ui/Popover';
import { dispatchStageCommand, useStageViewSelector, type StageFitMode } from './stageViewBus';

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

interface ZoomPillState {
  zoom: number;
  pct: number;
  angle: number;
  flipX: boolean;
  flipY: boolean;
  cameraActive: boolean;
  fitMode: StageFitMode | null;
}

const sameZoomPillState = (a: ZoomPillState, b: ZoomPillState): boolean =>
  a.zoom === b.zoom
  && a.pct === b.pct
  && a.angle === b.angle
  && a.flipX === b.flipX
  && a.flipY === b.flipY
  && a.cameraActive === b.cameraActive
  && a.fitMode === b.fitMode;

export function ZoomPill({ docId, variant }: { docId: string; variant: 'corner' | 'topbar' }) {
  const pop = usePopover();
  const tool = useStore((s) => s.ui.tool);
  const isPan = tool === 'hand';
  const { zoom, pct, angle, flipX, flipY, cameraActive, fitMode } = useStageViewSelector((snap): ZoomPillState => {
    const view = snap.docId === docId ? snap.view : null;
    const z = view ? view.zoom : 1;
    return {
      zoom: z,
      pct: Math.round(z * 100),
      angle: view ? normalizeAngle(view.rotate ?? 0) : 0,
      flipX: Boolean(view?.flipX),
      flipY: Boolean(view?.flipY),
      cameraActive: view ? hasCameraTransform(view) : false,
      fitMode: snap.docId === docId ? (snap.fitMode ?? null) : null,
    };
  }, sameZoomPillState);

  const applyFit = (mode: StageFitMode) => {
    dispatchStageCommand({ kind: mode === 'page' ? 'fit' : 'fitWidth' });
    pop.close();
  };

  const applyZoom = (nextZoom: number, closeMenu = false) => {
    dispatchStageCommand({ kind: 'setZoom', zoom: nextZoom });
    if (closeMenu) pop.close();
  };

  return (
    <div className={`zoom-pill-wrap is-${variant}`}>
      {variant === 'corner' ? (
        <div className="zoom-pill-group" role="group" aria-label="Camera and zoom">
          <button
            type="button"
            className="zoom-pill-step"
            aria-label="Zoom in"
            title="Zoom in"
            onClick={() => applyZoom(zoom * 1.25)}
          >
            <Plus size={14} aria-hidden="true" />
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
            {cameraActive && <span className="zoom-pill-cam">{angle ? `${angle}°` : ''}{flipX ? '↔' : ''}{flipY ? '↕' : ''}</span>}
          </button>
          <button
            type="button"
            className="zoom-pill-step"
            aria-label="Zoom out"
            title="Zoom out"
            onClick={() => applyZoom(zoom * 0.8)}
          >
            <Minus size={14} aria-hidden="true" />
          </button>
          <span className="zoom-corner-sep" aria-hidden="true" />
          <button
            type="button"
            className={`zoom-pill-step${fitMode === 'page' ? ' is-active' : ''}`}
            aria-label="Fit page"
            title="Fit page (Ctrl+0)"
            onClick={() => dispatchStageCommand({ kind: 'fit' })}
          >
            <Maximize2 size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`zoom-pill-step${isPan ? ' is-active' : ''}`}
            aria-label="Pan tool"
            aria-pressed={isPan}
            title="Pan tool (H)"
            onClick={() => setUi({ tool: isPan ? 'move' : 'hand' })}
          >
            <Hand size={14} aria-hidden="true" />
          </button>
          {cameraActive && (
            <button
              type="button"
              className="zoom-pill-step"
              aria-label="Reset camera"
              title="Reset orientation"
              onClick={() => dispatchStageCommand({ kind: 'resetCamera' })}
            >
              <RotateCcw size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      ) : (
        <div className="zoom-pill-group" role="group" aria-label="Canvas zoom">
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
            {cameraActive && <span className="zoom-pill-cam">{angle ? `${angle}°` : ''}{flipX ? '↔' : ''}{flipY ? '↕' : ''}</span>}
            <ChevronDown size={12} aria-hidden="true" />
          </button>
        </div>
      )}
      <Popover
        open={pop.open}
        anchor={pop.ref}
        onClose={pop.close}
        placement={variant === 'corner' ? 'left-start' : 'bottom-start'}
        align="end"
        edge="slide"
        width={160}
        label="Canvas zoom"
      >
        <div className="zoom-pill-menu" role="menu">
          {variant === 'topbar' && (
            <>
              <div className="zoom-pill-menu-steps" role="group" aria-label="Zoom step">
                <button
                  type="button"
                  className="zoom-pill-step"
                  aria-label="Zoom out"
                  title="Zoom out"
                  onClick={() => applyZoom(zoom * 0.8)}
                >
                  <Minus size={13} aria-hidden="true" />
                </button>
                <span className="zoom-pill-menu-pct num">{pct}%</span>
                <button
                  type="button"
                  className="zoom-pill-step"
                  aria-label="Zoom in"
                  title="Zoom in"
                  onClick={() => applyZoom(zoom * 1.25)}
                >
                  <Plus size={13} aria-hidden="true" />
                </button>
              </div>
              <div className="zoom-pill-divider" role="separator" />
            </>
          )}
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
