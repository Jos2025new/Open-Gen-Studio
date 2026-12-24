import { useEffect, useRef, useState } from 'react';
import type { DesignDoc } from '../../engine/types';
import { assignDocProfile, convertDocProfile, setDocColorSetup } from '../../engine/color/docColor';
import { listProfiles, profileSummaryOf, registerProfile, resolveDocColor } from '../../engine/color/profiles';
import { useProofView } from '../../engine/color/proofStore';
import type { ColorPrecision, MissingProfilePolicy, ProfileId, RenderingIntent } from '../../engine/color/types';
import { usePrecisionRenderInfo } from '../../engine/design/precisionCompositionStage';
import { toast } from '../../store/store';
import { Eye, Palette, Upload } from '../ui/icons';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { Button, Segmented } from '../ui/primitives';
import { InlineSelect, InlineToggle } from './InlineControls';
import { ProofViewFields } from './ProofViewControl';

/* Unified Document Color & Soft-Proof pill and popover in Designer's top bar (T1 + T3). */

const SHORT_PRECISION: Record<ColorPrecision, string> = {
  '8-bit': '8-bit',
  '16-bit': '16-bit',
  '32-bit-float': '32-bit',
};

const PILL_PRECISION: Record<ColorPrecision, string> = {
  '8-bit': '8b',
  '16-bit': '16b',
  '32-bit-float': '32b',
};

const INTENT_OPTIONS: Array<{ value: RenderingIntent; label: string }> = [
  { value: 'perceptual', label: 'Perceptual' },
  { value: 'relative-colorimetric', label: 'Relative colorimetric' },
  { value: 'saturation', label: 'Saturation' },
  { value: 'absolute-colorimetric', label: 'Absolute colorimetric' },
];

const MISSING_POLICY_OPTIONS: Array<{ value: MissingProfilePolicy; label: string }> = [
  { value: 'assume-srgb', label: 'Assume sRGB' },
  { value: 'assume-working', label: 'Assume working' },
  { value: 'ask', label: 'Ask on import' },
];

export function shortProfileLabel(name: string): string {
  if (name.startsWith('sRGB')) return 'sRGB';
  if (name.startsWith('Adobe RGB')) return 'Adobe RGB';
  if (name.startsWith('ISO Coated')) return 'FOGRA39';
  return name.length > 16 ? `${name.slice(0, 15)}…` : name;
}

