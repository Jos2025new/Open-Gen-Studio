// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  blobDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { DocPageActions } from '../src/components/designer/DocPageActions';
import { LayersModule } from '../src/components/designer/LayersModule';
import { PagesModule } from '../src/components/designer/PagesModule';
import { PropertiesModule } from '../src/components/designer/PropertiesModule';
import { ESSENTIAL_MODULE_IDS, MODULE_BY_ID } from '../src/components/designer/panelModules';
import { addDoc, getDoc } from '../src/engine/design/actions';
import { addPageAction } from '../src/engine/design/pageOps';
import { activePageOf, pagesOf } from '../src/engine/design/pages';
import { createDoc, newRasterLayer, newVectorLayer } from '../src/engine/design/doc';
import { DEFAULT_STROKE_STYLE, newStroke } from '../src/engine/design/strokes';
import { useStore } from '../src/store/store';
import type { VectorLayer } from '../src/engine/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;

function mount(node: React.ReactNode) {
  if (!host) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  act(() => { root!.render(node); });
  return host;
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  useStore.setState({ sessions: {}, activeSessionId: '' });
  const sid = 'sess-ui7';
  useStore.setState({
    activeSessionId: sid,
    sessions: {
      [sid]: {
        id: sid,
        title: 'UI7',
        titleLocked: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        pinned: false,
        feed: [],
        graph: { nodes: [], edges: [] },
        docs: [],
        activeDocId: null,
        agents: {},
      } as never,
    },
  });
});

