// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('../src/engine/color/lcmsEngine', () => ({}));
vi.mock('../src/engine/color/proofEngine', () => ({}));

const runAssetOpMock = vi.hoisted(() => vi.fn());

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
  loadAssetUrl: async () => null,
  peekAssetUrl: () => undefined,
}));

vi.mock('../src/engine/actions', async (original) => ({
  ...(await original<typeof import('../src/engine/actions')>()),
  runAssetOp: runAssetOpMock,
}));

import { VideoDirectorBar } from '../src/components/composer/VideoDirectorBar';
import { useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount() {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(createElement(VideoDirectorBar)));
  return host;
}

beforeEach(() => {
  runAssetOpMock.mockReset();
  const st = useStore.getState();
  const sid = st.activeSessionId;
  useStore.setState({
    assets: {
      img1: { id: 'img1', kind: 'image', mime: 'image/png', width: 512, height: 512, origin: 'upload', stored: true, favorite: false, createdAt: 100, name: 'frame-a.png', sessionId: sid },
      img2: { id: 'img2', kind: 'image', mime: 'image/png', width: 512, height: 512, origin: 'upload', stored: true, favorite: false, createdAt: 200, name: 'frame-b.png', sessionId: sid },
      aud1: { id: 'aud1', kind: 'audio', mime: 'audio/wav', width: 0, height: 0, duration: 2, origin: 'upload', stored: true, favorite: false, createdAt: 300, name: 'voice.wav', sessionId: sid },
    },
    composer: {
      ...st.composer,
      mode: 'video',
      text: '',
      attachments: [],
      videoLastFrame: null,
      videoCameraMove: null,
      video: { ...st.composer.video, modelRef: 'fal::kling-v3-i2v' },
    },
    catalog: {
      ...st.catalog,
      models: {
        ...st.catalog.models,
        'fal::kling-v3-i2v': { ref: 'fal::kling-v3-i2v', provider: 'fal', id: 'kling-v3-i2v', name: 'Kling V3', kind: 'video', acceptsText: true, acceptsImage: true, tags: [] },
        'fal::grok-no-last': { ref: 'fal::grok-no-last', provider: 'fal', id: 'grok-no-last', name: 'Grok', kind: 'video', acceptsText: true, acceptsImage: true, tags: [] },
      },
      schemas: {
        ...st.catalog.schemas,
        'fal::kling-v3-i2v': {
          ref: 'fal::kling-v3-i2v',
          source: 'catalog',
          params: [],
          slots: {
            prompt: 'prompt',
            firstFrame: { key: 'image_url', format: 'data-url' },
            lastFrame: { key: 'tail_image_url', format: 'data-url' },
          },
        },
        'fal::grok-no-last': {
          ref: 'fal::grok-no-last',
          source: 'catalog',
          params: [],
          slots: {
            prompt: 'prompt',
            firstFrame: { key: 'image_url', format: 'data-url' },
          },
        },
      },
    },
  });
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

describe('VideoDirectorBar Swap & Extract last frame (QW4)', () => {
  it('shows Swap only when canLastFrame and both first and last frames exist, and swaps IDs in 1 click', () => {
    const el = mount();
    const swapBtn = () => el.querySelector<HTMLButtonElement>('button[aria-label="Swap first and last frames"]');
    expect(swapBtn()).toBeNull();

    // Only first frame -> no Swap
    act(() => useStore.setState((s) => ({ composer: { ...s.composer, attachments: ['aud1', 'img1'], videoLastFrame: null } })));
    expect(swapBtn()).toBeNull();

    // Only last frame -> no Swap
    act(() => useStore.setState((s) => ({ composer: { ...s.composer, attachments: [], videoLastFrame: 'img2' } })));
    expect(swapBtn()).toBeNull();

    // Both frames, model does NOT support lastFrame -> no Swap
    act(() => useStore.setState((s) => ({ composer: { ...s.composer, attachments: ['img1'], videoLastFrame: 'img2', video: { ...s.composer.video, modelRef: 'fal::grok-no-last' } } })));
    expect(swapBtn()).toBeNull();

    // Both frames + canLastFrame -> Swap visible centered between the two frame slots inside .vd-frames, and swaps in 1 click
    act(() => useStore.setState((s) => ({ composer: { ...s.composer, attachments: ['aud1', 'img1'], videoLastFrame: 'img2', video: { ...s.composer.video, modelRef: 'fal::kling-v3-i2v' } } })));
    const btn = swapBtn();
    expect(btn).not.toBeNull();
    const frameChildren = [...el.querySelector('.vd-frames')!.children];
    expect(frameChildren.map((c) => c.className.split(' ')[0])).toEqual(['vd-slot', 'vd-swap-btn', 'vd-slot']);
    expect(el.querySelector('.vd-slot')?.firstElementChild?.className).toBe('vd-slot-label');
    act(() => btn!.click());
    expect(useStore.getState().composer.attachments).toEqual(['aud1', 'img2']);
    expect(useStore.getState().composer.videoLastFrame).toBe('img1');

    // Clicking again restores original order
    act(() => swapBtn()!.click());
    expect(useStore.getState().composer.attachments).toEqual(['aud1', 'img1']);
    expect(useStore.getState().composer.videoLastFrame).toBe('img2');
  });

  it('shows Extract last frame ($0) when a session video exists, calls local extract_frame, and populates First or Last frame', async () => {
    const el = mount();
    const extractBtn = () => el.querySelector<HTMLButtonElement>('button[aria-label="Extract last frame"]');
    expect(extractBtn()).toBeNull();

    const sid = useStore.getState().activeSessionId;
    act(() => {
      useStore.setState((s) => ({
        assets: {
          ...s.assets,
          vid1: { id: 'vid1', kind: 'video', mime: 'video/mp4', width: 1280, height: 720, duration: 5, origin: 'generated', stored: true, favorite: false, createdAt: 500, name: 'clip.mp4', sessionId: sid },
        },
      }));
    });
    expect(extractBtn()).not.toBeNull();
    expect(extractBtn()!.textContent).toContain('$0');

    runAssetOpMock.mockImplementationOnce(async () => {
      useStore.setState((s) => ({
        assets: {
          ...s.assets,
          frame9: { id: 'frame9', kind: 'image', mime: 'image/png', width: 1280, height: 720, origin: 'frame', stored: true, favorite: false, createdAt: 600, name: 'last.png', sessionId: sid },
        },
      }));
      return ['frame9'];
    });

    await act(async () => {
      extractBtn()!.click();
    });
    expect(runAssetOpMock).toHaveBeenCalledWith('vid1', 'extract_frame', { which: 'last' });
    expect(useStore.getState().composer.attachments).toContain('frame9');
  });

  it('ignores extract_frame result if session changes or component unmounts, and shows toast on rejection', async () => {
    const el = mount();
    const sid = useStore.getState().activeSessionId;
    act(() => {
      useStore.setState((s) => ({
        assets: {
          ...s.assets,
          vid1: { id: 'vid1', kind: 'video', mime: 'video/mp4', width: 1280, height: 720, duration: 5, origin: 'generated', stored: true, favorite: false, createdAt: 500, name: 'clip.mp4', sessionId: sid },
        },
      }));
    });
    const extractBtn = () => el.querySelector<HTMLButtonElement>('button[aria-label="Extract last frame"]')!;

    // 1. Session change during await -> does not mutate composer
    let resolveSessionSwap!: (ids: string[]) => void;
    runAssetOpMock.mockImplementationOnce(() => new Promise<string[]>((r) => { resolveSessionSwap = r; }));
    act(() => { extractBtn().click(); });
    act(() => { useStore.setState({ activeSessionId: 'other-session' }); });
    await act(async () => { resolveSessionSwap(['img1']); });
    expect(useStore.getState().composer.attachments).toEqual([]);
    expect(useStore.getState().composer.videoLastFrame).toBeNull();

    // Restore session and test rejection -> shows error toast and recovers button
    act(() => { useStore.setState((s) => ({ activeSessionId: sid, ui: { ...s.ui, toasts: [] } })); });
    runAssetOpMock.mockRejectedValueOnce(new Error('decode failed'));
    await act(async () => { extractBtn().click(); });
    expect(useStore.getState().ui.toasts.some((t) => t.level === 'error' && t.text.includes('decode failed'))).toBe(true);
    expect(extractBtn().disabled).toBe(false);

    // 2. Unmount during await -> does not mutate composer
    let resolveUnmount!: (ids: string[]) => void;
    runAssetOpMock.mockImplementationOnce(() => new Promise<string[]>((r) => { resolveUnmount = r; }));
    act(() => { extractBtn().click(); });
    act(() => root!.unmount());
    root = null;
    await act(async () => { resolveUnmount(['img1']); });
    expect(useStore.getState().composer.attachments).toEqual([]);
    useStore.setState((s) => ({ activeSessionId: sid, ui: { ...s.ui, toasts: [] } }));
  });
});
