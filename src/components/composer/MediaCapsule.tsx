import { useMemo, useState, type ReactNode } from 'react';
import { ChevronDown } from '../ui/icons';
import { checkDirect } from '../../engine/actions';
import { aspectLabel, durationChoices, durationLabel, paramByRole, pixelSizes } from '../../engine/params';
import type { MediaKind } from '../../engine/types';
import { sendSessionId } from '../../store/spaceSession';
import { setComposer, useStore } from '../../store/store';
import { Popover, usePopover } from '../ui/Popover';
import { Segmented, costLabel } from '../ui/primitives';
import { AspectGlyph, MediaControls, ModelChip } from './MediaControls';
import { MODES } from './ModeMenu';
import { StyleStripContent, StyleTabButton } from './StyleChip';

const MEDIA_MODES = MODES.filter((m) => m.id !== 'agent').map((m) => ({ value: m.id, label: m.label }));

/** Compact Flow-style summary capsule + unified settings popover for direct media modes. */
export function MediaCapsule({ kind, target }: { kind: MediaKind; target?: ReactNode }) {
  const pop = usePopover();
  const [styleOpen, setStyleOpen] = useState(false);
  const composer = useStore((s) => s.composer);
  const ref = useStore((s) => s.composer[kind].modelRef);
  const settings = useStore((s) => s.composer[kind].settings);
  const model = useStore((s) => s.catalog.models[ref]);
  const schema = useStore((s) => s.catalog.schemas[ref]);
  const schemas = useStore((s) => s.catalog.schemas);
  const assets = useStore((s) => s.assets);
  const spent = useStore((s) => s.spentUsd);
  const sid = useStore(sendSessionId);
  const budget = useStore((s) => s.settings);
  const noAsk = useStore((s) => s.sessions[sid]?.noAskOverLimit);
  const workspace = useStore((s) => s.ui.workspace);
  const models = useStore((s) => s.catalog.models);
  const quotes = useStore((s) => s.quotes);

  const check = useMemo(
    () => checkDirect(kind),
    [kind, composer, schemas, assets, spent, budget, sid, noAsk, workspace, models, quotes],
  );

  const aspect = paramByRole(schema, 'aspect');
  const resolution = paramByRole(schema, 'resolution');
  const px = pixelSizes(aspect?.options);
  const pxNow = px?.of(settings.aspect);
  const durations = kind === 'video' ? durationChoices(schema) : [];

  const shortModel = !ref
    ? (kind === 'model3d' ? 'No 3D model' : 'No audio model')
    : model?.name ?? (ref.startsWith('local::') ? (kind === 'image' ? 'Local Sketch' : 'Local Motion') : ref.split('::')[1] ?? ref);

  const aspectText = px && pxNow?.ratio
    ? pxNow.ratio
    : aspect?.options?.length && settings.aspect
      ? aspectLabel(settings.aspect)
      : null;
  const resText = px && pxNow?.tier ? pxNow.tier : resolution?.options?.length ? settings.resolution : null;

  const summary = kind === 'image'
    ? [aspectText, resText, `×${settings.count}`].filter(Boolean).join(' · ') || shortModel
    : kind === 'video'
      ? [aspectText, durations.length ? durationLabel(settings.duration ?? durations[0]) : null, resText].filter(Boolean).join(' · ') || shortModel
      : shortModel;

  const supportsStyle = kind === 'image' || kind === 'video';
  const hasActiveExtras = Boolean(
    (supportsStyle && composer.styleId)
    || Object.keys(settings.extras ?? {}).length
    || settings.seed != null
    || settings.negative?.trim(),
  );
  const modeLabel = MODES.find((m) => m.id === kind)?.label ?? kind;

  return (
    <>
      <button
        ref={pop.ref}
        type="button"
        className={`media-capsule-btn${pop.open ? ' is-open' : ''}`}
        aria-label={`${modeLabel} settings: ${summary}`}
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        onClick={pop.toggle}
      >
        {aspect?.options?.length ? <AspectGlyph value={pxNow?.ratio ?? settings.aspect ?? ''} /> : null}
        <span className="media-capsule-label">{summary}</span>
        {hasActiveExtras ? <span className="media-capsule-dot" aria-hidden="true" /> : null}
        <ChevronDown size={12} />
      </button>
      <Popover
        open={pop.open}
        anchor={pop.ref}
        onClose={() => { setStyleOpen(false); pop.close(); }}
        placement="top-start"
        align="end"
        width={340}
        className="media-capsule-pop"
        label={`${modeLabel} settings`}
      >
        <div className="media-capsule-body">
          <div className="media-capsule-row">
            <Segmented
              size="sm"
              value={kind}
              onChange={(m) => { setStyleOpen(false); setComposer({ mode: m as MediaKind }); }}
              options={MEDIA_MODES}
            />
          </div>
          <div className="media-capsule-model">
            <ModelChip kind={kind} fitSpace />
          </div>
          <div className="media-capsule-controls">
            {supportsStyle && styleOpen ? (
              <div className="media-capsule-chips">
                <StyleTabButton open onToggle={() => setStyleOpen(false)} />
                <StyleStripContent />
              </div>
            ) : (
              <>
                <MediaControls kind={kind} formatInline showModel={false} />
                {supportsStyle || target ? (
                  <div className="media-capsule-chips">
                    {supportsStyle ? <StyleTabButton open={false} onToggle={() => setStyleOpen(true)} /> : null}
                    {target}
                  </div>
                ) : null}
              </>
            )}
          </div>
          <div className="media-capsule-foot">
            <span>Estimated</span>
            <strong className="num">{costLabel(check.estimate)}</strong>
          </div>
        </div>
      </Popover>
    </>
  );
}
