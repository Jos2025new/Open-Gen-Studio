// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('../src/engine/color/lcmsEngine', () => ({}));
vi.mock('../src/engine/color/proofEngine', () => ({}));

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => 'blob:mock',
  loadAssetUrl: async () => null,
  peekAssetUrl: () => undefined,
}));

vi.mock('../src/components/ui/Popover', async (original) => ({
  ...(await original<typeof import('../src/components/ui/Popover')>()),
  Popover: ({ open, children }: { open: boolean; children: import('react').ReactNode }) =>
    open ? createElement('div', { className: 'mock-popover' }, children) : null,
}));

import { SendDirect } from '../src/components/composer/SendDirect';
import { VideoDirectorBar } from '../src/components/composer/VideoDirectorBar';
import { applyCameraMove, CAMERA_MOVES, detectCameraMove } from '../src/components/composer/videoDirector';
import { openAudioInTranscribe, QuickMediaTrim } from '../src/components/assets/QuickMediaTrim';
import { buildDirectSpec } from '../src/engine/directModel';
import { supportsLastFrame } from '../src/engine/officialLimits';
import {
  computeWaveformPeaks,
  encodeWavPcm16,
  fallbackWaveformPeaks,
  liveGainAt,
  trimAndFadePcm,
} from '../src/lib/audioTrim';
import { useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(node: import('react').ReactElement) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}

beforeEach(() => {
  const st = useStore.getState();
  useStore.setState({
    assets: {
      img1: { id: 'img1', kind: 'image', mime: 'image/png', width: 512, height: 512, origin: 'upload', stored: true, favorite: false, createdAt: 100, name: 'frame-a.png', sessionId: st.activeSessionId },
      img2: { id: 'img2', kind: 'image', mime: 'image/png', width: 512, height: 512, origin: 'upload', stored: true, favorite: false, createdAt: 200, name: 'frame-b.png', sessionId: st.activeSessionId },
      aud1: { id: 'aud1', kind: 'audio', mime: 'audio/mpeg', width: 0, height: 0, duration: 12, origin: 'upload', stored: true, favorite: false, createdAt: 300, name: 'voice-take.mp3', sessionId: st.activeSessionId },
    },
    composer: {
      ...st.composer,
      mode: 'video',
      text: '',
      attachments: [],
      videoLastFrame: null,
      audio: { ...st.composer.audio, modelRef: '' },
      video: { ...st.composer.video, modelRef: 'local::demo-video' },
    },
    catalog: {
      ...st.catalog,
      models: {
        ...st.catalog.models,
        'local::demo-video': { ref: 'local::demo-video', provider: 'local', id: 'demo-video', name: 'Demo Video', kind: 'video', acceptsText: true, acceptsImage: true, tags: [] },
        'fal::kling-v3-i2v': { ref: 'fal::kling-v3-i2v', provider: 'fal', id: 'kling-v3-i2v', name: 'Kling V3 Omni', kind: 'video', acceptsText: true, acceptsImage: true, tags: [] },
        'fal::grok-imagine-video': { ref: 'fal::grok-imagine-video', provider: 'fal', id: 'grok-imagine-video', name: 'Grok Imagine Video', kind: 'video', acceptsText: true, acceptsImage: true, tags: [] },
      },
      schemas: {
        ...st.catalog.schemas,
        'local::demo-video': { ref: 'local::demo-video', params: [], slots: { prompt: 'prompt', firstFrame: { key: 'first_frame', format: 'data-url' } }, source: 'catalog' },
        'fal::kling-v3-i2v': { ref: 'fal::kling-v3-i2v', params: [], slots: { prompt: 'prompt', firstFrame: { key: 'image_url', format: 'data-url' }, lastFrame: { key: 'tail_image_url', format: 'data-url' } }, source: 'catalog' },
        'fal::grok-imagine-video': { ref: 'fal::grok-imagine-video', params: [], slots: { prompt: 'prompt', firstFrame: { key: 'image_url', format: 'data-url' } }, source: 'catalog' },
      },
    },
  });
});

afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  host = null;
});

describe('SendDirect blocked state', () => {
  it('marks Generate button as blocked/disabled when audio has no connected model and CSS overrides lime accent', () => {
    const el = mount(createElement(SendDirect, { kind: 'audio' }));
    const btn = el.querySelector<HTMLButtonElement>('.send-btn.is-generate')!;
    expect(btn).toBeTruthy();
    expect(btn.classList.contains('is-blocked')).toBe(true);
    expect(btn.getAttribute('aria-disabled')).toBe('true');
    expect(btn.getAttribute('data-blocked')).toBe('true');

    const css = readFileSync(join(process.cwd(), 'src/styles/media-quick.css'), 'utf8');
    expect(css).toContain('.send-btn.is-blocked');
    expect(css).toContain('var(--surface-3)');
    expect(css).toContain('var(--text-3)');
  });
});

describe('VideoDirectorBar (camera moves + First/Last frames)', () => {
  it('adds, switches, and toggles off camera directives cleanly without clobbering user text', () => {
    const base = 'Neon rain over Tokyo alley';
    const withDolly = applyCameraMove(base, 'dolly-in');
    expect(withDolly).toContain(base);
    expect(detectCameraMove(withDolly)).toBe('dolly-in');

    const withOrbit = applyCameraMove(withDolly, 'orbit');
    expect(withOrbit).toContain(base);
    expect(withOrbit).not.toContain('dolly in');
    expect(detectCameraMove(withOrbit)).toBe('orbit');

    const toggledOff = applyCameraMove(withOrbit, 'orbit');
    expect(toggledOff).toBe(base);
    expect(detectCameraMove(toggledOff)).toBeNull();
  });

  it('disables Last frame when model does not support it, and enables + wires it when supported', () => {
    expect(supportsLastFrame(useStore.getState().catalog.schemas['fal::grok-imagine-video'], useStore.getState().catalog.models['fal::grok-imagine-video'])).toBe(false);
    expect(supportsLastFrame(useStore.getState().catalog.schemas['fal::kling-v3-i2v'], useStore.getState().catalog.models['fal::kling-v3-i2v'])).toBe(true);

    const el = mount(createElement(VideoDirectorBar));
    expect(el.querySelectorAll('.vd-chip')).toHaveLength(CAMERA_MOVES.length);
    const lastBtn = el.querySelector<HTMLButtonElement>('button[aria-label="Last frame"]')!;
    expect(lastBtn.disabled).toBe(true);
    expect(lastBtn.getAttribute('data-tip')).toContain('does not support a Last frame slot');

    // Click camera chip and verify reversible prompt update
    act(() => { useStore.setState((s) => ({ composer: { ...s.composer, text: 'Mountain sunrise' } })); });
    const orbitChip = [...el.querySelectorAll<HTMLButtonElement>('.vd-chip')].find((b) => b.textContent === 'Orbit')!;
    act(() => orbitChip.click());
    expect(useStore.getState().composer.text).toContain('Mountain sunrise');
    expect(detectCameraMove(useStore.getState().composer.text)).toBe('orbit');

    // Switch to Kling V3 Omni which supports lastFrame
    act(() => {
      useStore.setState((s) => ({
        composer: { ...s.composer, video: { ...s.composer.video, modelRef: 'fal::kling-v3-i2v' } },
      }));
    });
    expect(el.querySelector<HTMLButtonElement>('button[aria-label="Last frame"]')!.disabled).toBe(false);

    // Pick First frame and Last frame via UI popover
    act(() => el.querySelector<HTMLButtonElement>('button[aria-label="First frame"]')!.click());
    act(() => el.querySelector<HTMLButtonElement>('button[aria-label="frame-a.png"]')!.click());
    expect(useStore.getState().composer.attachments[0]).toBe('img1');

    act(() => el.querySelector<HTMLButtonElement>('button[aria-label="Last frame"]')!.click());
    act(() => el.querySelector<HTMLButtonElement>('button[aria-label="frame-b.png"]')!.click());
    expect(useStore.getState().composer.videoLastFrame).toBe('img2');

    const spec = buildDirectSpec('video', useStore.getState().activeSessionId);
    expect(spec.inputs?.firstFrame).toBe('img1');
    expect(spec.inputs?.lastFrame).toBe('img2');
  });
});

