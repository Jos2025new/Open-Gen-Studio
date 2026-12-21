// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  peekAssetUrl: () => undefined,
  loadAssetUrl: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { readFileSync } from 'node:fs';
import { ReuseButton } from '../src/components/assets/ReuseButton';
import { GalleryTile, LibraryTextTile } from '../src/components/gallery/GalleryTiles';
import { DOCK_GROUP_LABEL } from '../src/components/assets/opGroups';
import { SaveStyleForm } from '../src/components/assets/SaveStyleForm';
import { DraftChoice } from '../src/components/chat/SettingsCard';
import { ToolsPanel } from '../src/components/space/ToolsPanel';
import { TopBar } from '../src/components/shell/TopBar';
import { ALL_TOOLS, SPACES, openCreate, openHome, openLibrary, openSpace, openTool, CREATE, openOmni } from '../src/components/shell/navModel';
import { OPS } from '../src/engine/ops';
import { AUTOMATION_POLICY, OP_LINES } from '../src/engine/procedure';
import { normalizeAssetRevisions } from '../src/engine/assetRevisions';
import { setUi, useStore } from '../src/store/store';
import type { Asset, Generation } from '../src/engine/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

let root: Root | undefined;
const initialUi = useStore.getState().ui;
const firstSession = useStore.getState().activeSessionId;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = '';
  useStore.setState({ activeSessionId: firstSession, ui: initialUi });
});

function renderEl(el: React.ReactElement): HTMLDivElement {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(el));
  return host;
}

