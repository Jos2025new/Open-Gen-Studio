// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('../src/engine/color/lcmsEngine', () => ({}));
vi.mock('../src/engine/color/proofEngine', () => ({}));

const blobStore = vi.hoisted(() => new Map<string, Blob>());

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async (id: string) => blobStore.get(id),
  putAssetBlob: async (id: string, blob: Blob) => {
    blobStore.set(id, blob);
    return `blob:mock/${id}`;
  },
  loadAssetUrl: async () => null,
  peekAssetUrl: () => undefined,
}));

vi.mock('../src/components/ui/Popover', async (original) => ({
  ...(await original<typeof import('../src/components/ui/Popover')>()),
  Popover: ({ open, children }: { open: boolean; children: import('react').ReactNode }) =>
    open ? createElement('div', { className: 'mock-popover' }, children) : null,
}));

import { ModeMenu } from '../src/components/composer/ModeMenu';
import { SendDirect } from '../src/components/composer/SendDirect';
import { VideoDirectorBar } from '../src/components/composer/VideoDirectorBar';
import { applyCameraMove, CAMERA_MOVES, detectCameraMove, primaryVideoImageRole } from '../src/components/composer/videoDirector';
import { openAudioInTranscribe, QuickMediaTrim } from '../src/components/assets/QuickMediaTrim';
import { commands as audioTrimCommands } from '../src/engine/audioTrim.commands';
import { editInComposer } from '../src/engine/actions';
import { buildDirectSpec } from '../src/engine/directModel';
import { supportsLastFrame } from '../src/engine/officialLimits';
import { ADAPTERS } from '../src/engine/providers/registry';
import {
  computeWaveformPeaks,
  decodeWavPcm16,
  encodeWavPcm16,
  fallbackWaveformPeaks,
  liveGainAt,
  trimAndFadePcm,
} from '../src/lib/audioTrim';
import { newSession, setComposer, useStore } from '../src/store/store';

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
  blobStore.clear();
  const st = useStore.getState();
  useStore.setState({
    assets: {
      img1: { id: 'img1', kind: 'image', mime: 'image/png', width: 512, height: 512, origin: 'upload', stored: true, favorite: false, createdAt: 100, name: 'frame-a.png', sessionId: st.activeSessionId },
      img2: { id: 'img2', kind: 'image', mime: 'image/png', width: 512, height: 512, origin: 'upload', stored: true, favorite: false, createdAt: 200, name: 'frame-b.png', sessionId: st.activeSessionId },
      aud1: { id: 'aud1', kind: 'audio', mime: 'audio/wav', width: 0, height: 0, duration: 2, origin: 'upload', stored: true, favorite: false, createdAt: 300, name: 'voice-take.wav', sessionId: st.activeSessionId },
      vid1: { id: 'vid1', kind: 'video', mime: 'video/mp4', width: 1280, height: 720, duration: 6, origin: 'generated', stored: true, favorite: false, createdAt: 400, name: 'clip-a.mp4', sessionId: st.activeSessionId },
    },
    composer: {
      ...st.composer,
      mode: 'video',
      text: '',
      attachments: [],
      videoLastFrame: null,
      videoCameraMove: null,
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
        'fal::refs-only-video': { ref: 'fal::refs-only-video', provider: 'fal', id: 'refs-only-video', name: 'Refs Video', kind: 'video', acceptsText: true, acceptsImage: true, tags: [] },
        'fal::keyframes-video': { ref: 'fal::keyframes-video', provider: 'fal', id: 'keyframes-video', name: 'Keyframes Video', kind: 'video', acceptsText: true, acceptsImage: true, tags: [] },
      },
      schemas: {
        ...st.catalog.schemas,
        'local::demo-video': { ref: 'local::demo-video', params: [], slots: { prompt: 'prompt', firstFrame: { key: 'first_frame', format: 'data-url' } }, source: 'catalog' },
        'fal::kling-v3-i2v': { ref: 'fal::kling-v3-i2v', params: [], slots: { prompt: 'prompt', firstFrame: { key: 'image_url', format: 'data-url' }, lastFrame: { key: 'tail_image_url', format: 'data-url' } }, source: 'catalog' },
        'fal::grok-imagine-video': { ref: 'fal::grok-imagine-video', params: [], slots: { prompt: 'prompt', firstFrame: { key: 'image_url', format: 'data-url' } }, source: 'catalog' },
        'fal::refs-only-video': { ref: 'fal::refs-only-video', params: [], slots: { prompt: 'prompt', images: { key: 'image_urls', max: 4, min: 0, multiple: true, format: 'data-url' } }, source: 'catalog' },
        'fal::keyframes-video': { ref: 'fal::keyframes-video', params: [], slots: { prompt: 'prompt', keyframes: { key: 'keyframes', max: 4, min: 1, imageKey: 'image', indexKey: 'index', fps: 24 } }, source: 'catalog' },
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

describe('VideoDirectorBar (honest slot labels, camera moves, payload & videoLastFrame lifecycle)', () => {
  it('preserves video choices across mode changes while isolating audio inputs', () => {
    setComposer({
      text: 'A moving scene',
      attachments: ['img1', 'img2', 'vid1', 'aud1'],
      times: { img1: 0.5 },
      trims: { vid1: [0.25, 1.5] },
      videoLastFrame: 'img2',
      videoCameraMove: 'orbit',
    });
    const el = mount(createElement(ModeMenu));
    const choose = (label: string) => {
      act(() => el.querySelector<HTMLButtonElement>('.mode-btn')!.click());
      const button = [...el.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')].find((item) => item.querySelector('.menu-label')?.textContent === label)!;
      act(() => button.click());
    };
    choose('Audio');
    const audio = buildDirectSpec('audio', useStore.getState().activeSessionId);
    expect(audio.prompt).toBe('A moving scene');
    expect(audio.inputs?.refs).toEqual(['aud1']);
    expect(audio.inputs?.firstFrame).toBeUndefined();
    expect(audio.inputs?.lastFrame).toBeUndefined();
    expect(audio.inputs?.times).toBeUndefined();
    expect(audio.inputs?.trims).toBeUndefined();
    choose('Video');
    const composer = useStore.getState().composer;
    expect(composer.attachments).toEqual(['img1', 'img2', 'vid1', 'aud1']);
    expect(composer.videoLastFrame).toBe('img2');
    expect(composer.videoCameraMove).toBe('orbit');
    const video = buildDirectSpec('video', useStore.getState().activeSessionId);
    expect(video.prompt).toContain('[Camera:');
    expect(video.inputs?.times).toEqual({ img1: 0.5 });
    expect(video.inputs?.trims).toEqual({ vid1: [0.25, 1.5] });
  });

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

  it('shows honest primary slot label (First frame / Start keyframe / Reference image) according to model schema', () => {
    expect(primaryVideoImageRole({ prompt: 'prompt', firstFrame: { key: 'image_url', format: 'data-url' } }).label).toBe('First frame');
    expect(primaryVideoImageRole({ prompt: 'prompt', keyframes: { key: 'keyframes', max: 4, min: 1, imageKey: 'image', indexKey: 'index', fps: 24 } }).label).toBe('Start keyframe');
    expect(primaryVideoImageRole({ prompt: 'prompt', images: { key: 'image_urls', max: 4, min: 0, multiple: true, format: 'data-url' } }).label).toBe('Reference image');
    expect(primaryVideoImageRole({ prompt: 'prompt', firstFrame: { key: 'image_url', format: 'data-url' }, images: { key: 'image_urls', max: 4, min: 0, multiple: true, format: 'data-url' }, frameRules: { refsWithFirst: false } }, true).label).toBe('Reference image');

    const el = mount(createElement(VideoDirectorBar));
    expect(el.querySelector('button[aria-label="First frame"]')).toBeTruthy();

    act(() => {
      useStore.setState((s) => ({
        composer: { ...s.composer, video: { ...s.composer.video, modelRef: 'fal::keyframes-video' } },
      }));
    });
    expect(el.querySelector('button[aria-label="Start keyframe"]')).toBeTruthy();

    act(() => {
      useStore.setState((s) => ({
        composer: { ...s.composer, video: { ...s.composer.video, modelRef: 'fal::refs-only-video' } },
      }));
    });
    expect(el.querySelector('button[aria-label="Reference image"]')).toBeTruthy();
  });

  it('disables Last frame when unsupported, wires simulated provider payloads for 3 model shapes, and enforces videoLastFrame lifecycle', async () => {
    expect(supportsLastFrame(useStore.getState().catalog.schemas['fal::grok-imagine-video'], useStore.getState().catalog.models['fal::grok-imagine-video'])).toBe(false);
    expect(supportsLastFrame(useStore.getState().catalog.schemas['fal::kling-v3-i2v'], useStore.getState().catalog.models['fal::kling-v3-i2v'])).toBe(true);

    const el = mount(createElement(VideoDirectorBar));
    const camToggle = el.querySelector<HTMLButtonElement>('.vd-camera-toggle')!;
    expect(camToggle.getAttribute('aria-expanded')).toBe('false');
    expect(el.querySelectorAll('.vd-chip')).toHaveLength(0);
    act(() => camToggle.click());
    expect(camToggle.getAttribute('aria-expanded')).toBe('true');
    expect(el.querySelectorAll('.vd-chip')).toHaveLength(CAMERA_MOVES.length);
    const lastBtn = el.querySelector<HTMLButtonElement>('button[aria-label="Last frame"]')!;
    expect(lastBtn.disabled).toBe(true);
    expect(lastBtn.getAttribute('data-tip')).toContain('does not support a Last frame slot');

    act(() => { useStore.setState((s) => ({ composer: { ...s.composer, text: 'Mountain sunrise' } })); });
    const orbitChip = [...el.querySelectorAll<HTMLButtonElement>('.vd-chip')].find((b) => b.textContent === 'Orbit')!;
    act(() => orbitChip.click());
    expect(el.querySelector('.vd-camera-badge')?.textContent).toBe('Orbit');
    expect(useStore.getState().composer.text).toContain('Mountain sunrise');
    expect(useStore.getState().composer.text).toBe('Mountain sunrise');
    expect(useStore.getState().composer.videoCameraMove).toBe('orbit');
    expect(buildDirectSpec('video', useStore.getState().activeSessionId).prompt).toContain(CAMERA_MOVES.find((m) => m.id === 'orbit')!.directive);
    expect(buildDirectSpec('audio', useStore.getState().activeSessionId).prompt).toBe('Mountain sunrise');

    // (a) Model with firstFrame + lastFrame
    act(() => {
      useStore.setState((s) => ({
        composer: { ...s.composer, video: { ...s.composer.video, modelRef: 'fal::kling-v3-i2v' } },
      }));
    });
    expect(el.querySelector<HTMLButtonElement>('button[aria-label="Last frame"]')!.disabled).toBe(false);

    act(() => el.querySelector<HTMLButtonElement>('button[aria-label="First frame"]')!.click());
    act(() => el.querySelector<HTMLButtonElement>('button[aria-label="frame-a.png"]')!.click());
    act(() => el.querySelector<HTMLButtonElement>('button[aria-label="Last frame"]')!.click());
    act(() => el.querySelector<HTMLButtonElement>('button[aria-label="frame-b.png"]')!.click());

    const sid = useStore.getState().activeSessionId;
    const mediaEnc = {
      image: (m: { assetId?: string }) => `data:image/png;mock,${m.assetId ?? 'img'}`,
      video: (m: { assetId?: string }) => `data:video/mp4;mock,${m.assetId ?? 'vid'}`,
      audio: (m: { assetId?: string }) => `data:audio/wav;mock,${m.assetId ?? 'aud'}`,
    };
    const fakeMedia = (assetId: string) => ({ assetId, blob: new Blob(['x']), mime: 'image/png', width: 512, height: 512 });

    const specBoth = buildDirectSpec('video', sid);
    expect(specBoth.inputs?.firstFrame).toBe('img1');
    expect(specBoth.inputs?.lastFrame).toBe('img2');
    expect(specBoth.prompt).toContain('[Camera: Slow 360-degree camera orbit around subject]');
    const reqBoth = ADAPTERS.fal.buildRequest!(
      {
        kind: 'video',
        count: 1,
        model: useStore.getState().catalog.models['fal::kling-v3-i2v'],
        schema: useStore.getState().catalog.schemas['fal::kling-v3-i2v'],
        prompt: specBoth.prompt,
        settings: specBoth.settings,
        refs: [],
        firstFrame: fakeMedia('img1'),
        lastFrame: fakeMedia('img2'),
      },
      mediaEnc,
    );
    expect(reqBoth.body.image_url).toBe('data:image/png;mock,img1');
    expect(reqBoth.body.tail_image_url).toBe('data:image/png;mock,img2');
    expect(String(reqBoth.body.prompt)).toContain('[Camera:');

    // (b) Model with only firstFrame (no lastFrame)
    act(() => {
      useStore.setState((s) => ({
        composer: { ...s.composer, video: { ...s.composer.video, modelRef: 'fal::grok-imagine-video' } },
      }));
    });
    const specFirstOnly = buildDirectSpec('video', sid);
    expect(specFirstOnly.inputs?.firstFrame).toBe('img1');
    expect(specFirstOnly.inputs?.lastFrame).toBeUndefined();
    const reqFirstOnly = ADAPTERS.fal.buildRequest!(
      {
        kind: 'video',
        count: 1,
        model: useStore.getState().catalog.models['fal::grok-imagine-video'],
        schema: useStore.getState().catalog.schemas['fal::grok-imagine-video'],
        prompt: specFirstOnly.prompt,
        settings: specFirstOnly.settings,
        refs: [],
        firstFrame: fakeMedia('img1'),
      },
      mediaEnc,
    );
    expect(reqFirstOnly.body.image_url).toBe('data:image/png;mock,img1');
    expect(reqFirstOnly.body.tail_image_url).toBeUndefined();

    // (c) Model with only refs (no firstFrame, no lastFrame)
    act(() => {
      useStore.setState((s) => ({
        composer: { ...s.composer, video: { ...s.composer.video, modelRef: 'fal::refs-only-video' } },
      }));
    });
    const specRefsOnly = buildDirectSpec('video', sid);
    expect(specRefsOnly.inputs?.firstFrame).toBeUndefined();
    expect(specRefsOnly.inputs?.lastFrame).toBeUndefined();
    expect(specRefsOnly.inputs?.refs).toEqual(['img1']);
    const reqRefsOnly = ADAPTERS.fal.buildRequest!(
      {
        kind: 'video',
        count: 1,
        model: useStore.getState().catalog.models['fal::refs-only-video'],
        schema: useStore.getState().catalog.schemas['fal::refs-only-video'],
        prompt: specRefsOnly.prompt,
        settings: specRefsOnly.settings,
        refs: [fakeMedia('img1')],
      },
      mediaEnc,
    );
    expect(reqRefsOnly.body.image_urls).toEqual(['data:image/png;mock,img1']);
    expect(reqRefsOnly.body.image_url).toBeUndefined();

    // Lifecycle: direct retry preserves videoLastFrame; newSession / editing a gen without lastFrame clears it
    setComposer({ editing: null });
    expect(useStore.getState().composer.videoLastFrame).toBe('img2');

    newSession();
    expect(useStore.getState().composer.videoLastFrame).toBeNull();

    setComposer({ videoLastFrame: 'img2' });
    useStore.setState((s) => ({
      generations: {
        ...s.generations,
        gNoLast: {
          id: 'gNoLast',
          sessionId: s.activeSessionId,
          kind: 'video',
          status: 'done',
          prompt: 'Old clip',
          modelRef: 'local::demo-video',
          modelName: 'Demo Video',
          provider: 'local',
          estimate: { usd: 0, approximate: false },
          settings: { count: 1, advanced: {} },
          inputs: { refs: [], firstFrame: 'img1' },
          assetIds: ['vid1'],
          origin: 'composer',
          createdAt: 1,
        },
      },
    }));
    await editInComposer('gNoLast');
    expect(useStore.getState().composer.videoLastFrame).toBeNull();
  });
});

describe('QuickMediaTrim, Preview range (video), volume restore, WAV persistence & ADR 0030 command', () => {
  it('computes waveform peaks, trims/fades PCM, and encodes/decodes valid 16-bit PCM WAV', async () => {
    const sampleRate = 8000;
    const raw = new Float32Array(sampleRate * 2); // 2 seconds
    for (let i = 0; i < raw.length; i++) raw[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate);

    const peaks = computeWaveformPeaks(raw, 32);
    expect(peaks).toHaveLength(32);
    expect(Math.max(...peaks)).toBeCloseTo(1, 2);
    expect(fallbackWaveformPeaks('aud1', 24)).toHaveLength(24);

    const trimmed = trimAndFadePcm([raw], sampleRate, { startSec: 0.5, endSec: 1.5, volumePct: 50, fadeSec: 0.1 });
    expect(trimmed[0].length).toBe(sampleRate);
    expect(Math.abs(trimmed[0][0])).toBe(0);
    expect(Math.abs(trimmed[0][trimmed[0].length - 1])).toBe(0);
    expect(liveGainAt(0.5, { startSec: 0.5, endSec: 1.5, volumePct: 80, fadeSec: 0.2 })).toBeCloseTo(0, 3);
    expect(liveGainAt(1.0, { startSec: 0.5, endSec: 1.5, volumePct: 80, fadeSec: 0.2 })).toBeCloseTo(0.8, 3);

    const wav = encodeWavPcm16(trimmed, sampleRate);
    expect(wav.type).toBe('audio/wav');
    expect(wav.size).toBe(44 + sampleRate * 2);
    const buf = await wav.arrayBuffer();
    const bytes = new Uint8Array(buf);
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...bytes.slice(8, 12))).toBe('WAVE');
    expect(String.fromCharCode(...bytes.slice(36, 40))).toBe('data');

    const decoded = decodeWavPcm16(buf);
    expect(decoded).not.toBeNull();
    expect(decoded!.sampleRate).toBe(sampleRate);
    expect(decoded!.duration).toBeCloseTo(1.0, 2);
  });

  it('executes ADR 0030 studio.audio.trim_wav and persists readable RIFF/WAVE bytes in blob store without overwriting original', async () => {
    const sampleRate = 8000;
    const raw = new Float32Array(sampleRate * 2);
    for (let i = 0; i < raw.length; i++) raw[i] = Math.sin((2 * Math.PI * 220 * i) / sampleRate);
    blobStore.set('aud1', encodeWavPcm16([raw], sampleRate));

    const cmd = audioTrimCommands.find((c) => c.id === 'studio.audio.trim_wav')!;
    expect(cmd).toBeTruthy();
    const result = (await cmd.run(
      { caller: 'user', on: { session: useStore.getState().activeSessionId } } as never,
      { assetId: 'aud1', startSec: 0.5, endSec: 1.5, volumePct: 80, fadeSec: 0.1 },
    )) as { assetId: string; duration: number; mime: string };

    expect(result.assetId).not.toBe('aud1');
    expect(result.mime).toBe('audio/wav');
    expect(result.duration).toBeCloseTo(1.0, 2);
    // Original asset remains untouched in store and blob store
    expect(useStore.getState().assets.aud1).toBeTruthy();
    expect(useStore.getState().assets[result.assetId]?.mime).toBe('audio/wav');

    // Re-read saved WAV bytes from blobDb and verify RIFF/WAVE header + trimmed duration
    const savedBlob = blobStore.get(result.assetId);
    expect(savedBlob).toBeTruthy();
    const savedBuf = await savedBlob!.arrayBuffer();
    const header = new Uint8Array(savedBuf);
    expect(String.fromCharCode(...header.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...header.slice(8, 12))).toBe('WAVE');
    const reopened = decodeWavPcm16(savedBuf);
    expect(reopened).not.toBeNull();
    expect(reopened!.duration).toBeCloseTo(1.0, 2);
  });

  it('renders QuickMediaTrim for audio, Preview range for video, restores volume on close, and bridges audio to Transcribe', () => {
    // Prepare a real <audio> element inside .lb-stage to test live volume + restore on close
    const stage = document.createElement('div');
    stage.className = 'lb-stage';
    const audioEl = document.createElement('audio');
    audioEl.volume = 1;
    stage.append(audioEl);
    document.body.append(stage);

    try {
      const el = mount(createElement(QuickMediaTrim, { assetId: 'aud1', defaultOpen: true }));
      expect(el.querySelector('section[aria-label="Quick Trim"]')).toBeTruthy();
      expect(el.querySelectorAll('.qmt-bar')).toHaveLength(48);
      expect(el.querySelector('input[aria-label="Start (s)"]')).toBeTruthy();
      expect(el.querySelector('input[aria-label="End (s)"]')).toBeTruthy();
      expect(el.querySelector('input[aria-label="Volume (%)"]')).toBeTruthy();
      expect(el.querySelector('input[aria-label="Fade (s)"]')).toBeTruthy();
      expect(el.querySelector('.qmt-save')?.textContent).toContain('Save trimmed WAV');

      // Lower volume via media element simulation, then close QuickMediaTrim -> volume restores to 1
      audioEl.volume = 0.35;
      act(() => el.querySelector<HTMLButtonElement>('.qmt-toggle')!.click());
      expect(audioEl.volume).toBe(1);

      const beforeGens = Object.keys(useStore.getState().generations).length;
      const transcribeBtn = el.querySelector<HTMLButtonElement>('button[aria-label="Transcribe"]')!;
      expect(transcribeBtn).toBeTruthy();
      act(() => transcribeBtn.click());

      const ui = useStore.getState().ui;
      expect(ui.space).toBe('tools');
      expect(ui.toolOp).toBe('transcribe');
      expect(ui.toolAsset).toBe('aud1');
      expect(ui.lightbox).toBeNull();
      expect(Object.keys(useStore.getState().generations).length).toBe(beforeGens);

      openAudioInTranscribe('img1');
      expect(useStore.getState().ui.toolAsset).toBe('aud1');

      // Video asset: honest "Preview range" label, no Save trimmed WAV, no Transcribe
      act(() => root!.render(createElement(QuickMediaTrim, { assetId: 'vid1', defaultOpen: true })));
      expect(el.querySelector('section[aria-label="Preview range"]')).toBeTruthy();
      expect(el.querySelector('.qmt-toggle')?.textContent).toContain('Preview range');
      expect(el.querySelector('.qmt-save')).toBeNull();
      expect(el.querySelector('button[aria-label="Transcribe"]')).toBeNull();
    } finally {
      stage.remove();
    }
  });
});
