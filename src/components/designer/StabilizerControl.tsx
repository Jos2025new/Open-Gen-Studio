import type { DesignTool } from '../../engine/design/rules';
import { setUi, useStore } from '../../store/store';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { InlineSlider } from './InlineControls';

/** Stroke tools that read `ui.brush.stabilization` via `brushPoint` (brush covers brush/pencil/airbrush). */
export const STABILIZER_TOOLS: ReadonlySet<DesignTool> = new Set<DesignTool>(['brush', 'eraser']);

export function StabilizerControl() {
  const pop = usePopover();
  const tool = useStore((s) => s.ui.tool);
  const brush = useStore((s) => s.ui.brush);

  if (!STABILIZER_TOOLS.has(tool)) return null;

  const stabilization = brush.stabilization ?? 0;
  const setStabilization = (v: number) => setUi({ brush: { ...brush, stabilization: v } });

  return (
    <>
      <button
        ref={pop.ref}
        type="button"
        className={`viewport-display-btn viewport-stabilizer-btn${stabilization > 0 ? ' is-snap-on' : ' is-dimmed'}${pop.open ? ' is-open' : ''}`}
        aria-label="Stabilizer"
        aria-expanded={pop.open}
        aria-haspopup="dialog"
        title={`Stabilizer · ${stabilization}`}
        onClick={pop.toggle}
      >
        <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true">
          <path d="M3 14.5 C6 7, 10 7, 12.5 12.5 C14.2 16.2, 16.2 16.2, 17.6 13.2" />
          <circle cx="19" cy="10.5" r="2.3" />
        </svg>
      </button>
      <Popover
        open={pop.open}
        anchor={pop.ref}
        onClose={pop.close}
        placement="bottom-start"
        align="end"
        edge="slide"
        width={220}
        mobileSheet={false}
        label="Stabilizer"
      >
        <PopoverHeader
          title="Stabilizer"
          right={
            stabilization > 0 ? (
              <button type="button" className="viewport-pop-reset" onClick={() => setStabilization(0)}>
                Reset
              </button>
            ) : undefined
          }
        />
        <div className="viewport-pop-body">
          <InlineSlider
            label="Stabilize"
            min={0}
            max={10}
            value={stabilization}
            onChange={setStabilization}
          />
        </div>
      </Popover>
    </>
  );
}
