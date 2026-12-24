// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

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

import { TopBarRightMenu } from '../src/components/shell/TopBarHub';
import { ComposerOptions } from '../src/components/composer/ComposerOptions';
import { BrushSettings } from '../src/components/designer/BrushSettings';
import { VideoDirectorBar } from '../src/components/composer/VideoDirectorBar';
import { CAMERA_MOVES } from '../src/components/composer/videoDirector';
import { CommandPalette } from '../src/components/shell/CommandPalette';
import { COMMAND_SHORTCUTS, fieldsOf, offered } from '../src/components/shell/commandPaletteModel';
import { allCommands, defineCommand } from '../src/engine/commands';
import { useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.fetch = (() => {
  throw new Error('no network in tests');
}) as typeof fetch;

const initialState = (() => {
  const s = useStore.getState();
  return {
    activeSessionId: s.activeSessionId,
    assets: s.assets,
    composer: s.composer,
    catalog: s.catalog,
    ui: s.ui,
  };
})();

let host: HTMLDivElement | null = null;
let root: Root | null = null;

function mount(node: ReturnType<typeof createElement>): HTMLDivElement {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}

function unmount() {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
}

beforeEach(() => {
  localStorage.clear();
  runAssetOpMock.mockReset();
  useStore.setState({
    activeSessionId: initialState.activeSessionId,
    assets: initialState.assets,
    composer: initialState.composer,
    catalog: initialState.catalog,
    ui: { ...initialState.ui, toasts: [] },
  });
});

afterEach(() => {
  unmount();
});

describe('QW1 a11y: TopBarRightMenu & ComposerOptions disambiguation', () => {
  const noControlCenter = () => {
    expect(document.body.textContent ?? '').not.toMatch(/control center/i);
    for (const el of document.body.querySelectorAll('[aria-label], [title], [placeholder]')) {
      for (const attr of ['aria-label', 'title', 'placeholder']) {
        expect(el.getAttribute(attr) ?? '').not.toMatch(/control center/i);
      }
    }
  };

  it('never exposes "Control center" and gives unique accessible labels to Studio menu and Prompt options', () => {
    const anchorRef = createRef<HTMLButtonElement>();
    const onToggle = vi.fn();
    const onClose = vi.fn();
    const onOpenSub = vi.fn();

    mount(
      createElement(
        'div',
        null,
        createElement(TopBarRightMenu, {
          open: false,
          subPanel: null,
          onToggle,
          onClose,
          onOpenSub,
          anchorRef,
          home: false,
          hasSession: true,
          showSpaces: true,
          onRename: () => {},
          link: { on: true, title: '1 provider(s) connected' },
          connectedCount: 1,
          shownProviders: [],
          onAddProvider: () => {},
        }),
        createElement(ComposerOptions, {
          label: 'Attach file',
          disabled: false,
          onAdd: () => {},
          onAsset: () => {},
        }),
      ),
    );

    noControlCenter();
    const studioTriggers = document.querySelectorAll<HTMLButtonElement>('button[aria-label="Studio menu"]');
    const promptTriggers = document.querySelectorAll<HTMLButtonElement>('button[aria-label="Prompt options"]');
    expect(studioTriggers).toHaveLength(1);
    expect(promptTriggers).toHaveLength(1);
    expect(studioTriggers[0].getAttribute('aria-haspopup')).toBe('menu');
    expect(promptTriggers[0].getAttribute('aria-haspopup')).toBe('dialog');

    // Open Studio menu popover and check dialog label + absence of "Control center"
    act(() => {
      root!.render(
        createElement(
          'div',
          null,
          createElement(TopBarRightMenu, {
            open: true,
            subPanel: null,
            onToggle,
            onClose,
            onOpenSub,
            anchorRef,
            home: false,
            hasSession: true,
            showSpaces: true,
            onRename: () => {},
            link: { on: true, title: '1 provider(s) connected' },
            connectedCount: 1,
            shownProviders: [],
            onAddProvider: () => {},
          }),
          createElement(ComposerOptions, {
            label: 'Attach file',
            disabled: false,
            onAdd: () => {},
            onAsset: () => {},
          }),
        ),
      );
    });
    expect(document.querySelectorAll('[role="dialog"][aria-label="Studio menu"]')).toHaveLength(1);
    noControlCenter();

    // Open Prompt options popover, expand its accordion groups, and ensure distinct accessible labels
    act(() => {
      promptTriggers[0].click();
    });
    expect(document.querySelectorAll('[role="dialog"][aria-label="Prompt options"]')).toHaveLength(1);
    for (const head of document.querySelectorAll<HTMLButtonElement>('.control-center-group-head')) {
      act(() => head.click());
    }
    noControlCenter();
  });
});

describe('QW2 BrushSettings: Size -> Opacity -> Color ordering across variants', () => {
  function renderBrush(props: { erase: boolean; compact?: boolean; card?: boolean }): HTMLElement {
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    try {
      return mount(createElement(BrushSettings, props));
    } finally {
      spy.mockRestore();
    }
  }

  function coreControlOrder(container: ParentNode): string[] {
    const nodes = [...container.querySelectorAll<HTMLElement>('input.opt-range[aria-label], button.opt-color[aria-label], button.opt-pick[aria-label]')];
    for (let i = 1; i < nodes.length; i++) {
      expect(nodes[i - 1].compareDocumentPosition(nodes[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    return nodes
      .map((el) => (el.getAttribute('aria-label') ?? '').split(' · ')[0])
      .filter((label) => label === 'Size' || label === 'Opacity' || label === 'Color' || label === 'Texture');
  }

  it.each([
    { name: 'compact', props: { erase: false, compact: true }, expected: ['Size', 'Opacity', 'Color'] },
    { name: 'compact + erase', props: { erase: true, compact: true }, expected: ['Size', 'Opacity'] },
    { name: 'card', props: { erase: false, card: true }, expected: ['Size', 'Opacity', 'Color', 'Texture'] },
    { name: 'card + erase', props: { erase: true, card: true }, expected: ['Size', 'Opacity', 'Texture'] },
    { name: 'default', props: { erase: false }, expected: ['Size', 'Opacity', 'Color', 'Texture'] },
    { name: 'default + erase', props: { erase: true }, expected: ['Size', 'Opacity', 'Texture'] },
  ])('maintains core control order in $name mode', ({ props, expected }) => {
    const el = renderBrush(props);
    const scope = props.compact ? el : el.querySelector('.brush-row')!;
    expect(scope).not.toBeNull();
    expect(coreControlOrder(scope)).toEqual(expected);
    if (props.card && props.erase) {
      expect(el.textContent).not.toContain('Blend');
    }
  });
});

describe('QW3 designer.css: pruned redundant mobile rules while preserving core layout classes', () => {
  it('removes height: 45vh, max-height: 45vh and min-height: 260px from designer.css while keeping panel/grid selectors', () => {
    const css = readFileSync('src/styles/designer.css', 'utf8');
    expect(css).not.toMatch(/height\s*:\s*45vh/i);
    expect(css).not.toMatch(/max-height\s*:\s*45vh/i);
    expect(css).not.toMatch(/min-height\s*:\s*260px/i);
    const mobileRule = css.match(/@media\s*\(max-width:\s*540px\)\s*\{[\s\S]*?\n/)?.[0] ?? '';
    expect(mobileRule).toContain('.layers-panel');
    expect(mobileRule).toContain('.preset-grid');
    expect(mobileRule).toContain('.property-grid');
    expect(mobileRule).not.toMatch(/45vh|260px/i);
  });
});

describe('QW4 VideoDirectorBar: Camera move, Swap & Extract last frame adversarial cases', () => {
  const sid = initialState.activeSessionId;

  function setupVideoStore() {
    const st = useStore.getState();
    useStore.setState({
      activeSessionId: sid,
      assets: {
        img1: { id: 'img1', kind: 'image', mime: 'image/png', width: 512, height: 512, origin: 'upload', stored: true, favorite: false, createdAt: 100, name: 'first.png', sessionId: sid },
        img2: { id: 'img2', kind: 'image', mime: 'image/png', width: 512, height: 512, origin: 'upload', stored: true, favorite: false, createdAt: 200, name: 'last.png', sessionId: sid },
        aud1: { id: 'aud1', kind: 'audio', mime: 'audio/wav', width: 0, height: 0, duration: 2, origin: 'upload', stored: true, favorite: false, createdAt: 300, name: 'voice.wav', sessionId: sid },
        vid1: { id: 'vid1', kind: 'video', mime: 'video/mp4', width: 1280, height: 720, duration: 5, origin: 'generated', stored: true, favorite: false, createdAt: 500, name: 'clip.mp4', sessionId: sid },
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
          'fal::text-only': { ref: 'fal::text-only', provider: 'fal', id: 'text-only', name: 'TextOnly', kind: 'video', acceptsText: true, acceptsImage: false, tags: [] },
        },
        schemas: {
          ...st.catalog.schemas,
          'fal::kling-v3-i2v': {
            ref: 'fal::kling-v3-i2v',
            source: 'catalog',
            params: [],
            slots: { prompt: 'prompt', firstFrame: { key: 'image_url', format: 'data-url' }, lastFrame: { key: 'tail_image_url', format: 'data-url' } },
          },
          'fal::grok-no-last': {
            ref: 'fal::grok-no-last',
            source: 'catalog',
            params: [],
            slots: { prompt: 'prompt', firstFrame: { key: 'image_url', format: 'data-url' } },
          },
          'fal::text-only': {
            ref: 'fal::text-only',
            source: 'catalog',
            params: [],
            slots: { prompt: 'prompt' },
          },
        },
      },
    });
  }

  it('Camera move starts collapsed, expands on click, and shows selected badge when collapsed again', () => {
    setupVideoStore();
    const el = mount(createElement(VideoDirectorBar));
    const toggle = () => el.querySelector<HTMLButtonElement>('button.vd-camera-toggle')!;

    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(el.querySelector('.vd-camera-chips')).toBeNull();
    expect(el.querySelector('.vd-camera-badge')).toBeNull();

    act(() => toggle().click());
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    const chips = [...el.querySelectorAll<HTMLButtonElement>('.vd-camera-chips .vd-chip')];
    expect(chips).toHaveLength(CAMERA_MOVES.length);

    const orbit = chips.find((c) => c.textContent === 'Orbit')!;
    act(() => orbit.click());
    expect(useStore.getState().composer.videoCameraMove).toBe('orbit');

    act(() => toggle().click());
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(el.querySelector('.vd-camera-chips')).toBeNull();
    expect(el.querySelector('.vd-camera-badge')?.textContent).toBe('Orbit');
  });

  it('Swap stays hidden when frames/lastFrame/primaryRole forbid it, preserves non-image attachments, and avoids duplicate IDs', async () => {
    setupVideoStore();
    const el = mount(createElement(VideoDirectorBar));
    const swapBtn = () => el.querySelector<HTMLButtonElement>('button[aria-label="Swap first and last frames"]');

    // Missing last frame
    act(() => useStore.setState((s) => ({ composer: { ...s.composer, attachments: ['aud1', 'img1'], videoLastFrame: null } })));
    expect(swapBtn()).toBeNull();

    // Missing first frame
    act(() => useStore.setState((s) => ({ composer: { ...s.composer, attachments: ['aud1'], videoLastFrame: 'img2' } })));
    expect(swapBtn()).toBeNull();

    // !canLastFrame
    act(() => useStore.setState((s) => ({ composer: { ...s.composer, attachments: ['aud1', 'img1'], videoLastFrame: 'img2', video: { ...s.composer.video, modelRef: 'fal::grok-no-last' } } })));
    expect(swapBtn()).toBeNull();

    // primaryRole.disabled
    act(() => useStore.setState((s) => ({ composer: { ...s.composer, attachments: ['aud1', 'img1'], videoLastFrame: 'img2', video: { ...s.composer.video, modelRef: 'fal::text-only' } } })));
    expect(swapBtn()).toBeNull();

    // Valid swap preserves non-image attachments and produces no duplicate IDs (even if img2 was also in attachments)
    act(() => useStore.setState((s) => ({ composer: { ...s.composer, attachments: ['aud1', 'img1', 'vid1', 'img2'], videoLastFrame: 'img2', video: { ...s.composer.video, modelRef: 'fal::kling-v3-i2v' } } })));
    expect(swapBtn()).not.toBeNull();
    await act(async () => swapBtn()!.click());

    const after = useStore.getState().composer;
    expect(after.attachments).toEqual(['aud1', 'img2', 'vid1']);
    expect(new Set(after.attachments).size).toBe(after.attachments.length);
    expect(after.videoLastFrame).toBe('img1');
    expect(after.attachments).not.toContain('img1');
  });

  it('Extract last frame (a): switching to a model without lastFrame during await does not write videoLastFrame', async () => {
    setupVideoStore();
    act(() => useStore.setState((s) => ({ composer: { ...s.composer, attachments: ['img1'], videoLastFrame: null } })));
    const el = mount(createElement(VideoDirectorBar));
    const btn = () => el.querySelector<HTMLButtonElement>('button[aria-label="Extract last frame"]')!;

    let resolveOp!: (ids: string[]) => void;
    runAssetOpMock.mockImplementationOnce(() => new Promise<string[]>((r) => { resolveOp = r; }));

    act(() => btn().click());
    act(() => {
      useStore.setState((s) => ({
        assets: {
          ...s.assets,
          frame9: { id: 'frame9', kind: 'image', mime: 'image/png', width: 1280, height: 720, origin: 'frame', stored: true, favorite: false, createdAt: 600, name: 'last.png', sessionId: sid },
        },
        composer: { ...s.composer, video: { ...s.composer.video, modelRef: 'fal::grok-no-last' } },
      }));
    });
    await act(async () => resolveOp(['frame9']));

    expect(useStore.getState().composer.videoLastFrame).toBeNull();
    expect(useStore.getState().composer.attachments).toEqual(['frame9']);
  });

  it('Extract last frame (b): empty [] return does not crash or mutate composer', async () => {
    setupVideoStore();
    act(() => useStore.setState((s) => ({ composer: { ...s.composer, attachments: ['aud1'], videoLastFrame: null } })));
    const el = mount(createElement(VideoDirectorBar));
    const btn = () => el.querySelector<HTMLButtonElement>('button[aria-label="Extract last frame"]')!;

    runAssetOpMock.mockResolvedValueOnce([]);
    await act(async () => btn().click());

    expect(useStore.getState().composer.attachments).toEqual(['aud1']);
    expect(useStore.getState().composer.videoLastFrame).toBeNull();
    expect(btn().disabled).toBe(false);
  });

  it('Extract last frame (c): rapid double-click while extracting does not fire two simultaneous runAssetOp calls', async () => {
    setupVideoStore();
    const el = mount(createElement(VideoDirectorBar));
    const btn = () => el.querySelector<HTMLButtonElement>('button[aria-label="Extract last frame"]')!;

    let resolveOp!: (ids: string[]) => void;
    runAssetOpMock.mockImplementation(() => new Promise<string[]>((r) => { resolveOp = r; }));

    // Same-tick double click before React re-renders disabled={true}
    act(() => {
      btn().click();
      btn().click();
    });
    expect(btn().disabled).toBe(true);
    // Second click after disabled render
    act(() => btn().click());

    expect(runAssetOpMock).toHaveBeenCalledTimes(1);
    await act(async () => resolveOp([]));
    expect(btn().disabled).toBe(false);
  });

  it('Extract last frame (d): filling firstFrame while in flight places extracted frame in Last frame without overwriting First frame', async () => {
    setupVideoStore();
    const el = mount(createElement(VideoDirectorBar));
    const btn = () => el.querySelector<HTMLButtonElement>('button[aria-label="Extract last frame"]')!;

    let resolveOp!: (ids: string[]) => void;
    runAssetOpMock.mockImplementationOnce(() => new Promise<string[]>((r) => { resolveOp = r; }));

    act(() => btn().click());
    act(() => {
      useStore.setState((s) => ({
        assets: {
          ...s.assets,
          frame9: { id: 'frame9', kind: 'image', mime: 'image/png', width: 1280, height: 720, origin: 'frame', stored: true, favorite: false, createdAt: 600, name: 'last.png', sessionId: sid },
        },
        composer: { ...s.composer, attachments: ['img1'] },
      }));
    });
    await act(async () => resolveOp(['frame9']));

    expect(useStore.getState().composer.attachments).toEqual(['img1']);
    expect(useStore.getState().composer.videoLastFrame).toBe('frame9');
  });
});

describe('QW5 CommandPalette: shortcut integrity, fieldsOf contract & distinct icons', () => {
  it('COMMAND_SHORTCUTS has zero orphan keys against the real registry', () => {
    const allIds = new Set(allCommands().map((c) => c.id));
    const offeredIds = new Set(offered().commands.map((c) => c.id));
    for (const [id, shortcut] of Object.entries(COMMAND_SHORTCUTS)) {
      expect(allIds.has(id), `${id} missing from allCommands()`).toBe(true);
      expect(offeredIds.has(id), `${id} not offered by palette`).toBe(true);
      expect(shortcut.trim().length).toBeGreaterThan(0);
    }
  });

  it('fieldsOf() keeps excluding complex arguments (array, object, record, mixed union)', () => {
    const base = { title: 'Test', effect: 'write' as const, run: () => undefined };
    expect(fieldsOf(defineCommand({ ...base, id: 'studio.adv.arr', args: z.object({ ids: z.array(z.string()) }) }))).toBeNull();
    expect(fieldsOf(defineCommand({ ...base, id: 'studio.adv.obj', args: z.object({ box: z.object({ x: z.number() }) }) }))).toBeNull();
    expect(fieldsOf(defineCommand({ ...base, id: 'studio.adv.rec', args: z.object({ map: z.record(z.string(), z.string()) }) }))).toBeNull();
    expect(fieldsOf(defineCommand({ ...base, id: 'studio.adv.mix', args: z.object({ v: z.union([z.string(), z.number()]) }) }))).toBeNull();
    expect(fieldsOf(defineCommand({ ...base, id: 'studio.adv.ok', args: z.object({ name: z.string(), count: z.number().int(), mode: z.enum(['a', 'b']).nullable() }) }))).toHaveLength(3);
    const { leftOut } = offered();
    expect(leftOut.length).toBeGreaterThan(0);
    for (const id of leftOut) {
      const spec = allCommands().find((c) => c.id === id)!;
      expect(fieldsOf(spec)).toBeNull();
    }
  });

  it('iconFor distinguishes undo, redo, group, ungroup, copy and paste without falling back to Palette', () => {
    mount(createElement(CommandPalette));
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }));
    });
    const input = document.querySelector<HTMLInputElement>('.cp-search input')!;
    const setQuery = (q: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, q);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });

    const cases: Array<[string, string]> = [
      ['designer.doc.undo', 'lucide-undo-2'],
      ['designer.doc.redo', 'lucide-redo-2'],
      ['designer.object.group', 'lucide-group'],
      ['designer.object.ungroup', 'lucide-ungroup'],
      ['designer.object.copy', 'lucide-copy'],
      ['designer.object.paste', 'lucide-clipboard-copy'],
    ];

    const seenIcons = new Set<string>();
    for (const [cmdId, expectedIconClass] of cases) {
      setQuery(cmdId);
      const item = document.querySelector('.cmd-palette .menu-item');
      expect(item, `Missing palette row for ${cmdId}`).not.toBeNull();
      expect(item!.querySelector('.lucide-palette'), `${cmdId} should not use Palette icon`).toBeNull();
      expect(item!.querySelector(`.${expectedIconClass}`), `${cmdId} expected .${expectedIconClass}`).not.toBeNull();
      seenIcons.add(expectedIconClass);
    }
    expect(seenIcons.size).toBe(cases.length);
  });
});
