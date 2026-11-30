import { useState, useSyncExternalStore } from 'react';
import { ChevronDown, Maximize, Minus, Plus, RotateCcw } from '../ui/icons';
import { MAX_ZOOM, hasCameraTransform, normalizeAngle } from '../../engine/design/viewCoordinates';
import { IconButton, MenuItem } from '../ui/primitives';
import { Popover, usePopover } from '../ui/Popover';
import { dispatchStageCommand, useStageView } from './stageViewBus';

export type ZoomControlPlace = 'corner' | 'topbar' | 'hidden';

const STORAGE_KEY = 'ogs:zoom-control';
const CHANGE_EVENT = 'ogs:zoom-control-change';

export function readZoomControlPlace(): ZoomControlPlace {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'topbar' || raw === 'hidden' || raw === 'corner') return raw;
  } catch { /* ignore storage errors */ }
  return 'corner';
}

export function setZoomControlPlace(next: ZoomControlPlace) {
  try { localStorage.setItem(STORAGE_KEY, next); } catch { /* ignore */ }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function cycleZoomControlPlace(): ZoomControlPlace {
  const cur = readZoomControlPlace();
  const next: ZoomControlPlace = cur === 'corner' ? 'topbar' : cur === 'topbar' ? 'hidden' : 'corner';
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
    () => 'corner',
  );
}

export function zoomPlaceLabel(place: ZoomControlPlace): string {
  return place === 'corner' ? 'Corner' : place === 'topbar' ? 'Top bar' : 'Hidden';
}

const ZOOM_PRESETS = [50, 75, 100, 150, 200, 400] as const;

export function ZoomPill({ docId, variant }: { docId: string; variant: 'corner' | 'topbar' }) {
  const pop = usePopover();
  const snap = useStageView();
  const [draft, setDraft] = useState<string | null>(null);
  const view = snap.docId === docId ? snap.view : { zoom: 1, x: 0, y: 0 };
  const pct = Math.round(view.zoom * 100);
  const angle = normalizeAngle(view.rotate ?? 0);
  const cameraActive = hasCameraTransform(view);

  const commitDraft = (raw: string) => {
    setDraft(null);
    const num = Number(raw.trim().replace(',', '.'));
    if (raw.trim() && Number.isFinite(num)) {
      dispatchStageCommand({ kind: 'setZoom', zoom: Math.min(MAX_ZOOM, Math.max(0.05, num / 100)) });
    }
  };

  return (
    <div className={`zoom-pill-wrap is-${variant}`}>
      <button
        ref={pop.ref}
        type="button"
        className={`zoom-pill-btn num${pop.open ? ' is-open' : ''}${cameraActive ? ' has-camera' : ''}`}
        aria-label={`Canvas zoom ${pct}%`}
        aria-haspopup="menu"
        aria-expanded={pop.open}
        title="Canvas zoom & view"
        onClick={pop.toggle}
      >
        <span>{pct}%</span>
        {cameraActive && <span className="zoom-pill-cam">{angle ? `${angle}°` : ''}{view.flipX ? '↔' : ''}{view.flipY ? '↕' : ''}</span>}
        <ChevronDown size={12} aria-hidden="true" />
      </button>
      <Popover
        open={pop.open}
        anchor={pop.ref}
        onClose={pop.close}
        placement={variant === 'corner' ? 'top-start' : 'bottom-start'}
        align="end"
        edge="slide"
        width={184}
        label="Canvas zoom"
      >
        <div className="zoom-pill-pop">
          <div className="zoom-pill-stepper">
            <IconButton icon={Minus} label="Zoom out" size="sm" onClick={() => dispatchStageCommand({ kind: 'setZoom', zoom: view.zoom * 0.8 })} />
            <label className="zoom-pill-input-wrap num">
              <input
                aria-label="Zoom percent"
                inputMode="decimal"
                value={draft ?? pct}
                onFocus={() => setDraft(String(pct))}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={(e) => commitDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                  if (e.key === 'Escape') { setDraft(null); e.currentTarget.blur(); e.stopPropagation(); }
                }}
              />
              <span>%</span>
            </label>
            <IconButton icon={Plus} label="Zoom in" size="sm" onClick={() => dispatchStageCommand({ kind: 'setZoom', zoom: view.zoom * 1.25 })} />
          </div>
          <div className="zoom-pill-presets" role="group" aria-label="Zoom presets">
            {ZOOM_PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                className={`zoom-pill-preset num${pct === p ? ' is-active' : ''}`}
                onClick={() => { dispatchStageCommand({ kind: 'setZoom', zoom: p / 100 }); pop.close(); }}
              >
                {p}%
              </button>
            ))}
          </div>
          <div className="menu" role="menu">
            <MenuItem icon={Maximize} label="Fit canvas" onClick={() => { dispatchStageCommand({ kind: 'fit' }); pop.close(); }} />
            {cameraActive && (
              <MenuItem
                icon={RotateCcw}
                label="Reset view orientation"
                onClick={() => { dispatchStageCommand({ kind: 'resetCamera' }); dispatchStageCommand({ kind: 'fit' }); pop.close(); }}
              />
            )}
          </div>
        </div>
      </Popover>
    </div>
  );
}
