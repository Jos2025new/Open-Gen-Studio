import type { ReactNode } from 'react';
import { Box, Eye, EyeOff, Layers, Sparkles } from '../ui/icons';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { Toggle } from '../ui/primitives';
import { paintModeOf } from '../../engine/design/paintMode';
import { snapOptsFor } from '../../engine/design/snap';
import { setUi, useStore } from '../../store/store';
import {
  resetViewportDisplay,
  setViewportDisplay,
  toggleFxEnabled,
  toggleOverlays,
  toggleWireframe,
  useViewportDisplay,
} from '../../lib/viewportDisplay';
import './ViewportDisplayBar.css';

export function ViewportDisplayBar({ guidesSlot }: { guidesSlot?: ReactNode }) {
  const { wireframe, fxEnabled, overlays } = useViewportDisplay();

  return (
    <div className="viewport-display-bar" role="group" aria-label="Viewport display">
      <button
        type="button"
        className={`viewport-display-btn${wireframe ? ' is-overridden' : ''}`}
        aria-label="Wireframe mode"
        aria-pressed={wireframe}
        title={wireframe ? 'Wireframe mode (On)' : 'Wireframe mode'}
        onClick={toggleWireframe}
      >
        <Box size={14} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`viewport-display-btn${!fxEnabled ? ' is-overridden is-dimmed' : ''}`}
        aria-label="Effects preview"
        aria-pressed={fxEnabled}
        title={fxEnabled ? 'Effects preview (On)' : 'Effects preview (Off)'}
        onClick={toggleFxEnabled}
      >
        <Sparkles size={14} aria-hidden="true" />
        {!fxEnabled && <span className="viewport-display-slash" aria-hidden="true" />}
      </button>
      <button
        type="button"
        className={`viewport-display-btn${!overlays ? ' is-overridden' : ''}`}
        aria-label="Viewport overlays"
        aria-pressed={overlays}
        title={overlays ? 'Viewport overlays (Shown)' : 'Viewport overlays (Hidden)'}
        onClick={toggleOverlays}
      >
        <Layers size={14} aria-hidden="true" />
      </button>
      {guidesSlot && (
        <>
          <span className="viewport-display-sep" aria-hidden="true" />
          {guidesSlot}
        </>
      )}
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
  const overridden = wireframe || !fxEnabled || !overlays;
  const Icon = overlays ? Eye : EyeOff;

  return (
    <>
      <button
        ref={pop.ref}
        type="button"
        className={`viewport-mobile-btn${pop.open ? ' is-open' : ''}${overridden ? ' is-overridden' : ''}`}
        aria-label="Viewport display"
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        title="Viewport display"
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
        width={248}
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
