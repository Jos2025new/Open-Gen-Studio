import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Camera, ChevronDown, Frame, ImagePlus, Upload, X } from '../ui/icons';
import { runAssetOp, uploadFiles } from '../../engine/actions';
import { supportsLastFrame } from '../../engine/officialLimits';
import { PICTURE_ACCEPT } from '../../lib/imports';
import { setComposer, toast, useStore } from '../../store/store';
import { AssetMedia } from '../ui/AssetMedia';
import { Popover, usePopover } from '../ui/Popover';
import { isListed } from '../../lib/assetFilter';
import { CAMERA_MOVES, primaryVideoImageRole } from './videoDirector';

function FrameSlot({
  label,
  assetId,
  tip,
  disabled,
  disabledTip,
  recentIds,
  onPick,
  onClear,
}: {
  label: string;
  assetId: string | undefined;
  tip?: string;
  disabled?: boolean;
  disabledTip?: string;
  recentIds: string[];
  onPick: (id: string) => void;
  onClear: () => void;
}) {
  const pop = usePopover();
  const fileRef = useRef<HTMLInputElement>(null);
  const assets = useStore((s) => s.assets);

  const onUpload = async (files: FileList | null) => {
    const imgs = [...(files ?? [])].filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) {
      toast('Choose an image file.', 'error');
      return;
    }
    const ids = await uploadFiles([imgs[0]]);
    const picked = ids.find((id) => useStore.getState().assets[id]?.kind === 'image');
    if (picked) onPick(picked);
  };

  return (
    <div className={`vd-slot ${assetId ? 'has-asset' : ''} ${disabled ? 'is-disabled' : ''}`}>
      <span className="vd-slot-label">{label}</span>
      <div className="vd-slot-box">
        <button
          ref={pop.ref}
          type="button"
          className="vd-slot-btn"
          disabled={disabled}
          aria-label={label}
          aria-haspopup="dialog"
          aria-expanded={pop.open}
          data-tip={disabled ? disabledTip : tip ?? (assetId ? `Change ${label}` : `Pick ${label}`)}
          title={disabled ? disabledTip : tip ?? label}
          onClick={() => { if (!disabled) pop.toggle(); }}
        >
          {assetId && assets[assetId] ? (
            <span className="vd-slot-thumb">
              <AssetMedia assetId={assetId} hoverPlay={false} autoPlay={false} draggable={false} />
            </span>
          ) : (
            <>
              <span className="vd-slot-empty">
                <ImagePlus size={16} />
              </span>
              <span className="vd-slot-sub">{disabled ? 'Not supported' : 'Optional'}</span>
            </>
          )}
        </button>
        {assetId && !disabled ? (
          <button type="button" className="vd-slot-clear" aria-label={`Clear ${label}`} onClick={onClear}>
            <X size={12} />
          </button>
        ) : null}
      </div>
      <input
        ref={fileRef}
        type="file"
        hidden
        accept={PICTURE_ACCEPT}
        onChange={(e) => {
          void onUpload(e.target.files);
          e.target.value = '';
        }}
      />
      <Popover open={pop.open} anchor={pop.ref} onClose={pop.close} width={320} label={`Pick ${label}`}>
        <div className="vd-pick">
          {recentIds.length ? (
            <div className="vd-pick-grid">
              {recentIds.map((id) => (
                <button
                  key={id}
                  type="button"
                  className={`vd-pick-tile ${id === assetId ? 'is-selected' : ''}`}
                  aria-label={assets[id]?.name || `Use image as ${label}`}
                  onClick={() => {
                    onPick(id);
                    pop.close();
                  }}
                >
                  <AssetMedia assetId={id} hoverPlay={false} autoPlay={false} draggable={false} />
                </button>
              ))}
            </div>
          ) : (
            <p className="vd-pick-empty">No images in session or Library yet.</p>
          )}
          <button
            type="button"
            className="vd-upload-btn"
            onClick={() => {
              pop.close();
              fileRef.current?.click();
            }}
          >
            <Upload size={13} />
            Upload image
          </button>
        </div>
      </Popover>
    </div>
  );
}