describe('QuickMediaTrim & local WAV encoder + Transcribe bridge', () => {
  it('computes waveform peaks, trims/fades PCM, and encodes valid 16-bit PCM WAV', async () => {
    const sampleRate = 8000;
    const raw = new Float32Array(sampleRate * 2); // 2 seconds
    for (let i = 0; i < raw.length; i++) raw[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate);

    const peaks = computeWaveformPeaks(raw, 32);
    expect(peaks).toHaveLength(32);
    expect(Math.max(...peaks)).toBeCloseTo(1, 2);
    expect(fallbackWaveformPeaks('aud1', 24)).toHaveLength(24);

    const trimmed = trimAndFadePcm([raw], sampleRate, { startSec: 0.5, endSec: 1.5, volumePct: 50, fadeSec: 0.1 });
    expect(trimmed[0].length).toBe(sampleRate);
    expect(Math.abs(trimmed[0][0])).toBe(0); // fade-in starts at 0
    expect(Math.abs(trimmed[0][trimmed[0].length - 1])).toBe(0); // fade-out ends at 0
    expect(liveGainAt(0.5, { startSec: 0.5, endSec: 1.5, volumePct: 80, fadeSec: 0.2 })).toBeCloseTo(0, 3);
    expect(liveGainAt(1.0, { startSec: 0.5, endSec: 1.5, volumePct: 80, fadeSec: 0.2 })).toBeCloseTo(0.8, 3);

    const wav = encodeWavPcm16(trimmed, sampleRate);
    expect(wav.type).toBe('audio/wav');
    expect(wav.size).toBe(44 + sampleRate * 2);
    const bytes = new Uint8Array(await wav.arrayBuffer());
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...bytes.slice(8, 12))).toBe('WAVE');
    expect(String.fromCharCode(...bytes.slice(36, 40))).toBe('data');
  });

  it('renders QuickMediaTrim with InlineSlider controls and bridges audio to Tools -> Transcribe without auto-sending', () => {
    const el = mount(createElement(QuickMediaTrim, { assetId: 'aud1', defaultOpen: true }));
    expect(el.querySelectorAll('.qmt-bar')).toHaveLength(48);
    expect(el.querySelector('input[aria-label="Start (s)"]')).toBeTruthy();
    expect(el.querySelector('input[aria-label="End (s)"]')).toBeTruthy();
    expect(el.querySelector('input[aria-label="Volume (%)"]')).toBeTruthy();
    expect(el.querySelector('input[aria-label="Fade (s)"]')).toBeTruthy();
    expect(el.querySelector('.qmt-save')?.textContent).toContain('Save trimmed WAV');

    const beforeGens = Object.keys(useStore.getState().generations).length;
    const transcribeBtn = el.querySelector<HTMLButtonElement>('button[aria-label="Transcribe"]')!;
    expect(transcribeBtn).toBeTruthy();
    act(() => transcribeBtn.click());

    const ui = useStore.getState().ui;
    expect(ui.space).toBe('tools');
    expect(ui.toolOp).toBe('transcribe');
    expect(ui.toolAsset).toBe('aud1');
    expect(ui.lightbox).toBeNull();
    // Never auto-sends a paid generation
    expect(Object.keys(useStore.getState().generations).length).toBe(beforeGens);

    // Direct helper ignores non-audio assets
    useStore.setState((s) => ({ ui: { ...s.ui, toolAsset: undefined } }));
    openAudioInTranscribe('img1');
    expect(useStore.getState().ui.toolAsset).toBeUndefined();
  });
});