export function ColorSetupPanel({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const color = resolveDocColor(doc);
  const { view: proof } = useProofView(doc.id);
  const renderInfo = usePrecisionRenderInfo(doc.id);
  const hasVisibleFx = doc.layers.some((l) => l.type === 'fx' && l.visible && l.opacity > 0);
  const working = profileSummaryOf(color.workingProfile, color.profileDeps);
  const source = color.sourceProfile ? profileSummaryOf(color.sourceProfile, color.profileDeps) : undefined;
  const profiles = listProfiles(color.profileDeps);
  const rgbProfiles = profiles.filter((p) => p.space === 'RGB');

  const [tab, setTab] = useState<'document' | 'proof'>('document');
  const [targetProfile, setTargetProfile] = useState<ProfileId>(color.workingProfile);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setTargetProfile(color.workingProfile);
  }, [color.workingProfile]);

  const runProfileAction = async (mode: 'assign' | 'convert') => {
    setBusy(true);
    try {
      if (mode === 'assign') await assignDocProfile(sessionId, doc.id, targetProfile);
      else await convertDocProfile(sessionId, doc.id, targetProfile, { intent: color.intent, bpc: color.bpc });
      toast(mode === 'assign' ? 'Assigned color profile (sample values retained).' : 'Converted document to target profile.', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Color profile update failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const importProfile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const summary = await registerProfile(bytes, file.name.replace(/\.(icc|icm)$/i, ''));
      if (summary.space === 'RGB') setTargetProfile(summary.id);
      toast(`Registered ICC profile "${summary.name}" (${summary.space}).`, 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not load ICC profile.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const proofActive = proof.enabled || proof.gamutWarning;
  const sourceLabel = color.sourceProfileName ?? source?.name ?? 'Untagged';
  const profileChanged = targetProfile !== color.workingProfile;

  return (
    <>
      <input
        ref={fileRef}
        type="file"
        accept=".icc,.icm,application/vnd.iccprofile"
        hidden
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          void importProfile(file);
        }}
      />
      <PopoverHeader
        title="Color"
        sub={`${working?.name ?? 'sRGB'} · ${SHORT_PRECISION[color.precision]}`}
        right={
          <Segmented
            size="sm"
            value={tab}
            options={[
              { value: 'document', label: 'Document' },
              { value: 'proof', label: proofActive ? 'Proof •' : 'Soft-Proof' },
            ]}
            onChange={setTab}
          />
        }
      />
      <div className="color-pop-body">
        {tab === 'proof' ? (
          <ProofViewFields doc={doc} />
        ) : (
          <div className="color-pop-section">
            <div className="color-pop-meta">
              <span className="muted">Source profile</span>
              <span title={color.sourceProfile ?? undefined}>{sourceLabel}</span>
            </div>

            <InlineSelect
              label="Working profile"
              value={targetProfile}
              options={rgbProfiles.map((p) => ({
                value: p.id,
                label: p.builtin ? p.name : `${p.name} (custom)`,
              }))}
              onChange={(v) => setTargetProfile(v)}
            />

            <div className="color-pop-actions">
              {profileChanged && <>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void runProfileAction('assign')}
                  data-tip="Retain exact pixel numbers under the new profile"
                >
                  Assign
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={busy}
                  onClick={() => void runProfileAction('convert')}
                  data-tip="Convert pixels and paint colors to preserve appearance"
                >
                  Convert
                </Button>
              </>}
              <Button
                size="sm"
                variant="ghost"
                icon={Upload}
                disabled={busy}
                onClick={() => fileRef.current?.click()}
                data-tip="Load custom .icc or .icm profile"
              >
                Load ICC…
              </Button>
            </div>

            <div className="color-pop-precision">
              <span className="field-label">Document precision</span>
              <Segmented
                size="sm"
                value={color.precision}
                options={[
                  { value: '8-bit', label: '8-bit' },
                  { value: '16-bit', label: '16-bit' },
                  { value: '32-bit-float', label: '32-bit float' },
                ]}
                onChange={(precision) => setDocColorSetup(sessionId, doc.id, { precision })}
              />
              {color.precision !== '8-bit' && (
                <p className="opt-hint" data-testid="precision-render-status">
                  {renderInfo?.backend === 'canvas2d' && renderInfo.fallback_reason
                    ? `Stored as ${color.precision}; canvas fell back to 8-bit 2D (${renderInfo.fallback_reason}).`
                    : hasVisibleFx
                      ? `Stored as ${color.precision}; visible FX layers currently render via 8-bit 2D fallback.`
                      : renderInfo && renderInfo.backend !== 'canvas2d'
                        ? `Stored as ${color.precision}; active linear compositor (${renderInfo.backend}).`
                        : `Stored as ${color.precision}; linear high-precision compositor enabled.`}
                </p>
              )}
            </div>

            <InlineSelect
              label="Missing profile"
              value={color.missingProfilePolicy}
              options={MISSING_POLICY_OPTIONS}
              onChange={(missingProfilePolicy) => setDocColorSetup(sessionId, doc.id, { missingProfilePolicy })}
            />

            <InlineSelect
              label="Rendering intent"
              value={color.intent}
              options={INTENT_OPTIONS}
              onChange={(intent) => setDocColorSetup(sessionId, doc.id, { intent })}
            />

            <InlineToggle
              label="Black-point compensation"
              checked={color.bpc}
              onChange={(bpc) => setDocColorSetup(sessionId, doc.id, { bpc })}
            />
          </div>
        )}
      </div>
    </>
  );
}

export function ColorSetupControl({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const pop = usePopover();
  const color = resolveDocColor(doc);
  const { view: proof } = useProofView(doc.id);
  const working = profileSummaryOf(color.workingProfile, color.profileDeps);

  const proofActive = proof.enabled || proof.gamutWarning;
  const proofBadge = proof.enabled && proof.gamutWarning
    ? 'Proof + Gamut'
    : proof.enabled
      ? 'Proof'
      : proof.gamutWarning
        ? 'Gamut'
        : null;
  const shortProfile = shortProfileLabel(working?.name ?? color.workingProfile);
  const baseLabel = `${shortProfile} · ${SHORT_PRECISION[color.precision]}`;
  const pillLabel = `${shortProfile}·${PILL_PRECISION[color.precision]}`;
  const fullLabel = proofBadge ? `${baseLabel} · ${proofBadge}` : baseLabel;

  return <>
    <Button
      ref={pop.ref}
      size="sm"
      variant="ghost"
      className={proofActive ? 'color-pill color-pill-proof' : 'color-pill'}
      icon={proofActive ? Eye : Palette}
      aria-haspopup="dialog"
      aria-expanded={pop.open}
      aria-label={`Color setup · ${fullLabel}`}
      title={`Color setup · ${fullLabel}`}
      onClick={pop.toggle}
    >
      <span>{pillLabel}</span>
      {proof.gamutWarning && <span className="color-pill-gamut-dot" aria-hidden="true" />}
    </Button>
    <Popover open={pop.open} anchor={pop.ref} onClose={pop.close} width={340} label="Document color setup">
      <ColorSetupPanel key={doc.id} sessionId={sessionId} doc={doc} />
    </Popover>
  </>;
}
