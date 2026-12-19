import { useState } from 'react';
import { ArrowLeftRight } from '../ui/icons';
import { setUi, useStore } from '../../store/store';
import { secondaryOf, setSecondary, swapColors } from '../../engine/design/colorPair';
import { InlineColor } from './InlineControls';

/**
 * Primary and secondary color with swap (X swaps, D resets).
 * `compact` (default): single primary swatch in the quick bar; clicking opens the picker with Primary / Swap / Secondary tabs inside.
 * `compact` + `dual` (Gradient): both swatches side by side in the quick bar.
 */
export function ColorPair({ compact = false, dual = false, dimSecondary = false }: { compact?: boolean; dual?: boolean; dimSecondary?: boolean }) {
  const brush = useStore((s) => s.ui.brush), gradient = useStore((s) => s.ui.gradient);
  const secondary = secondaryOf(brush, gradient);
  const [slot, setSlot] = useState<'primary' | 'secondary'>('primary');
  if (compact && !dual) {
    const editingSecondary = slot === 'secondary';
    return (
      <InlineColor
        label="Color"
        value={editingSecondary ? secondary : brush.color}
        preview={brush.color}
        iconOnly
        alpha={editingSecondary ? undefined : { value: brush.opacity, onChange: (o) => setUi({ brush: { ...useStore.getState().ui.brush, opacity: Math.max(0.01, o) } }) }}
        onClose={() => setSlot('primary')}
        onChange={(v) => (editingSecondary ? setSecondary(v, false) : setUi({ brush: { ...useStore.getState().ui.brush, color: v } }))}
      >
        <div className="color-pair-pop" role="group" aria-label="Primary and secondary color">
          <button type="button" className={`color-pair-slot${!editingSecondary ? ' is-on' : ''}`} aria-pressed={!editingSecondary} onClick={() => setSlot('primary')}>
            <span className="opt-swatch" style={{ background: brush.color }} />
            <span>Primary</span>
          </button>
          <button type="button" className="color-pair-swap" aria-label="Swap colors" data-tip="Swap the two colors (X)" onClick={swapColors}>
            <ArrowLeftRight size={13} />
          </button>
          <button type="button" className={`color-pair-slot${editingSecondary ? ' is-on' : ''}`} aria-pressed={editingSecondary} onClick={() => setSlot('secondary')}>
            <span className="opt-swatch" style={{ background: secondary }} />
            <span>Second</span>
          </button>
        </div>
      </InlineColor>
    );
  }
  const parts = <>
    <InlineColor label="Color" value={brush.color} iconOnly={compact} alpha={{ value: brush.opacity, onChange: (o) => setUi({ brush: { ...useStore.getState().ui.brush, opacity: Math.max(0.01, o) } }) }} onChange={(v) => setUi({ brush: { ...useStore.getState().ui.brush, color: v } })} />
    <button type="button" className="opt" aria-label="Swap colors" data-tip="Swap the two colors (X)" onClick={swapColors}><ArrowLeftRight size={13} /></button>
    <span style={dimSecondary ? { opacity: 0.45 } : undefined} data-tip={dimSecondary ? 'Not used while the gradient fades to transparent' : undefined}>
      <InlineColor label="Second color" value={secondary} iconOnly={compact} onChange={(v) => setSecondary(v, false)} />
    </span>
  </>;
  return compact ? <span className="quick-color-pair">{parts}</span> : parts;
}
