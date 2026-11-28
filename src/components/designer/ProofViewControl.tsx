import { useState } from 'react';
import type { DesignDoc } from '../../engine/types';
import { listProfiles, resolveDocColor } from '../../engine/color/profiles';
import { setProofView, useProofView } from '../../engine/color/proofStore';
import type { ProfileId, RenderingIntent } from '../../engine/color/types';
import { toast } from '../../store/store';
import { Eye } from '../ui/icons';
import { Popover, usePopover } from '../ui/Popover';
import { Button } from '../ui/primitives';
import { InlineSelect, InlineToggle } from './InlineControls';

/* Soft-proof and gamut-warning topbar control for Designer (T3). Display-only; never alters normal exports. */

const INTENT_OPTIONS: Array<{ value: RenderingIntent; label: string }> = [
  { value: 'perceptual', label: 'Perceptual' },
  { value: 'relative-colorimetric', label: 'Relative colorimetric' },
  { value: 'saturation', label: 'Saturation' },
  { value: 'absolute-colorimetric', label: 'Absolute colorimetric' },
];

export function ProofViewControl({ doc }: { doc: DesignDoc }) {
  const pop = usePopover();
  const { view } = useProofView(doc.id);
  const color = resolveDocColor(doc);
  const profiles = listProfiles(color.profileDeps);
  const [busy, setBusy] = useState(false);

  const update = async (patch: Parameters<typeof setProofView>[1]) => {
    setBusy(true);
    try {
      await setProofView(doc, patch);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Soft-proof update failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const active = view.enabled || view.gamutWarning;
  const label = view.enabled && view.gamutWarning
    ? 'Proof + Gamut'
    : view.enabled
      ? 'Proof'
      : view.gamutWarning
        ? 'Gamut'
        : 'Proof';

  return <>
    <Button
      ref={pop.ref}
      size="sm"
      variant={active ? 'primary' : 'ghost'}
      icon={Eye}
      aria-haspopup="dialog"
      aria-expanded={pop.open}
      aria-pressed={active}
      aria-label={`Soft proof · ${active ? 'on' : 'off'}`}
      data-testid="proof-view-toggle"
      onClick={pop.toggle}
    >
      {label}
    </Button>
    <Popover open={pop.open} anchor={pop.ref} onClose={pop.close} width={320} label="Soft-proof view">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
          <strong style={{ fontSize: 'var(--fs-sm)' }}>Soft-Proof & Gamut</strong>
          <span className="muted" style={{ fontSize: 'var(--fs-xs)' }}>Display only</span>
        </div>

        <InlineToggle
          label="Soft-proof colors"
          checked={view.enabled}
          tip="Simulate the chosen output profile on the canvas without changing document or export pixels"
          onChange={(enabled) => void update({ enabled })}
        />

        <InlineToggle
          label="Gamut warning"
          checked={view.gamutWarning}
          tip="Highlight colors outside the proof profile gamut"
          onChange={(gamutWarning) => void update({ gamutWarning })}
        />

        <InlineSelect
          label="Proof profile"
          value={view.proofProfile}
          options={profiles.map((p) => ({
            value: p.id,
            label: `${p.name} (${p.space})`,
          }))}
          onChange={(v) => void update({ proofProfile: v as ProfileId })}
        />

        <InlineSelect
          label="Proof intent"
          value={view.intent}
          options={INTENT_OPTIONS}
          onChange={(v) => void update({ intent: v as RenderingIntent })}
        />

        <InlineToggle
          label="Black-point compensation"
          checked={view.bpc}
          tip="Map black point between working and proof profiles"
          onChange={(bpc) => void update({ bpc })}
        />

        <p className="muted" style={{ fontSize: 'var(--fs-xs)', margin: 0 }}>
          {busy ? 'Updating 33³ proof LUT…' : 'Single display transform via LittleCMS 33³ LUT. Normal exports remain unchanged.'}
        </p>
      </div>
    </Popover>
  </>;
}
