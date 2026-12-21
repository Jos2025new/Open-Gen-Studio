import type { ReactNode } from 'react';
import { Eye, EyeOff, Minus, Plus, RotateCcw } from '../ui/icons';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { Toggle } from '../ui/primitives';
import { paintModeOf } from '../../engine/design/paintMode';
import { snapOptsFor } from '../../engine/design/snap';
import { hasCameraTransform } from '../../engine/design/viewCoordinates';
import { setUi, useStore } from '../../store/store';
import { dispatchStageCommand, useStageViewSelector } from './stageViewBus';
import {
  resetViewportDisplay,
  setViewportDisplay,
  useViewportDisplay,
} from '../../lib/viewportDisplay';
import './ViewportDisplayBar.css';

export function ViewportDisplayBar({ guidesSlot }: { guidesSlot?: ReactNode }) {
  const pop = usePopover();
  const { wireframe, fxEnabled, overlays } = useViewportDisplay();
  const rulers = useStore((s) => s.ui.rulers ?? false);
  const showGuides = useStore((s) => s.ui.showGuides ?? true);
  const paintMode = useStore((s) => {
    const ses = s.activeSessionId ? s.sessions[s.activeSessionId] : undefined;
    const d = ses?.docs.find((x) => x.id === ses.activeDocId);
    return paintModeOf((d ?? { layers: [], paintMode: undefined }) as never);
  });
  const byMode = useStore((s) => s.ui.snapByMode);
  const snap = snapOptsFor({ layers: [], paintMode } as never, byMode);
  const setSnapOn = (on: boolean) => setUi({ snapByMode: { ...byMode, [paintMode]: { ...snap, on } } });
  const overridden = wireframe || !fxEnabled || !overlays;
  const Icon = overlays ? Eye : EyeOff;

  return (
    <div className="viewport-display-flat" role="group" aria-label="Viewport display">
      <button
        ref={pop.ref}
        type="button"
        className={`viewport-mobile-btn${pop.open ? ' is-open' : ''}${overridden ? ' is-overridden' : ''}`}
        aria-label="Viewport display options"
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        data-tip="Viewport display · wireframe, FX, overlays & guides"
        onClick={pop.toggle}
      >
        <Icon size={15} aria-hidden="true" />
        {overridden && <span className="viewport-mobile-dot" aria-hidden="true" />}
      </button>
      <Popover
        open={pop.open}
        anchor={pop.ref}
        onClose={pop.close}
        placement="bottom-start"
        align="end"
        edge="slide"
        width={236}
        mobileSheet={false}
        label="Viewport display"
      >
        <PopoverHeader
          title="Viewport display"
          right={
            overridden ? (
              <button type="button" className="viewport-pop-reset" onClick={resetViewportDisplay}>
                Reset
              </button>
            ) : undefined
          }
        />
        <div className="viewport-pop-body">
          <div className="viewport-pop-row">
            <span className="viewport-pop-label">Wireframe</span>
            <Toggle checked={wireframe} label="Wireframe" onChange={(v) => setViewportDisplay({ wireframe: v })} />
          </div>
          <div className="viewport-pop-row">
            <span className="viewport-pop-label">Effects (FX)</span>
            <Toggle checked={fxEnabled} label="Effects (FX)" onChange={(v) => setViewportDisplay({ fxEnabled: v })} />
          </div>
          <div className="viewport-pop-row">
            <span className="viewport-pop-label">Overlays (guides &amp; grids)</span>
            <Toggle checked={overlays} label="Overlays (guides and grids)" onChange={(v) => setViewportDisplay({ overlays: v })} />
          </div>
          <hr className="viewport-pop-sep" />
          <div className="viewport-pop-row">
            <span className="viewport-pop-label">Show rulers</span>
            <Toggle checked={rulers} label="Show rulers" onChange={(v) => setUi({ rulers: v })} />
          </div>
          <div className="viewport-pop-row">
            <span className="viewport-pop-label">Show guides</span>
            <Toggle checked={showGuides} label="Show guides" onChange={(v) => setUi({ showGuides: v })} />
          </div>
          <div className="viewport-pop-row">
            <span className="viewport-pop-label">Snap</span>
            <Toggle checked={snap.on} label="Snap" onChange={setSnapOn} />
          </div>
        </div>
      </Popover>
      {guidesSlot}
    </div>
  );
}

