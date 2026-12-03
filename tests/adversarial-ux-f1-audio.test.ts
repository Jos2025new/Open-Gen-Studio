// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import './adversarial-ux-f1-helpers';
import { newSession, useStore } from '../src/store/store';
import * as A from '../src/engine/design/actions';
import { cropCanvas } from '../src/engine/design/canvasSize';
import { run } from '../src/engine/commands';
import { decodeWavPcm16, encodeWavPcm16, liveGainAt, trimAndFadePcm, trimAudioAssetToWav } from '../src/lib/audioTrim';
import { QuickMediaTrim } from '../src/components/assets/QuickMediaTrim';
import { assetBlobs } from './adversarial-ux-f1-helpers';

describe('UX-F1 audio regressions', () => {
    it('BUG-8 [HIGH]: designer.doc.crop silently clamps out-of-bounds rectangle (x >= doc.width, y >= doc.height) into a 1px sliver instead of rejecting invalid crop coordinates', async () => {
      const sid = newSession();
      const doc = A.newBlankDoc(sid, { label: 'OutBoundsCrop', width: 100, height: 100 });

      // Caller passes x=5000, y=5000 (completely outside the 100x100 document!)
      const res = await run(
        { cmd: 'designer.doc.crop', args: { x: 5000, y: 5000, width: 200, height: 200 }, on: { session: sid, doc: doc.id } },
        { caller: 'agent' },
      );

      // Expected: command fails with validation / bounds error because crop rect does not intersect document!
      // Actual: cropCanvas clamps x=99, y=99, w=1, h=1 and destroys the 100x100 document into a 1x1 pixel!
      expect(res.ok).toBe(false);
    });

    it('BUG-9 [MEDIUM]: studio.audio.trim_wav with startSec >= actual audio duration ignores startSec and fabricates a bogus 0.05s/0.1s 1-sample WAV at the end of the file instead of throwing', async () => {
      const sid = newSession();
      // Create a 1.0 second mono WAV @ 8000 Hz
      const pcm = new Float32Array(8000).fill(0.5);
      const wavBlob = encodeWavPcm16([pcm], 8000);
      const assetId = 'aud_short_1s';
      assetBlobs.set(assetId, wavBlob);
      useStore.setState((st) => ({
        assets: {
          ...st.assets,
          [assetId]: {
            id: assetId,
            kind: 'audio',
            mime: 'audio/wav',
            width: 0,
            height: 0,
            duration: 1.0,
            origin: 'upload',
            stored: true,
            favorite: false,
            createdAt: Date.now(),
            name: 'one-sec.wav',
            sessionId: sid,
          },
        },
      }));

      // Request trim from 50s to 60s on a 1.0s audio file!
      // In trimAudioAssetToWav:
      // clampedStart = Math.min(1.0, 50) = 1.0
      // clampedEnd = Math.max(1.05, Math.min(1.0, 60)) = 1.05 (> decoded.duration!)
      // trimAndFadePcm slices 1 single sample (totalSamples - 1 .. totalSamples), and returns { duration: 0.1 }!
      await expect(
        trimAudioAssetToWav({ assetId, startSec: 50, endSec: 60 }),
      ).rejects.toThrow();
    });

    it('BUG-10 [MEDIUM]: encodeWavPcm16 + decodeWavPcm16 / trimAndFadePcm with non-integer or extreme sampleRate / NaN in liveGainAt', () => {
      // 1) liveGainAt with NaN fadeSec or NaN volumePct returns NaN, crashing HTMLMediaElement.volume assignment (DOMException: IndexSizeError / TypeError: non-finite)!
      const gainNaN = liveGainAt(1.0, { startSec: 0, endSec: 5, volumePct: Number.NaN, fadeSec: 0.5 });
      expect(Number.isFinite(gainNaN)).toBe(true);

      // 2) encodeWavPcm16 with float sampleRate (e.g. 44100.5) writes truncated uint32 header while decodeWavPcm16 computes mismatched duration,
      // or empty 0-frame channel array produces a 44-byte WAV that decodeWavPcm16 refuses to decode (returns null)!
      const emptyWav = encodeWavPcm16([new Float32Array(0)], 44100);
      expect(emptyWav.size).toBe(44);
      // Symmetry check: a WAV encoded by encodeWavPcm16 with 1 sample and odd fadeSec > duration/2
      const oneSample = trimAndFadePcm([new Float32Array([0.8])], 8000, {
        startSec: 0,
        endSec: 1,
        volumePct: 100,
        fadeSec: 999,
      });
      expect(oneSample[0].length).toBe(1);
      expect(Number.isFinite(oneSample[0][0])).toBe(true);

      // Fractional trim boundaries must select the enclosing frames without losing the only sample.
      const edge = trimAndFadePcm([new Float32Array([0.1, 0.2, 0.3, 0.4])], 4, {
        startSec: 0.26, endSec: 0.51, volumePct: 100, fadeSec: 0,
      });
      expect(edge[0][0]).toBeCloseTo(0.2);
      expect(edge[0][1]).toBeCloseTo(0.3);

      // Tiny clips retain frame count at both low and common audio rates.
      for (const sampleRate of [8000, 44100]) {
        const samples = new Float32Array(Math.max(1, Math.round(sampleRate * 0.04))).fill(0.25);
        const trimmed = trimAndFadePcm([samples], sampleRate, {
          startSec: 0, endSec: 0.04, volumePct: 100, fadeSec: 0,
        });
        expect(trimmed[0]).toHaveLength(samples.length);
        expect(trimmed[0][0]).toBeCloseTo(0.25);
      }
    });

    it('BUG-11 [MEDIUM]: QuickMediaTrim crashes with TypeError when media.volume is assigned if startSec/endSec/duration encounters non-finite values or when startSec === endSec on ultra-short (<0.1s) audio', async () => {
      const sid = newSession();
      const assetId = 'aud_tiny';
      // 0.04s audio (e.g. short UI click SFX): +(0.04).toFixed(1) becomes 0.0!
      const tinyPcm = new Float32Array(320).fill(0.25); // 0.04s at 8000Hz
      assetBlobs.set(assetId, encodeWavPcm16([tinyPcm], 8000));
      useStore.setState((st) => ({
        assets: {
          ...st.assets,
          [assetId]: {
            id: assetId,
            kind: 'audio',
            mime: 'audio/wav',
            width: 0,
            height: 0,
            duration: 0.04,
            origin: 'upload',
            stored: true,
            favorite: false,
            createdAt: Date.now(),
            name: 'click-sfx.wav',
            sessionId: sid,
          },
        },
      }));

      const host = document.createElement('div');
      document.body.append(host);
      const root: Root = createRoot(host);
      try {
        await act(async () => {
          root.render(createElement(QuickMediaTrim, { assetId, defaultOpen: true }));
        });
        await act(async () => {
          await new Promise((r) => setTimeout(r, 20));
        });
        // Because +(0.04).toFixed(1) === 0, initialDur becomes 0!
        // Look at QuickMediaTrim.tsx:32: `asset?.duration && asset.duration > 0 ? +asset.duration.toFixed(1) : 10`
        // +0.04.toFixed(1) === 0! So duration=0, startSec=0, endSec=0 -> range reads "0.0s – 0.0s",
        // and clicking Save trimmed WAV exports with startSec=0, endSec=0!
        const rangeText = host.querySelector('.qmt-range')?.textContent;
        expect(rangeText).not.toBe('0.0s – 0.0s');
      } finally {
        act(() => root.unmount());
        host.remove();
      }
    });
});