/**
 * Higgsfield-style visual direction bar for Video mode:
 * explicit First/Last frame slots + reversible Camera move preset chips.
 */
export function VideoDirectorBar({ compact = false }: { compact?: boolean }) {
  const activeMove = useStore((s) => s.composer.videoCameraMove ?? null);
  const attachments = useStore((s) => s.composer.attachments);
  const lastFrameId = useStore((s) => s.composer.videoLastFrame ?? undefined);
  const sessionId = useStore((s) => s.activeSessionId);
  const modelRef = useStore((s) => s.composer.video.modelRef);
  const model = useStore((s) => s.catalog.models[modelRef]);
  const schema = useStore((s) => s.catalog.schemas[modelRef]);
  const assets = useStore((s) => s.assets);
  const library = useStore((s) => s.library);
  const [extracting, setExtracting] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const extractingRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const imageAttachments = attachments.filter((id) => assets[id]?.kind === 'image');
  const firstFrameId = imageAttachments[0];
  const primaryRole = primaryVideoImageRole(schema?.slots, imageAttachments.length > 1);
  const canLastFrame = supportsLastFrame(schema, model);
  const validLastFrameId = canLastFrame && lastFrameId && assets[lastFrameId] ? lastFrameId : undefined;
  const canSwap = Boolean(canLastFrame && !primaryRole.disabled && firstFrameId && validLastFrameId);

  const sourceVideoId = useMemo(() => {
    const attached = attachments.find((id) => assets[id]?.kind === 'video');
    if (attached) return attached;
    return Object.values(assets)
      .filter((a) => a.kind === 'video' && a.sessionId === sessionId && isListed(a))
      .sort((a, b) => b.createdAt - a.createdAt)[0]?.id;
  }, [attachments, assets, sessionId]);
  const canExtract = Boolean(sourceVideoId && !primaryRole.disabled);

  const recentIds = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    const add = (id: string | undefined) => {
      if (!id || seen.has(id) || assets[id]?.kind !== 'image') return;
      seen.add(id);
      out.push(id);
    };
    for (const s of Object.values(library)) {
      add(s.frontalAssetId);
      for (const id of s.refAssetIds ?? []) add(id);
    }
    const sorted = Object.values(assets)
      .filter((a) => a.kind === 'image' && isListed(a))
      .sort((a, b) => b.createdAt - a.createdAt);
    for (const a of sorted) add(a.id);
    return out.slice(0, 12);
  }, [assets, library]);

  const setFirstFrame = (id: string, prevFirstId = firstFrameId) => {
    if (id === prevFirstId) return;
    setComposer((c) => {
      const rest = c.attachments.filter((a) => a !== id);
      const index = prevFirstId ? rest.indexOf(prevFirstId) : -1;
      if (index >= 0) rest.splice(index, 1, id); else rest.push(id);
      return { attachments: rest, ...(c.videoLastFrame === id ? { videoLastFrame: null } : {}) };
    });
  };
  const clearFirstFrame = () => {
    if (!firstFrameId) return;
    setComposer((c) => ({ attachments: c.attachments.filter((a) => a !== firstFrameId) }));
  };
  const setLastFrame = (id: string) => { if (id === firstFrameId) { toast('Choose a different last frame.', 'error'); return; } setComposer({ videoLastFrame: id }); };
  const clearLastFrame = () => setComposer({ videoLastFrame: null });
  const swapFrames = () => {
    if (!canSwap || !firstFrameId || !validLastFrameId) return;
    setComposer((c) => {
      const rest = c.attachments.filter((a) => a !== validLastFrameId);
      const index = rest.indexOf(firstFrameId);
      if (index >= 0) rest.splice(index, 1, validLastFrameId);
      else rest.unshift(validLastFrameId);
      return { attachments: rest, videoLastFrame: firstFrameId };
    });
  };
  const extractLastFrame = async () => {
    if (!sourceVideoId || extractingRef.current) return;
    extractingRef.current = true;
    setExtracting(true);
    try {
      const [frameId] = await runAssetOp(sourceVideoId, 'extract_frame', { which: 'last' });
      if (!mountedRef.current || !frameId) return;
      const st = useStore.getState();
      if (st.activeSessionId !== sessionId || st.composer.mode !== 'video') return;
      const liveImages = st.composer.attachments.filter((id) => st.assets[id]?.kind === 'image');
      const liveFirst = liveImages[0];
      const liveRef = st.composer.video.modelRef;
      const liveSchema = st.catalog.schemas[liveRef];
      if (primaryVideoImageRole(liveSchema?.slots, liveImages.length > 1).disabled) return;
      const liveCanLast = supportsLastFrame(liveSchema, st.catalog.models[liveRef]);
      if (!liveFirst || !liveCanLast) setFirstFrame(frameId, liveFirst);
      else if (frameId !== liveFirst) setComposer({ videoLastFrame: frameId });
    } catch (err) {
      if (mountedRef.current) toast(err instanceof Error ? err.message : 'Could not extract last frame.', 'error');
    } finally {
      extractingRef.current = false;
      if (mountedRef.current) setExtracting(false);
    }
  };

  const disabledTip = `${model?.name ?? 'This model'} does not support a Last frame slot`;
  const activeMoveLabel = activeMove ? CAMERA_MOVES.find((m) => m.id === activeMove)?.label : undefined;

  return (
    <section className={`vd-bar ${compact ? 'is-compact' : ''}`} aria-label="Video direction">
      <div className="vd-frames" role="group" aria-label="Keyframes">
        <FrameSlot
          label={primaryRole.label}
          assetId={primaryRole.disabled ? undefined : firstFrameId}
          tip={primaryRole.tip}
          disabled={primaryRole.disabled}
          disabledTip={primaryRole.tip}
          recentIds={recentIds}
          onPick={setFirstFrame}
          onClear={clearFirstFrame}
        />
        {canSwap ? (
          <button
            type="button"
            className="vd-swap-btn"
            aria-label="Swap first and last frames"
            data-tip="Swap first and last frames"
            onClick={swapFrames}
          >
            <ArrowLeftRight size={13} />
          </button>
        ) : null}
        <FrameSlot
          label="Last frame"
          assetId={validLastFrameId}
          disabled={!canLastFrame}
          disabledTip={disabledTip}
          recentIds={recentIds}
          onPick={setLastFrame}
          onClear={clearLastFrame}
        />
      </div>
      {canExtract ? (
        <div className="vd-actions" role="group" aria-label="Keyframe actions">
          <button
            type="button"
            className="vd-action-btn"
            disabled={extracting}
            aria-label="Extract last frame"
            data-tip="Extract last frame from video ($0, free)"
            onClick={() => { void extractLastFrame(); }}
          >
            <Frame size={12} />
            <span>{extracting ? 'Extracting…' : 'Extract last frame ($0)'}</span>
          </button>
        </div>
      ) : null}
      <div className={`vd-camera ${cameraOpen ? 'is-open' : ''}`} role="group" aria-label="Camera move">
        <button
          type="button"
          className="vd-camera-toggle"
          aria-expanded={cameraOpen}
          onClick={() => setCameraOpen((v) => !v)}
        >
          <Camera size={12} />
          <span>Camera move</span>
          {activeMoveLabel ? <span className="vd-camera-badge">{activeMoveLabel}</span> : null}
          <ChevronDown size={13} className="vd-camera-chev" aria-hidden="true" />
        </button>
        {cameraOpen ? (
          <div className="vd-camera-chips">
            {CAMERA_MOVES.map((m) => {
              const on = activeMove === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  className={`vd-chip ${on ? 'is-active' : ''}`}
                  aria-pressed={on}
                  data-tip={m.directive}
                  onClick={() => setComposer({ videoCameraMove: activeMove === m.id ? null : m.id })}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
    </section>
  );
}