export function ViewportDisplayMobileButton() {
  const pop = usePopover();
  const { wireframe, fxEnabled, overlays } = useViewportDisplay();
  const rulers = useStore((s) => s.ui.rulers ?? false);
  const showGuides = useStore((s) => s.ui.showGuides ?? true);
  const paintMode = useStore((s) => {
    const ses = s.activeSessionId ? s.sessions[s.activeSessionId] : undefined;
    const d = ses?.docs.find((x) => x.id === ses.activeDocId);
    return paintModeOf((d ?? { layers: [], paintMode: undefined }) as never);
  });
  const byMode = useStore((s) => s.ui.snapByMode);
  const snap = snapOptsFor({ layers: [], paintMode } as never, byMode);
  const setSnapOn = (on: boolean) => setUi({ snapByMode: { ...byMode, [paintMode]: { ...snap, on } } });
  const zoom = useStageViewSelector((s) => s.view.zoom);
  const fitMode = useStageViewSelector((s) => s.fitMode);
  const cameraActive = useStageViewSelector((s) => hasCameraTransform(s.view));
  const pct = Math.max(1, Math.round(zoom * 100));
  const overridden = wireframe || !fxEnabled || !overlays;
  const Icon = overlays ? Eye : EyeOff;

  return (
    <>
      <button
        ref={pop.ref}
        type="button"
        className={`viewport-mobile-btn has-zoom${pop.open ? ' is-open' : ''}${overridden ? ' is-overridden' : ''}`}
        aria-label={`Viewport & zoom (${pct}%)`}
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        title="Viewport & zoom"
        onClick={pop.toggle}
      >
        <Icon size={14} aria-hidden="true" />
        <span className="viewport-mobile-pct num">{pct}%</span>
        {overridden && <span className="viewport-mobile-dot" aria-hidden="true" />}
      </button>
      <Popover
        open={pop.open}
        anchor={pop.ref}
        onClose={pop.close}
        placement="bottom-start"
        align="end"
        edge="slide"
        width={248}
        mobileSheet={false}
        label="Viewport"
      >
        <PopoverHeader
          title="Viewport"
          right={
            overridden ? (
              <button type="button" className="viewport-pop-reset" onClick={resetViewportDisplay}>
                Reset
              </button>
            ) : undefined
          }
        />
        <div className="viewport-pop-body">
          <div className="viewport-zoom-bar">
            <div className="viewport-zoom-stepper">
              <button
                type="button"
                className="viewport-zoom-step"
                aria-label="Zoom out"
                onClick={() => dispatchStageCommand({ kind: 'setZoom', zoom: Math.max(0.05, zoom / 1.25) })}
              >
                <Minus size={13} />
              </button>
              <span className="viewport-zoom-val num">{pct}%</span>
              <button
                type="button"
                className="viewport-zoom-step"
                aria-label="Zoom in"
                onClick={() => dispatchStageCommand({ kind: 'setZoom', zoom: Math.min(32, zoom * 1.25) })}
              >
                <Plus size={13} />
              </button>
            </div>
            <div className="viewport-zoom-presets">
              <button
                type="button"
                className={`viewport-zoom-chip${fitMode === 'page' ? ' is-active' : ''}`}
                onClick={() => dispatchStageCommand({ kind: 'fit' })}
              >
                Fit
              </button>
              <button
                type="button"
                className={`viewport-zoom-chip${pct === 100 && !fitMode ? ' is-active' : ''}`}
                onClick={() => dispatchStageCommand({ kind: 'setZoom', zoom: 1 })}
              >
                100%
              </button>
              <button
                type="button"
                className={`viewport-zoom-chip${fitMode === 'width' ? ' is-active' : ''}`}
                onClick={() => dispatchStageCommand({ kind: 'fitWidth' })}
              >
                Width
              </button>
              {cameraActive && (
                <button
                  type="button"
                  className="viewport-zoom-chip"
                  aria-label="Reset rotation and flip"
                  onClick={() => dispatchStageCommand({ kind: 'resetCamera' })}
                >
                  <RotateCcw size={12} />
                </button>
              )}
            </div>
          </div>
          <hr className="viewport-pop-sep" />
          <div className="viewport-pop-row">
            <span className="viewport-pop-label">Wireframe</span>
            <Toggle
              checked={wireframe}
              label="Wireframe"
              onChange={(v) => setViewportDisplay({ wireframe: v })}
            />
          </div>
          <div className="viewport-pop-row">
            <span className="viewport-pop-label">Effects (FX)</span>
            <Toggle
              checked={fxEnabled}
              label="Effects (FX)"
              onChange={(v) => setViewportDisplay({ fxEnabled: v })}
            />
          </div>
          <div className="viewport-pop-row">
            <span className="viewport-pop-label">Overlays (guides &amp; grids)</span>
            <Toggle
              checked={overlays}
              label="Overlays (guides and grids)"
              onChange={(v) => setViewportDisplay({ overlays: v })}
            />
          </div>
          <hr className="viewport-pop-sep" />
          <div className="viewport-pop-row">
            <span className="viewport-pop-label">Show rulers</span>
            <Toggle
              checked={rulers}
              label="Show rulers"
              onChange={(v) => setUi({ rulers: v })}
            />
          </div>
          <div className="viewport-pop-row">
            <span className="viewport-pop-label">Show guides</span>
            <Toggle
              checked={showGuides}
              label="Show guides"
              onChange={(v) => setUi({ showGuides: v })}
            />
          </div>
          <div className="viewport-pop-row">
            <span className="viewport-pop-label">Snap</span>
            <Toggle
              checked={snap.on}
              label="Snap"
              onChange={setSnapOn}
            />
          </div>
        </div>
      </Popover>
    </>
  );
}