describe('Block 2.3 UX fixes', () => {
  it('(a) renders English "Reuse" instead of "Reusar" in ReuseButton and gallery tiles', () => {
    const asset: Asset = {
      id: 'a_reuse',
      kind: 'image',
      mime: 'image/png',
      width: 512,
      height: 512,
      sessionId: 'hidden',
      origin: 'generated',
      createdAt: 1,
      stored: true,
      favorite: false,
      generationId: 'g_reuse',
    };
    const gen: Generation = {
      id: 'g_reuse',
      sessionId: 'hidden',
      kind: 'image',
      place: 'space-create',
      prompt: 'red fox',
      modelRef: 'local::studio-image',
      modelName: 'Local Sketch',
      provider: 'local',
      origin: 'composer',
      status: 'done',
      assetIds: ['a_reuse'],
      settings: { count: 1, advanced: {} },
      inputs: { refs: [] },
      estimate: { usd: 0, approximate: false },
      createdAt: 1,
    };
    useStore.setState((s) => ({
      assets: { ...s.assets, [asset.id]: asset },
      generations: { ...s.generations, [gen.id]: gen },
      catalog: {
        ...s.catalog,
        models: {
          ...s.catalog.models,
          'local::studio-image': {
            ref: 'local::studio-image',
            provider: 'local',
            id: 'studio-image',
            name: 'Local Sketch',
            kind: 'image',
            acceptsText: true,
            acceptsImage: false,
            tags: [],
          },
        },
      },
    }));

    const btnHost = renderEl(createElement(ReuseButton, { g: gen }));
    expect(btnHost.textContent).toBe('Reuse');
    expect(btnHost.textContent).not.toContain('Reusar');
    act(() => root?.unmount());
    btnHost.remove();

    const tileHost = renderEl(createElement(GalleryTile, {
      asset,
      selected: false,
      selecting: false,
      view: 'card',
      onOpen: () => {},
      onToggle: () => {},
    }));
    const reuseTileBtn = tileHost.querySelector<HTMLButtonElement>('[aria-label="Reuse"]');
    expect(reuseTileBtn).not.toBeNull();
    expect(reuseTileBtn!.textContent).toContain('Reuse');
    expect(tileHost.textContent).not.toContain('Reusar');
    act(() => root?.unmount());
    tileHost.remove();

    const textGen: Generation = {
      ...gen,
      id: 'g_text',
      place: 'space-tools',
      kind: 'text',
      text: 'hello',
      op: { id: 'transcribe', sourceAssetId: 'a_aud', params: {} },
      modelRef: 'nanogpt::tr',
    };
    useStore.setState((s) => ({
      assets: { ...s.assets, a_aud: { ...asset, id: 'a_aud', kind: 'audio' } },
      catalog: {
        ...s.catalog,
        transcribers: {
          'nanogpt::tr': { ref: 'nanogpt::tr', provider: 'nanogpt', id: 'tr', name: 'Tr', usdPerMinute: 0.01, maxDirectBytes: 1000, video: false, diarization: false },
        },
      },
    }));
    const textHost = renderEl(createElement(LibraryTextTile, { g: textGen, view: 'card' }));
    const more = textHost.querySelector<HTMLButtonElement>('[aria-label="More actions"]')!;
    more.getBoundingClientRect = () => ({ left: 10, top: 10, right: 40, bottom: 40, width: 30, height: 30, x: 10, y: 10, toJSON() {} });
    act(() => more.click());
    const menuText = document.body.textContent ?? '';
    expect(menuText).toContain('Reuse');
    expect(menuText).not.toContain('Reusar');
    act(() => root?.unmount());
    root = undefined;
    textHost.remove();

    expect(Object.values(DOCK_GROUP_LABEL)).toEqual(['Edit', 'Variations', 'Convert', 'Enhance']);

    const draftHost = renderEl(createElement(DraftChoice, { draft: { kind: 'draft', locked: true }, onSelect: () => {} }));
    expect(draftHost.textContent).toContain('Video: draft to explore style and feel, or high quality?');
    expect(draftHost.textContent).toContain('Draft');
    expect(draftHost.textContent).toContain('High quality');
    expect(draftHost.textContent).not.toMatch(/Borrador|Alta calidad/);
    act(() => root?.unmount());
    root = undefined;
    draftHost.remove();

    const styleHost = renderEl(createElement(SaveStyleForm, { assetId: 'a_reuse', onDone: () => {} }));
    expect(styleHost.textContent).toContain('Save style');
    expect(styleHost.textContent).not.toMatch(/Guardar estilo|Mis estilos|Usar la imagen/);

    for (const file of [
      'src/components/assets/ReuseButton.tsx',
      'src/components/gallery/GalleryTiles.tsx',
      'src/components/assets/opGroups.ts',
      'src/components/assets/AssetActions.tsx',
      'src/components/assets/Lightbox.tsx',
      'src/components/assets/SketchEditor.tsx',
      'src/components/assets/SaveStyleForm.tsx',
      'src/components/chat/QuestionsCard.tsx',
      'src/components/chat/StopFollowing.tsx',
      'src/components/chat/ImproveShotButton.tsx',
    ]) {
      const codeOnly = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      expect(codeOnly, file).not.toMatch(/Reusar|Dejar de seguir|Mejorar esta toma|Otra respuesta|Escribe tu respuesta|Volver al original|Volver a los grupos|Guardar como estilo|Editor de imagen|Historial de versiones/);
    }

    const legacyAsset: Asset = {
      ...asset,
      generationId: undefined,
      originalRevision: { assetId: 'orig_rev', width: 512, height: 512, mime: 'image/png', createdAt: 1 },
      revisions: [{ assetId: 'orig_rev', width: 512, height: 512, mime: 'image/png', createdAt: 1 }],
    };
    expect(normalizeAssetRevisions(legacyAsset).versions.map((v) => v.label)).toEqual(['Original', 'Saved']);
    expect(AUTOMATION_POLICY).toContain('Draft / High quality');
    expect(AUTOMATION_POLICY).toContain('Draft by default');
    expect(AUTOMATION_POLICY).not.toMatch(/Borrador|Alta calidad/);
  });

  it('(b) keeps ToolsPanel hints free of params.* while preserving agent OP_LINES parameter notes', () => {
    for (const tool of ALL_TOOLS) {
      expect(OPS[tool.id].description, tool.id).not.toMatch(/\bparams\./);
      setUi({ space: 'tools', toolOp: tool.id });
      const host = renderEl(createElement(ToolsPanel));
      const hint = host.querySelector('.space-hint')?.textContent ?? '';
      expect(hint.length, tool.id).toBeGreaterThan(0);
      expect(hint, tool.id).not.toMatch(/\bparams\./);
      act(() => root?.unmount());
      root = undefined;
      host.remove();
    }
    expect(OPS.join_clips.description).not.toMatch(/\bparams\./);
    expect(OP_LINES).toContain('params.effect');
    expect(OP_LINES).toContain('params.amount');
    expect(OP_LINES).toContain('params.music');
    expect(OP_LINES).toContain('params.loudness');
  });

  it('(c) BackToWorkspace restores Create -> Tools, Create, Designer, Canvas, Studio, and Omnicanvas', () => {
    const tool = ALL_TOOLS.find((t) => t.id === 'fx')!;

    // Create -> Tools -> Home -> Back restores Create -> Tools (and Escape too)
    openTool(tool);
    expect(useStore.getState().ui).toMatchObject({ workspace: 'chat', space: 'tools', toolOp: 'fx', home: false });
    openHome();
    expect(useStore.getState().ui).toMatchObject({ home: true, space: undefined });
    const host1 = renderEl(createElement(TopBar, { slotRef: () => {} }));
    const back1 = host1.querySelector<HTMLButtonElement>('.topbar-back')!;
    expect(back1).not.toBeNull();
    expect(back1.textContent).toContain('Create · Tools');
    expect(back1.textContent).not.toContain('Chat');
    expect(back1.getAttribute('aria-label')).toBe('Back to Create · Tools');
    act(() => back1.click());
    expect(useStore.getState().ui).toMatchObject({ home: false, space: 'tools', toolOp: 'fx', workspace: 'chat' });
    act(() => root?.unmount()); root = undefined; host1.remove();

    // Create -> Tools -> Library -> Escape restores Create -> Tools
    openTool(tool);
    openLibrary();
    expect(useStore.getState().ui).toMatchObject({ home: true, homeTab: 'gallery', space: undefined });
    const host2 = renderEl(createElement(TopBar, { slotRef: () => {} }));
    expect(host2.querySelector('.topbar-back')?.textContent).toContain('Create · Tools');
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(useStore.getState().ui).toMatchObject({ home: false, space: 'tools', toolOp: 'fx' });
    act(() => root?.unmount()); root = undefined; host2.remove();

    // Create -> Home -> Back restores Create
    openCreate(CREATE[0]);
    openHome();
    const host3 = renderEl(createElement(TopBar, { slotRef: () => {} }));
    expect(host3.querySelector('.topbar-back')?.textContent).toBe('Create');
    act(() => host3.querySelector<HTMLButtonElement>('.topbar-back')!.click());
    expect(useStore.getState().ui).toMatchObject({ home: false, space: 'create', workspace: 'chat' });
    act(() => root?.unmount()); root = undefined; host3.remove();

    // Designer -> Home -> Back preserves Designer
    openSpace(SPACES[2]);
    openHome();
    const host4 = renderEl(createElement(TopBar, { slotRef: () => {} }));
    expect(host4.querySelector('.topbar-back')?.textContent).toContain('Designer');
    act(() => host4.querySelector<HTMLButtonElement>('.topbar-back')!.click());
    expect(useStore.getState().ui).toMatchObject({ home: false, workspace: 'designer', space: undefined });
    act(() => root?.unmount()); root = undefined; host4.remove();

    // Canvas (Node) -> Home -> Back preserves Canvas
    openSpace(SPACES[1]);
    openHome();
    const host5 = renderEl(createElement(TopBar, { slotRef: () => {} }));
    expect(host5.querySelector('.topbar-back')?.textContent).toContain('Node');
    act(() => host5.querySelector<HTMLButtonElement>('.topbar-back')!.click());
    expect(useStore.getState().ui).toMatchObject({ home: false, workspace: 'node', space: undefined });
    act(() => root?.unmount()); root = undefined; host5.remove();

    // Studio (Chat) -> Home -> Back preserves Studio/Chat
    openSpace(SPACES[0]);
    openHome();
    const host6 = renderEl(createElement(TopBar, { slotRef: () => {} }));
    expect(host6.querySelector('.topbar-back')?.textContent).toContain('Chat');
    act(() => host6.querySelector<HTMLButtonElement>('.topbar-back')!.click());
    expect(useStore.getState().ui).toMatchObject({ home: false, workspace: 'chat', space: undefined });
    act(() => root?.unmount()); root = undefined; host6.remove();

    // Omnicanvas -> Home -> Back restores Omnicanvas
    openSpace(SPACES[0]);
    openOmni();
    openHome();
    const host7 = renderEl(createElement(TopBar, { slotRef: () => {} }));
    expect(host7.querySelector('.topbar-back')?.textContent).toContain('Omnicanvas');
    act(() => host7.querySelector<HTMLButtonElement>('.topbar-back')!.click());
    expect(useStore.getState().ui).toMatchObject({ home: false, omni: true, space: undefined });
  });
});
