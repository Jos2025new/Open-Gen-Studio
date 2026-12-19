import { Camera } from '../ui/icons';
import { DIRECTIVES, IMPERFECTIONS, LEGACY_PRESETS, TONES, presetById, presetsFor, type CaptureSel } from '../../engine/captureStyles';
import type { GenSettings } from '../../engine/types';
import { setComposerMedia, useStore } from '../../store/store';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { Chip, Toggle } from '../ui/primitives';

const STYLE_LABELS: Record<string, string> = {
  ugc: 'UGC',
  everyday: 'Everyday (phone)',
  street: 'Street',
  skate: 'Close-up skate',
  documentary: 'Intimate doc',
  photodump: 'Photo dump',
  curbside: 'Low curb',
  disposable: 'Disposable flash',
  concealed: 'Candid afar',
  phone: 'Phone shot',
  camcorder: 'Lo-fi camcorder',
  selfie: 'iPhone selfie',
};

const DIRECTIVE_LABELS: Record<string, string> = {
  shake: 'Hand micro-shake',
  'crash-zoom': 'Crash zoom',
  voyeur: 'Voyeuristic',
  'whip-pan': 'Whip pan',
  backwards: 'Walking backwards',
  blocking: 'Foreground pass-by',
  exposure: 'Exposure shift',
  'focus-hunt': 'Focus hunting',
};

const IMPERFECTION_LABELS: Record<string, string> = {
  timestamp: 'Date stamp',
  lowres: 'Low resolution',
  compression: 'Compression artifacts',
};

/** Capture style (camera, tone, light, texture), video directives, and imperfections behind one compact chip. */
export function CaptureChip({ kind }: { kind: 'image' | 'video' }) {
  const settings = useStore((s) => s.composer[kind].settings);
  const library = useStore((s) => s.library);
  const pop = usePopover();
  const cap = settings.capture;
  const mine = library.filter((s) => s.kind === 'style' && s.capture);
  const legacy = LEGACY_PRESETS.find((l) => !cap && settings.realism === l.realism && (l.shot ?? undefined) === settings.shot);
  const preset = presetById(cap?.style);
  const label = cap?.custom && !preset
    ? cap.style ?? 'My style'
    : preset
      ? (STYLE_LABELS[preset.id] ?? preset.label)
      : legacy
        ? (STYLE_LABELS[legacy.id] ?? legacy.label)
        : 'Natural';
  const put = (patch: Partial<GenSettings>) => setComposerMedia(kind, { settings: { ...settings, ...patch } });
  const setCap = (next: CaptureSel | undefined) => put({ capture: next && Object.keys(next).length ? next : undefined });
  const pick = (next: CaptureSel | undefined, reg?: { realism: GenSettings['realism']; shot?: string }) =>
    put({ capture: next, realism: reg?.realism, shot: reg?.shot });
  const tone = cap?.tone ?? preset?.tone ?? cap?.custom?.tone;
  const hasStyle = Boolean(preset || cap?.custom);
  const imperfect = cap?.imperfect ?? preset?.imperfect ?? cap?.custom?.imperfect ?? [];
  const toggle = (list: string[] | undefined, id: string) => (list?.includes(id) ? list.filter((x) => x !== id) : [...(list ?? []), id]);
  const on = Boolean(cap || legacy);

  return (
    <>
      <Chip ref={pop.ref} icon={Camera} active={pop.open || on} onClick={pop.toggle} aria-label="Capture style" data-card="Capture" data-tip="Capture style: camera, tone, light and texture">
        <span className="card-value">{label}</span>
      </Chip>
      <Popover open={pop.open} anchor={pop.ref} onClose={pop.close} width={340} label="Capture style" className="pop-scroll">
        <PopoverHeader title="Capture style" sub="Camera · tone · light · texture" />
        <div className="sessions-view capture-pop">
          <div className="sv-row">
            <span className="sv-label">Style</span>
            <div className="capture-grid">
              <button type="button" className={`capture-card-btn ${!cap && !legacy ? 'is-on' : ''}`} onClick={() => pick(undefined)}>Natural</button>
              {LEGACY_PRESETS.map((l) => (
                <button key={l.id} type="button" className={`capture-card-btn ${legacy?.id === l.id ? 'is-on' : ''}`} onClick={() => pick(undefined, { realism: l.realism, shot: l.shot })}>
                  {STYLE_LABELS[l.id] ?? l.label}
                </button>
              ))}
              {presetsFor(kind).map((p) => (
                <button key={p.id} type="button" className={`capture-card-btn ${cap?.style === p.id ? 'is-on' : ''}`} onClick={() => setCap({ ...(kind === 'video' && cap?.directives ? { directives: cap.directives } : {}), style: p.id })} data-tip={p.camera}>
                  {STYLE_LABELS[p.id] ?? p.label}
                </button>
              ))}
            </div>
          </div>
          {mine.length ? (
            <div className="sv-row">
              <span className="sv-label">My styles</span>
              <div className="capture-grid">
                {mine.map((s) => (
                  <button key={s.id} type="button" className={`capture-card-btn ${cap?.style === s.name && cap.custom ? 'is-on' : ''}`} onClick={() => setCap({ ...(kind === 'video' && cap?.directives ? { directives: cap.directives } : {}), style: s.name, custom: s.capture })} data-tip={s.capture!.camera}>
                    {s.name}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {hasStyle ? (
            <div className="sv-row">
              <span className="sv-label">Tone</span>
              <div className="capture-grid">
                {[...new Set([...(tone ? [tone] : []), ...TONES])].map((t) => (
                  <button key={t} type="button" className={`capture-card-btn ${tone === t ? 'is-on' : ''}`} onClick={() => setCap({ ...cap, tone: t })}>
                    {t}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {kind === 'video' ? (
            <div className="sv-row">
              <span className="sv-label">Camera (combinable)</span>
              <div className="capture-toggles">
                {DIRECTIVES.map((d) => {
                  const dLabel = DIRECTIVE_LABELS[d.id] ?? d.label;
                  return (
                    <label key={d.id} className="sv-switch capture-toggle-row">
                      <span>{dLabel}</span>
                      <Toggle checked={Boolean(cap?.directives?.includes(d.id))} onChange={() => setCap({ ...cap, directives: toggle(cap?.directives, d.id) })} label={dLabel} />
                    </label>
                  );
                })}
              </div>
            </div>
          ) : null}
          <div className="sv-row">
            <span className="sv-label">Imperfections</span>
            <div className="capture-toggles">
              {IMPERFECTIONS.map((i) => {
                const iLabel = IMPERFECTION_LABELS[i.id] ?? i.label;
                return (
                  <label key={i.id} className="sv-switch capture-toggle-row">
                    <span>{iLabel}</span>
                    <Toggle checked={imperfect.includes(i.id)} onChange={() => setCap({ ...cap, imperfect: toggle(imperfect, i.id) })} label={iLabel} />
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      </Popover>
    </>
  );
}
