import { useState } from 'react';
import type { DesignDoc } from '../../engine/types';
import { listProfiles, resolveDocColor } from '../../engine/color/profiles';
import { setProofView, useProofView } from '../../engine/color/proofStore';
import type { ProfileId, RenderingIntent } from '../../engine/color/types';
import { toast } from '../../store/store';
import { InlineSelect, InlineToggle } from './InlineControls';

/* Soft-proof and gamut-warning fields hosted inside the unified Color popover (T3). */

const INTENT_OPTIONS: Array<{ value: RenderingIntent; label: string }> = [
  { value: 'perceptual', label: 'Perceptual' },
  { value: 'relative-colorimetric', label: 'Relative colorimetric' },
  { value: 'saturation', label: 'Saturation' },
  { value: 'absolute-colorimetric', label: 'Absolute colorimetric' },
];

export function ProofViewFields({ doc }: { doc: DesignDoc }) {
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

  return (
    <div className="color-pop-section">
      <InlineToggle
        label="Soft-proof colors"
        checked={view.enabled}
        onChange={(enabled) => void update({ enabled })}
      />

      <InlineToggle
        label="Gamut warning"
        checked={view.gamutWarning}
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
        onChange={(bpc) => void update({ bpc })}
      />

      <p className="opt-hint">
        {busy ? 'Updating soft-proof preview…' : 'Display simulation only. Normal exports stay unchanged.'}
      </p>
    </div>
  );
}
