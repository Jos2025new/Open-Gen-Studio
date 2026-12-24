import { readFileSync } from 'node:fs';
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TopBar } from '../src/components/shell/TopBar';
import { setUi, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
let root: Root | undefined;
const firstSession = useStore.getState().activeSessionId;
afterEach(() => { act(() => root?.unmount()); root = undefined; document.body.innerHTML = ''; useStore.setState({ activeSessionId: firstSession }); });

/** Mounts the bar and returns its markup. Zustand reads the live state only on the client, so SSR would show the initial state. */
function mount(home: boolean): HTMLElement {
  setUi({ home });
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(createElement(TopBar, { slotRef: () => undefined })));
  return host;
}

describe('top bar on Home', () => {
  it('keeps the compact [⋮] status menu on Home and drops the breadcrumb', () => {
    const host = mount(true);
    expect(host.querySelector('.ws-tag')).toBeNull();
    const more = host.querySelector('.topbar-more-btn') as HTMLButtonElement;
    expect(more).not.toBeNull();
    expect(more.getAttribute('aria-label')).toBe('Control center');
    expect(more.getAttribute('aria-expanded')).toBe('false');
  });
  it('on Home the Designer save state is not shown', () => {
    setUi({ workspace: 'designer' });
    const host = mount(true);
    expect(host.textContent).not.toMatch(/Saved|Saving|Unsaved/);
    act(() => root!.unmount()); root = undefined; setUi({ workspace: 'chat' });
  });
  it('on Home the duplicate topbar-home-tabs strip is omitted (sidebar and Studio Hub own navigation)', () => {
    expect(mount(true).querySelector('.topbar-left .topbar-home-tabs')).toBeNull();
    act(() => root!.unmount()); root = undefined;
    expect(mount(false).querySelector('.topbar-home-tabs')).toBeNull();
  });
  it('Sessions and Library under Home are flat: no frame, corner or shadow', () => {
    expect(readFileSync('src/styles/home.css', 'utf8')).toMatch(/:root \.side-panel\.home-embed \{[^}]*border: 0; border-radius: 0; background: var\(--bg-canvas\); box-shadow: none;/);
  });
  it('Sessions and Library under Home use Home\'s scale: cards at least 200 px, Home\'s gap, and its left edge', () => {
    const css = readFileSync('src/styles/home.css', 'utf8');
    expect(css).toMatch(/\.home-embed \.sessions\.layout-card \.session-list \{ grid-template-columns: repeat\(auto-fill, minmax\(max\(12\.5rem,[^}]*gap: 0\.75rem; \}/);
    expect(css).toMatch(/:root \.side-panel\.home-embed \{ width: auto; margin: 0 -0\.75rem; \}/);
    for (const f of ['src/components/gallery/GalleryPanel.tsx', 'src/components/gallery/GeneratedAssets.tsx']) expect(readFileSync(f, 'utf8')).toContain('rowHeightFor((expanded ? 10 : 7) - cols + (embedded ? 1 : 0))');
  });
  it('the [⋮] menu opens Connected providers on Home', () => {
    const host = mount(true);
    act(() => (host.querySelector('.topbar-more-btn') as HTMLButtonElement).click());
    expect(host.querySelector('.topbar-more-btn')?.getAttribute('aria-expanded')).toBe('true');
    const connItem = document.querySelector('.topbar-touch-menu [role="menuitem"]') as HTMLButtonElement;
    act(() => connItem.click());
    expect(document.querySelector('.provider-connections-popover')).not.toBeNull();
  });
  it('outside Home the right side keeps only [⋮] status/session menu, Studio board, and end slot', () => {
    setUi({ workspace: 'chat' });
    const host = mount(false);
    expect(host.querySelector('.ws-tag')).toBeNull();
    expect(host.querySelector('[aria-label="Switch session"]')).not.toBeNull();
    expect(host.querySelector('.topbar-right > .topbar-more-btn')).not.toBeNull();
    expect(host.querySelector('.topbar-right > .studio-reopen-btn')).not.toBeNull();
    expect(host.querySelector('.topbar-right > #workspace-actions-end')).not.toBeNull();
    expect(host.querySelector('[aria-label="New session"]')).toBeNull();
    act(() => (host.querySelector('.topbar-more-btn') as HTMLButtonElement).click());
    const menuItems = [...document.querySelectorAll('.topbar-touch-menu [role="menuitem"]')].map((el) => el.textContent);
    expect(menuItems.some((t) => t?.includes('Session info & spending'))).toBe(true);
    expect(menuItems.some((t) => t?.includes('Generations'))).toBe(true);
    expect(menuItems).toContain('Rename');
    expect(menuItems).toContain('Delete');
  });
  it('outside Home the duplicate Home icon is omitted from the top bar (Home lives in the left sidebar)', () => {
    setUi({ workspace: 'node' });
    const host = mount(false);
    expect(host.querySelector('.topbar-home')).toBeNull();
    expect(host.querySelector('.ws-tag')).toBeNull();
    expect(host.querySelector('[aria-label="Switch session"]')).not.toBeNull();
  });
  it('the Designer leaves the session switcher out: its bar starts at the back arrow and the document', () => {
    setUi({ workspace: 'designer' });
    expect(mount(false).querySelector('[aria-label="Switch session"]')).toBeNull();
  });
  it('on Home the Home button is absent', () => {
    const host = mount(true);
    expect(host.querySelector('.topbar-home')).toBeNull();
  });
  it('on Home a back pill names the workspace and the session', () => {
    const id = useStore.getState().activeSessionId;
    setUi({ workspace: 'chat' });
    useStore.setState((st) => ({ sessions: { ...st.sessions, [id]: { ...st.sessions[id], title: 'Logo ideas' } } }));
    const host = mount(true);
    const back = host.querySelector('.topbar-back') as HTMLButtonElement;
    expect(back.textContent).toContain('Logo ideas');
    expect(back.getAttribute('aria-label')).toBe('Back to Chat · Logo ideas');
    expect(back.getAttribute('title')).toBe('Back to Chat · Logo ideas');
  });
  it('clicking the back pill closes Home and keeps the workspace and session', () => {
    const id = useStore.getState().activeSessionId;
    setUi({ workspace: 'designer' });
    const host = mount(true);
    act(() => (host.querySelector('.topbar-back') as HTMLButtonElement).click());
    expect(useStore.getState().ui).toMatchObject({ home: false, workspace: 'designer' });
    expect(useStore.getState().activeSessionId).toBe(id);
  });
  it('the back pill is hidden with no active session', () => {
    useStore.setState({ activeSessionId: 'no-such-session' });
    const host = mount(true);
    expect(host.querySelector('.topbar-back')).toBeNull();
  });
  it('Escape on Home goes back, unless a field has focus', () => {
    const host = mount(true);
    const field = document.createElement('input');
    host.append(field);
    field.focus();
    act(() => { field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(useStore.getState().ui.home).toBe(true);
    const pill = host.querySelector('.topbar-back') as HTMLButtonElement;
    pill.focus();
    act(() => { pill.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(useStore.getState().ui.home).toBe(false);
  });
  it('the Home background rules exist', () => {
    const topbar = readFileSync('src/styles/topbar-groups.css', 'utf8');
    const home = readFileSync('src/styles/home.css', 'utf8');
    expect(topbar).toMatch(/\.topbar\.is-home\s*\{\s*background:\s*var\(--bg-canvas\)/);
    // The workspace under Home keeps its tools in the slot; Home hides them (Nodes showed Add node and Run all).
    expect(topbar).toMatch(/\.topbar\.is-home \.topbar-slot \{ display: none; \}/);
    expect(home).toMatch(/\.workspace \.home \{[^}]*background: var\(--bg-canvas\)/);
  });
});

