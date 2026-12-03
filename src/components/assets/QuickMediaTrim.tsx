import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Download, Mic, Scissors } from '../ui/icons';
import {
  computeWaveformPeaks,
  decodeAudioBlob,
  encodeWavPcm16,
  fallbackWaveformPeaks,
  liveGainAt,
  saveTrimmedWavAsset,
  trimAndFadePcm,
  type DecodedAudio,
} from '../../lib/audioTrim';
import { getAssetBlob } from '../../lib/idb';
import { setUi, toast, useStore } from '../../store/store';
import { InlineSlider } from '../designer/InlineControls';

/** Open Tools → Transcribe with this audio asset pre-attached (never auto-sends). */
export function openAudioInTranscribe(assetId: string): void {
  const asset = useStore.getState().assets[assetId];
  if (!asset || asset.kind !== 'audio') return;
  setUi({ workspace: 'chat', home: false, panel: null, space: 'tools', toolOp: 'transcribe', toolAsset: assetId, lightbox: null });
}

/**
 * Compact, collapsible local Quick Trim bar for Audio and Video assets inside Lightbox.
 * Uses InlineSlider (G1), computes local waveform peaks via WebAudio with a deterministic fallback,
 * enforces live preview start/end/volume/fade, saves trimmed WAV locally ($0), and bridges audio to Transcribe.
 */
