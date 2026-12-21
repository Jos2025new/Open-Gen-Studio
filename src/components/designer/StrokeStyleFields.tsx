import { useEffect, useRef } from 'react';
import type { StrokeStyle } from '../../engine/types';
import { STAMPS } from '../../engine/design/brushTextures';
import { openHistoryGroup } from '../../engine/design/history';
import { randomSeed } from '../../lib/rng';
import { Field } from '../ui/primitives';
import { SizePresets } from './SizePresets';
import { BrushTipShape } from './BrushTipShape';
import { NIB_DEFAULT_ANGLE, NIB_DEFAULT_MIN } from '../../engine/design/nibOutline';
import { tokenPatch, tokenOf } from '../../engine/design/tokenBind';
import { InlineColor, InlineSelect, InlineSlider } from './InlineControls';

const SIZE_MAX = 120;

/** Shared controls; callers choose whether edits affect new strokes or selected strokes. */
export function StrokeStyleFields({ value, onChange, docId }: { value: StrokeStyle; onChange: (patch: Partial<StrokeStyle>) => void; docId?: string }) {
  const groupRef = useRef<ReturnType<typeof openHistoryGroup> | null>(null);
  const begin = docId ? () => { groupRef.current?.close(); groupRef.current = openHistoryGroup(docId); } : undefined;
  const commit = docId ? () => { groupRef.current?.close(); groupRef.current = null; } : undefined;
  useEffect(() => () => { groupRef.current?.close(); groupRef.current = null; }, [docId]);
  const drag = docId ? { onDragStart: begin, onCommit: commit } : {};
  const range = (key: 'thinning' | 'smoothing' | 'streamline', label: string, min = 0) =>
    <InlineSlider label={label} min={min} max={1} step={0.01} value={value[key]} {...drag} onChange={(v) => onChange({ [key]: v })} />;
  return <div className="stroke-controls">
    <InlineSlider label="Size" unit="px" min={1} max={SIZE_MAX} value={value.size} {...drag} onChange={(size) => onChange({ size })} />
    <SizePresets value={value.size} min={1} max={SIZE_MAX} onChange={(size) => onChange({ size })} />
    <InlineColor label="Color" showValue value={value.color} alpha={{ value: value.opacity, onChange: (opacity) => onChange({ opacity }) }} token={tokenOf(value, 'color')} {...drag} onChange={(c, t, p) => onChange(tokenPatch('color', c, t, p, 'opacity'))} />
    <InlineSlider label="Opacity" unit="%" scale={100} min={0.05} max={1} step={0.01} value={value.opacity} {...drag} onChange={(opacity) => onChange({ opacity })} />
    {range('thinning', 'Pressure thinning', -1)}
    {range('smoothing', 'Smoothing')}
    {range('streamline', 'Streamline')}
    <BrushTipShape angleOnly angle={value.nibAngle ?? NIB_DEFAULT_ANGLE} roundness={1} onChange={(p) => onChange({ nibAngle: p.angle })} />
    <InlineSlider label="Fixation" unit="%" scale={100} min={0} max={1} step={0.01} value={value.nibFixation ?? 0} {...drag} onChange={(nibFixation) => onChange({ nibFixation })} />
    <InlineSlider label="Min width" unit="%" scale={100} min={0} max={1} step={0.01} value={value.nibMin ?? NIB_DEFAULT_MIN} {...drag} onChange={(nibMin) => onChange({ nibMin })} />
    <InlineSelect label="Texture" value={value.texture?.stamp ?? ''} options={[{ value: '', label: 'Solid ink' }, ...STAMPS.map((s) => ({ value: s.id, label: s.label }))]} onChange={(stamp) => onChange({ texture: stamp ? { spacing: 0.15, jitter: 0.4, seed: randomSeed(), ...value.texture, stamp } : undefined })} />
    {value.texture ? <>
      <InlineSlider label="Spacing" unit="%" scale={100} min={0.05} max={1} step={0.01} value={value.texture.spacing} {...drag} onChange={(spacing) => onChange({ texture: { ...value.texture!, spacing } })} />
      <InlineSlider label="Jitter" unit="%" scale={100} min={0} max={1} step={0.01} value={value.texture.jitter} {...drag} onChange={(jitter) => onChange({ texture: { ...value.texture!, jitter } })} />
      <Field label="Seed" hint="Same seed, same grain"><input type="number" min={0} value={value.texture.seed} onChange={(e) => onChange({ texture: { ...value.texture!, seed: Math.max(0, Math.floor(+e.target.value)) } })} /></Field>
    </> : null}
    <InlineSlider label="Taper start" allowManualOverflow unit="px" min={0} max={500} value={value.taperStart} {...drag} onChange={(taperStart) => onChange({ taperStart })} />
    <InlineSlider label="Taper end" allowManualOverflow unit="px" min={0} max={500} value={value.taperEnd} {...drag} onChange={(taperEnd) => onChange({ taperEnd })} />
  </div>;
}