afterEach(() => {
  if (root) {
    act(() => { root!.unmount(); });
    root = null;
  }
  host?.remove();
  host = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Designer UI7 visual bug fixes', () => {
  it('Bug 1: removes top-left stage-pages-bar, adds InDesign PagesModule to right rail, and renders Canva page headers', () => {
    const stageSrc = readFileSync('src/components/designer/Stage.tsx', 'utf8');
    const connected2Css = readFileSync('src/styles/designer-connected-2.css', 'utf8');
    expect(stageSrc).not.toContain('stage-pages-bar');
    expect(connected2Css).not.toContain('.stage-pages-bar');
    expect(ESSENTIAL_MODULE_IDS).toContain('pages');
    expect(MODULE_BY_ID.pages.label).toBe('Pages');

    const sid = useStore.getState().activeSessionId;
    const doc = createDoc('Pages Test', 1080, 1080);
    addDoc(sid, doc);
    addPageAction(sid, doc.id, { name: 'Page 2', width: 800, height: 1200 });

    const el = mount(createElement('div', null,
      createElement(PagesModule, { sessionId: sid, doc: getDoc(sid, doc.id)! }),
      createElement(DocPageActions, { sessionId: sid, doc: getDoc(sid, doc.id)!, view: { x: 40, y: 40, zoom: 0.4 }, size: { w: 1200, h: 800 } }),
    ));

    const tiles = el.querySelectorAll('.pages-mod-tile');
    expect(tiles).toHaveLength(2);
    expect(el.querySelectorAll('.pages-mod-canvas')).toHaveLength(2);
    expect(el.querySelector('.pages-mod-tile.is-active .pages-mod-name')?.textContent).toBe('Page 2');
    expect(el.querySelector('.pages-mod-count')?.textContent).toBe('2 Pages');

    for (const label of ['Arrange pages', 'Edit pages on canvas', 'Clip view to pages', 'Hide pages', 'Duplicate active page', 'Add page', 'Delete active page']) {
      expect(el.querySelector(`button[aria-label="${label}"]`)).toBeTruthy();
    }

    // Select Page 1 via thumbnail click
    act(() => { (tiles[0] as HTMLElement).click(); });
    expect(getDoc(sid, doc.id)!.activePageId).toBe(pagesOf(getDoc(sid, doc.id)!)[0].id);

    // Re-render with updated doc and duplicate / add / delete via footer
    mount(createElement(PagesModule, { sessionId: sid, doc: getDoc(sid, doc.id)! }));
    act(() => { el.querySelector<HTMLButtonElement>('button[aria-label="Add page"]')!.click(); });
    expect(pagesOf(getDoc(sid, doc.id)!)).toHaveLength(3);

    mount(createElement(PagesModule, { sessionId: sid, doc: getDoc(sid, doc.id)! }));
    act(() => { el.querySelector<HTMLButtonElement>('button[aria-label="Delete active page"]')!.click(); });
    expect(pagesOf(getDoc(sid, doc.id)!)).toHaveLength(2);

    // Canva-style discrete headers on canvas + single label (no duplicate canvas fillText)
    const stagePagesSrc = readFileSync('src/components/designer/stagePages.ts', 'utf8');
    const stageCanvasSrc = readFileSync('src/components/designer/stageCanvas.ts', 'utf8');
    expect(stagePagesSrc).toMatch(/if\s*\(opts\.showLabels\)\s*\{/);
    expect(stageCanvasSrc).toMatch(/drawPageChrome\(ctx,\s*doc,\s*view,\s*\{\s*\.\.\.pageOpts,\s*showLabels:/);

    mount(createElement(DocPageActions, { sessionId: sid, doc: getDoc(sid, doc.id)!, view: { x: 40, y: 40, zoom: 0.4 }, size: { w: 1200, h: 800 } }));
    const headers = el.querySelectorAll('.doc-page-actions');
    expect(headers).toHaveLength(2);
    expect(el.querySelector('.doc-page-actions.is-active button[aria-label="New page"]')).toBeTruthy();
    expect(el.querySelector('.doc-page-actions.is-active button[aria-label="Duplicate page"]')).toBeTruthy();
    expect(el.querySelector('.doc-page-actions.is-active button[aria-label="Page actions"]')).toBeTruthy();

    // P1(2a): Page panned completely offscreen above (bottomY < 0) renders no header
    mount(createElement(DocPageActions, { sessionId: sid, doc: getDoc(sid, doc.id)!, view: { x: 40, y: -2000, zoom: 1 }, size: { w: 1200, h: 800 } }));
    expect(el.querySelectorAll('.doc-page-actions')).toHaveLength(0);

    // P1(2b): Page 1 panned partially offscreen left (rawLeft < 0, rawRight > 0) clamps width strictly to visRight - visLeft
    mount(createElement(DocPageActions, { sessionId: sid, doc: getDoc(sid, doc.id)!, view: { x: -900, y: 40, zoom: 1 }, size: { w: 1200, h: 800 } }));
    const p1Header = el.querySelector('.doc-page-actions') as HTMLElement | null;
    expect(p1Header).toBeTruthy();
    const p1RightEdge = parseFloat(p1Header!.style.left) + parseFloat(p1Header!.style.width);
    expect(p1RightEdge).toBeLessThanOrEqual(180);

    // P1(3): PagesModule.css allows vertical touch scrolling (touch-action: pan-y)
    const pagesCss = readFileSync('src/components/designer/PagesModule.css', 'utf8');
    expect(pagesCss).toMatch(/\.pages-mod-tile\s*\{[^}]*touch-action:\s*pan-y;/);
    expect(pagesCss).not.toMatch(/\.pages-mod-tile\s*\{[^}]*touch-action:\s*none;/);

    // P1(1): Drag-to-reorder reorders pages and suppresses trailing click so active page / fitBox does not jump
    mount(createElement(PagesModule, { sessionId: sid, doc: getDoc(sid, doc.id)! }));
    const curPages = pagesOf(getDoc(sid, doc.id)!);
    const activeBeforeDrag = getDoc(sid, doc.id)!.activePageId;
    const activeNameBeforeDrag = activePageOf(getDoc(sid, doc.id)!).name;
    const inactiveIdx = curPages[0].id === activeBeforeDrag ? 1 : 0;
    const dragTiles = el.querySelectorAll<HTMLDivElement>('.pages-mod-tile');
    const targetTile = dragTiles[inactiveIdx];
    const startX = inactiveIdx === 0 ? 50 : 150;
    const endX = inactiveIdx === 0 ? 220 : 10;
    expect(activeBeforeDrag).not.toBe(curPages[inactiveIdx].id);
    targetTile.setPointerCapture = vi.fn();
    vi.spyOn(dragTiles[0], 'getBoundingClientRect').mockReturnValue({ left: 0, right: 100, top: 0, bottom: 100, width: 100, height: 100, x: 0, y: 0, toJSON: () => {} });
    vi.spyOn(dragTiles[1], 'getBoundingClientRect').mockReturnValue({ left: 110, right: 210, top: 0, bottom: 100, width: 100, height: 100, x: 110, y: 0, toJSON: () => {} });
    const ptr = (type: string, props: Record<string, unknown>) => Object.assign(new Event(type, { bubbles: true }), props);
    act(() => {
      targetTile.dispatchEvent(ptr('pointerdown', { button: 0, clientX: startX, clientY: 50, pointerId: 1, pointerType: 'mouse' }));
      targetTile.dispatchEvent(ptr('pointermove', { buttons: 1, clientX: endX, clientY: 50, pointerId: 1, pointerType: 'mouse' }));
      targetTile.dispatchEvent(ptr('pointerup', { button: 0, clientX: endX, clientY: 50, pointerId: 1, pointerType: 'mouse' }));
      targetTile.click();
    });
    expect(pagesOf(getDoc(sid, doc.id)!).map((p) => p.name)).toEqual(['Page 2', 'Page 1']);
    expect(activePageOf(getDoc(sid, doc.id)!).name).toBe(activeNameBeforeDrag);
  });

  it('Bug 2: layer-thumb-wrap uses theme tokens (no dark hardcoded hex) and layer names stay visible in narrow panel', () => {
    const designerCss = readFileSync('src/styles/designer.css', 'utf8');
    const modularCss = readFileSync('src/styles/right-panel-modular.css', 'utf8');

    const thumbRule = designerCss.match(/\.layer-thumb-wrap\s*\{[^}]*\}/)?.[0] ?? '';
    expect(thumbRule).toContain('var(--surface-2)');
    expect(thumbRule).toContain('color-mix(');
    expect(thumbRule).not.toMatch(/#2a2a30|#34343b/i);

    expect(modularCss).toMatch(/\.layers-module-wrap\s*\{[^}]*container-type:\s*inline-size;[^}]*container-name:\s*layers;/);
    expect(modularCss).toMatch(/\.layers-module-wrap \.layer-row\.is-active > \.layer-select\s*\{[^}]*flex:\s*0 0 auto;/);
    expect(modularCss).toMatch(/\.layers-module-wrap \.layer-info \.layer-name[\s\S]*?\{[^}]*flex:\s*0 0 auto;/);

    const sid = useStore.getState().activeSessionId;
    const doc = createDoc('Layers Test', 400, 400);
    const l1 = newRasterLayer('Background', { x: 0, y: 0, width: 400, height: 400 }, { width: 400, height: 400 });
    const l2 = newVectorLayer('Foreground Shapes', []);
    doc.layers = [l1, l2];
    doc.activeLayerId = l2.id;
    addDoc(sid, doc);

    const el = mount(createElement(LayersModule, {
      sessionId: sid,
      doc: getDoc(sid, doc.id)!,
      onOpenFx: () => {},
      onRestoreLayout: () => {},
    }));
    expect(el.querySelector<HTMLInputElement>('.layer-row.is-active .layer-name-inline')?.value).toBe('Foreground Shapes');
    expect(el.querySelector('.layer-row:not(.is-active) .layer-name')?.textContent).toBe('Background');
  });

  it('Bug 3: Blend mode uses themed InlineSelect popover instead of native select and fits narrow appearance row', () => {
    const connectedCss = readFileSync('src/styles/designer-connected.css', 'utf8');
    expect(connectedCss).toMatch(/\.layer-appearance \.prop-row\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1\.25fr\)\s+minmax\(0,\s*1fr\);/);

    const sid = useStore.getState().activeSessionId;
    const doc = createDoc('Blend Test', 400, 400);
    const l1 = newRasterLayer('Paint', { x: 0, y: 0, width: 400, height: 400 }, { width: 400, height: 400 });
    doc.layers = [l1];
    doc.activeLayerId = l1.id;
    addDoc(sid, doc);

    const el = mount(createElement(LayersModule, {
      sessionId: sid,
      doc: getDoc(sid, doc.id)!,
      onOpenFx: () => {},
      onRestoreLayout: () => {},
    }));

    expect(el.querySelector('.layer-appearance select')).toBeNull();
    const blendBtn = el.querySelector<HTMLButtonElement>('.layer-appearance button.opt.opt-pick[aria-haspopup="listbox"]');
    expect(blendBtn).toBeTruthy();
    expect(blendBtn!.textContent).toContain('Blend');
    expect(blendBtn!.textContent).toContain('normal');

    act(() => { blendBtn!.click(); });
    const multiplyOpt = [...document.querySelectorAll<HTMLButtonElement>('[role="listbox"] [role="option"]')].find((b) => b.textContent?.includes('multiply'));
    expect(multiplyOpt).toBeTruthy();
    act(() => { multiplyOpt!.click(); });
    expect(getDoc(sid, doc.id)!.layers[0].blend).toBe('multiply');
  });

  it('Bug 4 & Bug 5: is-side-toolbar reserves safe margins with horizontal scroll and hide-prompt pill never overlaps quick bar', () => {
    const stripCss = readFileSync('src/styles/contextual-strip.css', 'utf8');
    const toolDockCss = readFileSync('src/styles/tool-dock.css', 'utf8');
    const textBarCss = readFileSync('src/components/designer/TextQuickBar.css', 'utf8');

    expect(toolDockCss).toMatch(/\.tool-dock-strip\s*\{[^}]*overflow-x:\s*auto;/);
    expect(toolDockCss).toMatch(/\.ws-designer \.composer-dock\.is-side-toolbar \.tool-dock-stack\.is-fixed\s*\{[^}]*min-width:\s*0;[^}]*transform:\s*none;/);
    expect(textBarCss).toMatch(/\.tool-dock-variants\.is-quick \.text-rich-bar\s*\{[^}]*width:\s*max-content;[^}]*max-width:\s*100%;[^}]*min-width:\s*0;/);

    expect(stripCss).toMatch(/\.ws-designer:has\(\.designer-side:not\(\.is-side-right\)\) \.composer-dock\.dock-designer\.is-side-toolbar\s*\{\s*--dock-left:\s*4\.75rem;\s*\}/);
    expect(stripCss).toMatch(/\.ws-designer:has\(\.panel-side-left\):has\(\.designer-side\.is-side-right\) \.composer-dock\.dock-designer\.is-side-toolbar\s*\{\s*--dock-right:\s*4\.75rem;\s*\}/);
    expect(stripCss).toMatch(/\.ws-designer \.dock-designer \.composer:has\(\.composer-tools-bar\)\.is-prompt-hidden\s*\{\s*width:\s*100%;\s*\}/);
    expect(stripCss).toMatch(/\.ws-designer \.dock-designer \.composer\.is-prompt-hidden \.tool-dock-stack\.is-fixed\s*\{[^}]*left:\s*auto;[^}]*right:\s*2\.9375rem;[^}]*transform:\s*none;/);
  });

  it('Bug 6: PropertiesModule uses singular text for 1 stroke and wraps/styles delegated cards cleanly', () => {
    const modularCss = readFileSync('src/styles/right-panel-modular.css', 'utf8');
    expect(modularCss).toMatch(/\.panel-props-delegated\s*\{[^}]*flex-wrap:\s*wrap;/);
    expect(modularCss).toMatch(/\.panel-props-delegated \.link\s*\{[^}]*border-radius:\s*var\(--r-full\);[^}]*white-space:\s*nowrap;/);

    const sid = useStore.getState().activeSessionId;
    const doc = createDoc('Props Test', 400, 400);
    const s1 = newStroke([[0, 0, 0.5], [20, 20, 0.5]], { ...DEFAULT_STROKE_STYLE }, false);
    const v1: VectorLayer = { ...newVectorLayer('Stroke 1', []), strokes: [s1] };
    doc.layers = [v1];
    doc.activeLayerId = v1.id;
    addDoc(sid, doc);

    const el = mount(createElement(PropertiesModule, {
      sessionId: sid,
      doc: getDoc(sid, doc.id)!,
      transformOpen: true,
    }));

    expect(el.textContent).not.toContain('all 1 strokes');
    expect(el.textContent).toContain('No stroke picked: changes apply to this stroke. Pick it with Edit to style it.');
    const delegated = el.querySelector('.panel-props-delegated');
    expect(delegated?.textContent).toContain('Geometry in Transform & Page');
    expect(delegated?.querySelector('button.link')?.textContent).toBe('Focus Transform');

    const s2 = newStroke([[10, 10, 0.5], [40, 40, 0.5]], { ...DEFAULT_STROKE_STYLE }, false);
    const doc2 = createDoc('Props Multi', 400, 400);
    const v2: VectorLayer = { ...newVectorLayer('Strokes 2', []), strokes: [s1, s2] };
    doc2.layers = [v2];
    doc2.activeLayerId = v2.id;
    addDoc(sid, doc2);
    mount(createElement(PropertiesModule, { sessionId: sid, doc: getDoc(sid, doc2.id)! }));
    expect(el.textContent).toContain('all 2 strokes');
  });

  it('Bug 7: narrow panel wraps layer actions without clipping and compacts module header to avoid Pr… truncation', () => {
    const outlineCss = readFileSync('src/components/designer/OutlinePanel.css', 'utf8');
    const modularCss = readFileSync('src/styles/right-panel-modular.css', 'utf8');
    const polishCss = readFileSync('src/styles/studio-polish.css', 'utf8');

    expect(outlineCss).toMatch(/\.layers-module-wrap \.layer-actions\s*\{[^}]*flex-wrap:\s*wrap;[^}]*overflow:\s*visible;/);
    expect(outlineCss).toMatch(/\.layer-actions-group\s*\{[^}]*flex-wrap:\s*wrap;[^}]*min-width:\s*0;/);
    expect(outlineCss).toMatch(/\.layer-actions-end\s*\{[^}]*margin-left:\s*auto;/);

    expect(modularCss).toMatch(/\.dock-module-actions \.icon-btn-sm,\s*\.dock-module-grip\s*\{[^}]*width:\s*1\.375rem;/);
    expect(polishCss).toMatch(/\.dock-module-head\s*\{[^}]*padding:\s*0 0\.25rem 0 0\.375rem;/);
  });
});
