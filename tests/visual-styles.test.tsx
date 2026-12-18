// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  blobDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
  peekAssetUrl: () => undefined,
  loadAssetUrl: async () => undefined,
  deleteAssetBlobs: async () => undefined,
}));
vi.mock('../src/components/ui/AssetMedia', () => ({
  AssetMedia: ({ assetId }: { assetId: string }) => createElement('span', { 'data-asset': assetId }),
}));

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ComposerStrip } from '../src/components/composer/ComposerChrome';
import { GalleryPanel } from '../src/components/gallery/GalleryPanel';
import { activeStyle, activeStyleColors, activeStyleImages, saveVisualStyle, selectVisualStyle } from '../src/engine/activeStyle';
import { buildContext } from '../src/engine/agent/context';
import { run } from '../src/engine/commands';
import { buildDirectSpec } from '../src/engine/directModel';
import { deleteSubject } from '../src/engine/libraryActions';
import { normalizePlan } from '../src/engine/plan';
import { withRealism } from '../src/engine/realism';
import { LOCAL_IMAGE_REF, LOCAL_VIDEO_REF } from '../src/engine/providers/demo';
import type { Asset, ModelSchema, ModelSummary } from '../src/engine/types';
import { createSession, setComposer, setUi, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

let host: HTMLDivElement;
let root: Root;

const mkImage = (id: string, sessionId: string): Asset => ({
  id,
  name: id,
  kind: 'image',
  mime: 'image/png',
  width: 512,
  height: 512,
  sessionId,
  origin: 'upload',
  stored: true,
  favorite: false,
  createdAt: 10,
});

const click = (el: Element | null) => act(() => { (el as HTMLElement | null)?.click(); });

describe('visual styles: agent save, Studio Style tab, Library Style section and character-first prompt combination', () => {
  let sid: string;

  beforeEach(() => {
    localStorage.clear();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    const ses = createSession('Style test');
    sid = ses.id;
    useStore.setState({
      sessions: { [sid]: ses },
      activeSessionId: sid,
      assets: {
        char1: mkImage('char1', sid),
        main1: mkImage('main1', sid),
        r1: mkImage('r1', sid),
        r2: mkImage('r2', sid),
        r3: mkImage('r3', sid),
        r4: mkImage('r4', sid),
      },
      library: [{ id: 'sub_luna', name: 'Luna', kind: 'character', description: 'Silver-haired courier with scar on left brow', frontalAssetId: 'char1', refAssetIds: [] }],
      composer: {
        ...useStore.getState().composer,
        mode: 'agent',
        kitId: null,
        styleId: null,
        skillId: null,
        workflowId: null,
        attachments: [],
        text: '',
      },
    });
    setUi({ workspace: 'chat', panel: null, panelExpanded: true });
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    document.body.innerHTML = '';
  });

  it('agent command library.style.save stores colors %, exact/type fonts, main + multiple refs, activates by default, and stays independent of Brand', async () => {
    const brand = {
      id: 'kit_acme',
      name: 'Acme Brand',
      kind: 'brand-kit' as const,
      refAssetIds: [],
      tokens: { 'color.brand': { type: 'color' as const, value: '#0055FF' } },
    };
    useStore.setState((st) => ({ library: [...st.library, brand] }));
    setComposer({ kitId: brand.id });

    const res = await run(
      {
        cmd: 'library.style.save',
        args: {
          name: 'Neo Cel Ink',
          description: 'Crisp hand-inked outlines, flat cel shading with hard rim highlights and warm paper grain',
          mainAssetId: 'main1',
          refAssetIds: ['r1', 'r2', 'r3', 'r4'],
          colors: [
            { hex: '#1E222B', pct: 60, role: 'dominant shadow' },
            { hex: '#E8DCC8', pct: 25, role: 'warm base' },
            { hex: '#FF5A36', pct: 15, role: 'accent glow' },
          ],
          fonts: [
            { name: 'Outfit', kind: 'exact', role: 'title' },
            { name: 'Condensed brush display sans', kind: 'type', role: 'callout' },
          ],
        },
      },
      { caller: 'agent' },
    );

    expect(res.ok).toBe(true);
    const st = useStore.getState();
    // Brand and Style remain completely independent.
    expect(st.composer.kitId).toBe(brand.id);
    const current = activeStyle(st);
    expect(current).toBeDefined();
    expect(current?.name).toBe('Neo Cel Ink');
    expect(current?.frontalAssetId).toBe('main1');
    expect(current?.refAssetIds).toEqual(['r1', 'r2', 'r3', 'r4']);
    expect(activeStyleColors(st)).toEqual(['#1e222b', '#e8dcc8', '#ff5a36']);
    expect(activeStyleImages(st)).toEqual(['main1', 'r1', 'r2', 'r3']);

    // Agent context receives BOTH the active brand kit AND <active_style>, without listing the visual style as an @Name image subject.
    const ctx = buildContext(st.sessions[sid], { workspace: 'chat', style: 'auto', round: 0, maxRounds: 2, attachments: [] });
    expect(ctx).toContain('active brand kit');
    expect(ctx).toContain('<active_style');
    expect(ctx).toContain('60% #1E222B (dominant shadow), 25% #E8DCC8 (warm base), 15% #FF5A36 (accent glow)');
    expect(ctx).toContain('"Outfit" (title), Condensed brush display sans (callout)');
    expect(ctx).toContain('@Luna (character)');
    expect(ctx).not.toContain('@Neo Cel Ink');

    // Clearing or deleting the style never touches Brand.
    await run({ cmd: 'library.style.use', args: { id: null } }, { caller: 'agent' });
    expect(activeStyle()).toBeUndefined();
    expect(useStore.getState().composer.kitId).toBe(brand.id);

    selectVisualStyle(current!.id);
    deleteSubject(current!.id);
    expect(activeStyle()).toBeUndefined();
    expect(useStore.getState().composer.styleId).toBeNull();
  });

  it('Studio bottom strip Style tab shows "+" when empty, opens creation fields if none saved, or saved styles list when styles exist', () => {
    act(() => root.render(createElement(ComposerStrip)));
    click(host.querySelector('button.agent-options-btn')!);
    const styleTab = document.querySelector('button[aria-label="Style tab"]')!;
    expect(styleTab).not.toBeNull();
    expect(styleTab.textContent).toBe('Style');

    // Enter the Style tab: with no active style, only the Style tab and "+" appear in the strip.
    click(styleTab);
    const plus = document.querySelector('button[aria-label="Add style"]')!;
    expect(plus).not.toBeNull();
    expect(host.querySelector('.composer-agent-bar')?.textContent ?? '').not.toContain('Workflows');

    // No saved styles yet -> clicking "+" opens the fields to fill in directly.
    click(plus);
    expect(document.querySelector('[aria-label="Style name"]')).not.toBeNull();
    expect(document.querySelector('[aria-label="Style description"]')).not.toBeNull();
    expect(document.querySelector('[aria-label="Color percentage 1"]')).not.toBeNull();

    // Save a style -> it becomes active and shows its swatches, %, font and description right in the Studio strip.
    act(() => {
      saveVisualStyle({
        name: 'Gouache Sunset',
        description: 'Opaque matte gouache brushwork with dry-brush edges',
        mainAssetId: 'main1',
        colors: [{ hex: '#2B2D42', pct: 70, role: 'base' }, { hex: '#EF233C', pct: 30, role: 'accent' }],
        fonts: [{ name: 'Editorial serif', kind: 'type', role: 'headline' }],
      });
    });
    const stripText = document.querySelector('[aria-label="Active style controls"]')?.textContent ?? '';
    expect(stripText).toContain('Gouache Sunset');
    expect(stripText).toContain('70%');
    expect(stripText).toContain('30%');
    expect(stripText).toContain('Aa Editorial serif');
    expect(stripText).toContain('Opaque matte gouache brushwork');

    // Clear active style -> back to "+", and now clicking "+" shows the saved styles list ("Gouache Sunset").
    click(document.querySelector('button[aria-label="Clear active style"]'));
    expect(activeStyle()).toBeUndefined();
    const plusAgain = document.querySelector('button[aria-label="Add style"]')!;
    click(plusAgain);
    expect(document.body.textContent).toContain('Saved styles');
    expect(document.body.textContent).toContain('Gouache Sunset');
  });

  it('Library → Style lists saved styles, creates new ones, and toggles Use style', () => {
    const saved = saveVisualStyle({
      name: 'Retro Halftone',
      description: 'CMYK halftone dots and off-register ink',
      colors: [{ hex: '#111111', pct: 50 }, { hex: '#FFCC00', pct: 50 }],
      activate: false,
    });
    setUi({ libraryCategory: 'style' });
    act(() => root.render(createElement(GalleryPanel)));
    expect(host.querySelector('.pc-source')?.textContent).toBe('Style');
    expect(host.textContent).toContain('Retro Halftone');
    expect([...host.querySelectorAll('.pc-right button')].some((b) => b.textContent?.includes('New'))).toBe(true);

    // Open the style in Library and activate it.
    click(host.querySelector('.lib-tile .pc-go, .lib-tile .g-open'));
    expect(host.textContent).toContain('CMYK halftone dots and off-register ink');
    const useBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Use style'))!;
    click(useBtn);
    expect(useStore.getState().composer.styleId).toBe(saved.id);
  });

  it('older @Style references and capture styles stay as they were: not listed, not activatable, mentionable with @ and opened as images', async () => {
    const oldRef = { id: 'sub_ink', name: 'Ink', kind: 'style' as const, frontalAssetId: 'r1', refAssetIds: [] };
    const capture = { id: 'sub_cap', name: 'Warm Film', kind: 'style' as const, frontalAssetId: 'r2', refAssetIds: [], capture: { camera: 'c', tone: 't', light: 'l', texture: 'x' } };
    useStore.setState((st) => ({ library: [...st.library, oldRef, capture] }));
    // Not visual styles: the Style bar never lists or activates them.
    expect(activeStyle({ ...useStore.getState(), composer: { ...useStore.getState().composer, styleId: 'sub_ink' } })).toBeUndefined();
    expect(() => selectVisualStyle('sub_cap')).toThrow();
    const used = await run({ cmd: 'library.style.use', args: { id: 'sub_ink' } }, { caller: 'agent' });
    expect(used.ok).toBe(false);
    // Saving a visual style under an older entry's name does not overwrite it.
    expect(() => saveVisualStyle({ name: 'Warm Film', replace: true })).toThrow(/capture style/);
    expect(useStore.getState().library.find((s) => s.id === 'sub_cap')?.styleSpec).toBeUndefined();
    // Library keeps the @ and opens the images, not the style sheet.
    setUi({ libraryCategory: 'style' });
    act(() => root.render(createElement(GalleryPanel)));
    expect(host.textContent).toContain('@Ink');
    click(host.querySelector('.lib-tile .pc-go, .lib-tile .g-open'));
    expect(useStore.getState().ui.lightbox?.assetIds[0]).toBe('r1');
    // A visual style saved without colors or fonts is still one.
    const bare = saveVisualStyle({ name: 'Bare', description: 'soft gouache' });
    expect(activeStyle()?.id).toBe(bare.id);
  });

  it('combines active style + character + prompt prioritizing character identity, without sending style images as refs or adding photographic realism', async () => {
    saveVisualStyle({
      name: 'Anime Cel',
      description: 'Clean 2D cel animation lineart, two-tone shadow shapes and painted sky gradients',
      mainAssetId: 'main1',
      refAssetIds: ['r1', 'r2'],
      colors: [
        { hex: '#1A1F36', pct: 55, role: 'primary' },
        { hex: '#F4EBD0', pct: 30, role: 'secondary' },
        { hex: '#E63946', pct: 15, role: 'accent' },
      ],
      fonts: [{ name: 'Outfit', kind: 'exact', role: 'title' }],
    });

    const imgModel: ModelSummary = { ref: LOCAL_IMAGE_REF, provider: 'local', id: 'demo-image', name: 'Demo Image', kind: 'image', acceptsText: true, acceptsImage: true, tags: [] };
    const imgSchema: ModelSchema = { ref: LOCAL_IMAGE_REF, source: 'builtin', slots: { prompt: 'prompt', promptRequired: true, images: { key: 'image_urls', max: 4, min: 0, multiple: true, format: 'url' } }, params: [] };
    const vidModel: ModelSummary = { ref: LOCAL_VIDEO_REF, provider: 'local', id: 'demo-video', name: 'Demo Video', kind: 'video', acceptsText: true, acceptsImage: true, tags: [] };
    const vidSchema: ModelSchema = { ref: LOCAL_VIDEO_REF, source: 'builtin', slots: { prompt: 'prompt', promptRequired: true, images: { key: 'image_urls', max: 4, min: 0, multiple: true, format: 'url' } }, params: [] };

    useStore.setState((st) => ({
      catalog: {
        ...st.catalog,
        models: { [LOCAL_IMAGE_REF]: imgModel, [LOCAL_VIDEO_REF]: vidModel },
        schemas: { [LOCAL_IMAGE_REF]: imgSchema, [LOCAL_VIDEO_REF]: vidSchema },
      },
    }));

    const { plan, errors } = await normalizePlan(
      {
        title: 'Luna rooftop',
        steps: [
          { id: 's1', kind: 'image', prompt: '@Luna sprinting across wet slate rooftops at dusk' },
        ],
      },
      {
        workspace: 'chat',
        getModel: async (ref) => (ref === LOCAL_VIDEO_REF ? { model: vidModel, schema: vidSchema } : { model: imgModel, schema: imgSchema }),
        defaultModel: (k) => (k === 'video' ? LOCAL_VIDEO_REF : LOCAL_IMAGE_REF),
        defaultSettings: () => ({ count: 1, advanced: {} }),
        asset: (id) => useStore.getState().assets[id],
        layer: () => undefined,
        librarySubjects: () => useStore.getState().library,
        activeStyle: () => activeStyle(),
      },
      'pln_test',
    );

    expect(errors).toEqual([]);
    expect(plan).not.toBeNull();
    const step = plan!.steps[0];
    expect(step.kind).toBe('image');
    if (step.kind === 'image') {
      // Character & action come first; style follows with explicit character-identity priority.
      expect(step.prompt.startsWith('@Luna sprinting across wet slate rooftops at dusk')).toBe(true);
      expect(step.prompt).toContain('prioritize and preserve the character or subject identity');
      expect(step.prompt).toContain('Clean 2D cel animation lineart');
      expect(step.prompt).toContain('55% #1A1F36 (primary), 30% #F4EBD0 (secondary), 15% #E63946 (accent)');
      // Style reference images are NOT injected into provider step refs.
      expect(step.refs).toEqual([]);
      // Non-photographic active style disables default photographic realism boilerplate.
      expect(step.settings.realism).toBe('none');
      expect(withRealism(step.prompt, 'balanced', 'flux')).toBe(step.prompt);
    }

    // Direct generation in Studio also combines character + prompt + active style identically.
    setComposer({ mode: 'image', text: '@Luna smiling by a vending machine' });
    const direct = buildDirectSpec('image', sid);
    expect(direct.prompt.startsWith('@Luna smiling by a vending machine')).toBe(true);
    expect(direct.prompt).toContain('prioritize and preserve the character or subject identity');
    expect(direct.prompt).toContain('55% #1A1F36 (primary)');
    expect(direct.inputs?.refs).toEqual([]);
  });
});