export function QuickMediaTrim({ assetId, defaultOpen = false }: { assetId: string; defaultOpen?: boolean }) {
  const asset = useStore((s) => s.assets[assetId]);
  const [open, setOpen] = useState(defaultOpen);
  const initialDur = asset?.duration && Number.isFinite(asset.duration) && asset.duration > 0 ? asset.duration : 10;
  const [duration, setDuration] = useState<number>(initialDur);
  const [startSec, setStartSec] = useState<number>(0);
  const [endSec, setEndSec] = useState<number>(initialDur);
  const [volumePct, setVolumePct] = useState<number>(100);
  const [fadeSec, setFadeSec] = useState<number>(0);
  const [decoded, setDecoded] = useState<DecodedAudio | null>(null);
  const [saving, setSaving] = useState(false);

  // Reset trim range whenever the viewed asset changes.
  useEffect(() => {
    const dur = asset?.duration && Number.isFinite(asset.duration) && asset.duration > 0 ? asset.duration : 10;
    setDuration(dur);
    setStartSec(0);
    setEndSec(dur);
    setVolumePct(100);
    setFadeSec(0);
    setDecoded(null);
  }, [assetId, asset?.duration]);

  // Decode local audio blob for real waveform peaks & WAV export (silent fallback on video / jsdom).
  useEffect(() => {
    if (!asset || asset.kind !== 'audio') return;
    let alive = true;
    void (async () => {
      const blob = await getAssetBlob(assetId).catch(() => undefined);
      if (!blob || !alive) return;
      const result = await decodeAudioBlob(blob);
      if (!alive || !result) return;
      setDecoded(result);
      if (result.duration > 0) {
        const dur = result.duration;
        setDuration(dur);
        setEndSec((prev) => (prev === 10 || prev > dur ? dur : prev));
      }
    })();
    return () => { alive = false; };
  }, [assetId, asset]);

  // Live preview constraints: keep <audio>/<video> currentTime inside [startSec, endSec] and apply volume + fade.
  // When closed or unmounted, restore the media element's previous volume and detach listeners cleanly.
  useEffect(() => {
    if (!open || !asset || (asset.kind !== 'audio' && asset.kind !== 'video')) return;
    const findMedia = () => document.querySelector<HTMLMediaElement>('.lb-stage audio, .lb-stage video');
    const media = findMedia();
    if (!media) return;
    const prevVolume = Number.isFinite(media.volume) ? media.volume : 1;

    const onMeta = () => {
      if (Number.isFinite(media.duration) && media.duration > 0) {
        const dur = media.duration;
        setDuration(dur);
        setEndSec((prev) => (prev > dur || prev === 10 ? dur : prev));
      }
    };
    const syncPlayback = () => {
      if (media.currentTime < startSec) media.currentTime = startSec;
      else if (media.currentTime >= endSec) {
        media.currentTime = startSec;
        if (!media.paused) void media.play().catch(() => undefined);
      }
      media.volume = liveGainAt(media.currentTime, { startSec, endSec, volumePct, fadeSec });
    };
    media.volume = liveGainAt(media.currentTime || startSec, { startSec, endSec, volumePct, fadeSec });
    media.addEventListener('loadedmetadata', onMeta);
    media.addEventListener('timeupdate', syncPlayback);
    media.addEventListener('play', syncPlayback);
    return () => {
      media.removeEventListener('loadedmetadata', onMeta);
      media.removeEventListener('timeupdate', syncPlayback);
      media.removeEventListener('play', syncPlayback);
      media.volume = prevVolume;
    };
  }, [open, asset, assetId, startSec, endSec, volumePct, fadeSec]);

  const peaks = useMemo(() => {
    if (decoded?.channels[0]) return computeWaveformPeaks(decoded.channels[0], 48);
    return fallbackWaveformPeaks(assetId, 48);
  }, [decoded, assetId]);

  if (!asset || (asset.kind !== 'audio' && asset.kind !== 'video')) return null;

  const trimStep = duration < 0.1 ? Math.min(0.001, duration / 10) : 0.1;
  const span = Math.max(0, endSec - startSec);
  const maxFade = Math.max(0, +Math.min(5, span / 2).toFixed(1));
  const safeFade = Math.min(fadeSec, maxFade);

  const onSeekBar = (idx: number) => {
    const media = document.querySelector<HTMLMediaElement>('.lb-stage audio, .lb-stage video');
    if (!media || duration <= 0) return;
    const t = (idx / peaks.length) * duration;
    media.currentTime = Math.max(startSec, Math.min(endSec, t));
  };

  const onSaveWav = async () => {
    if (!decoded || saving) return;
    setSaving(true);
    try {
      const processed = trimAndFadePcm(decoded.channels, decoded.sampleRate, {
        startSec,
        endSec,
        volumePct,
        fadeSec: safeFade,
      });
      const wavBlob = encodeWavPcm16(processed, decoded.sampleRate);
      await saveTrimmedWavAsset(asset, wavBlob, startSec, endSec);
      toast('Saved trimmed WAV in session ($0).', 'success');
    } catch {
      toast('Could not export trimmed WAV.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const isVideo = asset.kind === 'video';
  const stripLabel = isVideo ? 'Preview range' : 'Quick Trim';

  return (
    <section className={`qmt-strip ${open ? 'is-open' : ''}`} aria-label={stripLabel}>
      <div className="qmt-head">
        <button
          type="button"
          className="qmt-toggle"
          aria-expanded={open}
          data-tip={isVideo ? 'Loop range in preview player (does not export a trimmed video file)' : 'Trim audio locally and save as WAV ($0)'}
          onClick={() => setOpen((v) => !v)}
        >
          <Scissors size={13} />
          <span>{stripLabel}</span>
          <span className="qmt-range num">{startSec.toFixed(duration < 0.1 ? 2 : 1)}s – {endSec.toFixed(duration < 0.1 ? 2 : 1)}s</span>
          {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
        {asset.kind === 'audio' ? (
          <button
            type="button"
            className="qmt-action"
            aria-label="Transcribe"
            data-tip="Open in Tools → Transcribe with this audio attached"
            onClick={() => openAudioInTranscribe(assetId)}
          >
            <Mic size={13} />
            <span>Transcribe</span>
          </button>
        ) : null}
      </div>
      {open ? (
        <div className="qmt-body">
          <div className="qmt-wave" role="group" aria-label="Waveform preview">
            {peaks.map((amp, i) => {
              const frac = (i + 0.5) / peaks.length;
              const startFrac = duration > 0 ? startSec / duration : 0;
              const endFrac = duration > 0 ? endSec / duration : 1;
              const inside = frac >= startFrac && frac <= endFrac;
              return (
                <button
                  key={i}
                  type="button"
                  className={`qmt-bar ${inside ? 'is-in' : 'is-out'}`}
                  style={{ height: `${Math.round(amp * 100)}%` }}
                  aria-label={`Seek ${(frac * duration).toFixed(1)}s`}
                  onClick={() => onSeekBar(i)}
                />
              );
            })}
          </div>
          <div className="qmt-sliders">
            <InlineSlider
              label="Start (s)"
              value={startSec}
              min={0}
              max={Math.max(0, endSec - trimStep)}
              step={trimStep}
              unit="s"
              onChange={(v) => setStartSec(Math.min(endSec - trimStep, Math.max(0, v)))}
            />
            <InlineSlider
              label="End (s)"
              value={endSec}
              min={Math.min(duration, startSec + trimStep)}
              max={duration}
              step={trimStep}
              unit="s"
              onChange={(v) => setEndSec(Math.max(startSec + trimStep, Math.min(duration, v)))}
            />
            <InlineSlider
              label="Volume (%)"
              value={volumePct}
              min={0}
              max={100}
              step={1}
              unit="%"
              onChange={(v) => setVolumePct(Math.round(v))}
            />
            <InlineSlider
              label="Fade (s)"
              value={safeFade}
              min={0}
              max={maxFade}
              step={0.1}
              unit="s"
              disabled={maxFade <= 0}
              onChange={(v) => setFadeSec(+Math.min(maxFade, Math.max(0, v)).toFixed(1))}
            />
          </div>
          {asset.kind === 'audio' ? (
            <div className="qmt-foot">
              <button
                type="button"
                className="qmt-save"
                disabled={!decoded || saving}
                data-tip={decoded ? 'Save trimmed audio as a new local WAV asset ($0)' : 'Local audio decoding unavailable for this file'}
                onClick={() => void onSaveWav()}
              >
                <Download size={13} />
                <span>{saving ? 'Saving…' : 'Save trimmed WAV'}</span>
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
