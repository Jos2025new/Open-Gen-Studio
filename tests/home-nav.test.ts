import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => Object.assign(globalThis, { window: { setTimeout, clearTimeout, addEventListener: () => undefined }, document: { addEventListener: () => undefined, visibilityState: 'visible' } }));
vi.mock('../src/lib/idb', () => ({ stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined }, cacheDb: { get: async () => undefined, set: async () => undefined } }));

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CREATE, SPACES, TOOLS_MAIN, TOOLS_MORE, openCreate, openHome, openSpace, openTool } from '../src/components/shell/navModel';
import { isListed } from '../src/lib/assetFilter';
import { HomeView, ToolsRow } from '../src/components/shell/HomeView';
import { SidebarNav } from '../src/components/shell/SidebarNav';
import { OPS, opsFor } from '../src/engine/ops';
import { useStore } from '../src/store/store';

const ui = () => useStore.getState().ui;

describe('navigation model', () => {
  it('every image, video and audio operation is a tool exactly once, none that need Sketch or several clips', () => {
    const ids = [...TOOLS_MAIN, ...TOOLS_MORE].map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    const expected = (['image', 'video', 'audio'] as const).flatMap((k) => opsFor(k).map((o) => o.id));
    expect([...ids].sort()).toEqual([...expected].sort());
    for (const id of ids) expect(OPS[id].viaSketch || OPS[id].multiInput).toBeFalsy();
  });
  it('Studio opens chat in agent mode; Canvas and Designer open their workspaces; all leave Home', () => {
    openHome();
    expect(ui().home).toBe(true);
    useStore.setState((s) => ({ composer: { ...s.composer, mode: 'image' } }));
    openSpace(SPACES[0]);
    expect(ui().home).toBe(false);
    expect(ui().workspace).toBe('chat');
    expect(useStore.getState().composer.mode).toBe('agent');
    openSpace(SPACES[1]);
    expect(ui().workspace).toBe('node');
    openSpace(SPACES[2]);
    expect(ui().workspace).toBe('designer');
  });
  it('Image, Video, Audio and 3D open the chat with that mode', () => {
    expect(CREATE.map((c) => c.id)).toEqual(['image', 'video', 'audio', 'model3d']);
    for (const c of CREATE) {
      openHome();
      openCreate(c);
      expect(useStore.getState().composer.mode).toBe(c.mode);
      expect(ui()).toMatchObject({ workspace: 'chat', home: false });
    }
  });
  it('a tool opens the Tools space with that operation selected', () => {
    openHome();
    openTool(TOOLS_MAIN[0]);
    expect(ui()).toMatchObject({ space: 'tools', toolOp: TOOLS_MAIN[0].id, home: false, workspace: 'chat' });
  });
  it('working copies are not listed', () => {
    expect(['generated', 'upload', 'design', 'frame'].every((origin) => isListed({ origin }))).toBe(true);
    expect(['sketch', 'mask', 'view3d'].some((origin) => isListed({ origin }))).toBe(false);
  });
});

describe('rendering', () => {
  it('Home has the hero, then Latest, Apps, Tools and For deeper work, each with one title and a quiet hint', () => {
    const html = renderToStaticMarkup(createElement(HomeView));
    const order = ['Latest', 'Apps', 'Tools', 'For deeper work'].map((label) => html.indexOf(`aria-label="${label}"`));
    expect(order.every((i) => i > html.indexOf('class="home-hero"'))).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toContain('class="home-hero"');
    for (const t of ['Image', 'Video', 'Audio', '3D']) expect(html).toMatch(new RegExp(`<span class="home-app-title">${t}</span>`));
    expect(html).toMatch(/<button type="button" class="home-app pc-inked t-model3d" aria-label="3D"/);
    expect(html).toMatch(/<span class="home-app-icon">/);
    for (const t of ['Canvas', 'Designer']) expect(html).toContain(`<span class="home-space-title">${t}</span>`);
    expect(html).toMatch(/<button type="button" class="home-space pc-inked" disabled="" aria-label="Projects — soon">/);
    expect(html).not.toContain('grid-area');
    expect(html).toContain('Make more with AI tools');
    expect(html).not.toContain('home-kicker');
    expect(html).toContain('<span class="home-hint">Edit what you already have</span>');
    expect(html).not.toContain('plan-kicker');
    expect(html).not.toContain('>Apps</div>');
  });
  it('Tools show tiles with a last "More"; expanded, the same grid ends in "Less"', () => {
    const collapsed = renderToStaticMarkup(createElement(ToolsRow));
    expect(collapsed.match(/class="home-tool[ "]/g)).toHaveLength(TOOLS_MAIN.length + 1);
    expect(collapsed).toMatch(/aria-expanded="false"[^>]*>.*>More</);
    const expanded = renderToStaticMarkup(createElement(ToolsRow, { defaultMore: true }));
    expect(expanded.match(/class="home-tool[ "]/g)).toHaveLength(TOOLS_MAIN.length + TOOLS_MORE.length + 1);
    expect(expanded).toMatch(/aria-expanded="true"[^>]*>.*>Less</);
  });
  it('the wide bar has Studio, Create, Library, collapsible Spaces, Designs, Brand Library and inline Sessions with text', () => {
    const html = renderToStaticMarkup(createElement(SidebarNav, { wide: true }));
    expect(html).toMatch(/class="nav-head"[^>]*aria-expanded="true"[^>]*><span>Spaces<\/span>/);
    for (const label of ['Studio', 'Create', 'Library', 'Designs', 'Brand Library', 'Sessions']) expect(html).toContain(label);
    const order = ['Studio', 'Create', 'Library', 'Canvas', 'Designer'].map((t) => html.indexOf(`>${t}<`));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
  it('the narrow bar shows Studio, Create, Library, the remaining spaces and library links as icons with no text of its own', () => {
    const html = renderToStaticMarkup(createElement(SidebarNav, { wide: false }));
    for (const s of ['Studio', 'Create', 'Library', 'Canvas', 'Designer', 'Omnicanvas · Node canvas', 'Designs', 'Brand Library']) {
      expect(html).toContain(`aria-label="${s}"`);
    }
    expect(html.match(/<button/g)).toHaveLength(8);
    expect(html.replace(/<[^>]+>/g, '')).toBe('');
  });
});
