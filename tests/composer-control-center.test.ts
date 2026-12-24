// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ComposerOptions } from '../src/components/composer/ComposerOptions';
import { ComposerStrip } from '../src/components/composer/ComposerChrome';
import { setComposer, setUi, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
const initialUi = useStore.getState().ui, initialComposer = useStore.getState().composer;
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); vi.stubGlobal('requestAnimationFrame', () => 0); vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }); });
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; useStore.setState({ ui: initialUi, composer: initialComposer }); vi.unstubAllGlobals(); });
const labels = (sel: string) => [...document.querySelectorAll(sel)].map((b) => b.textContent?.trim());
const byText = (sel: string, t: string) => [...document.querySelectorAll<HTMLElement>(sel)].find((b) => b.textContent?.trim() === t)!;
function openCenter() {
  const onAdd = vi.fn();
  act(() => root.render(createElement(ComposerOptions, { label: 'Attach images', disabled: false, onAdd, onAsset: () => {} })));
  act(() => host.querySelector<HTMLElement>('[aria-label="Control center"]')!.click());
  return onAdd;
}

describe('the "+" control center', () => {
  it('renders single-column accordion items, Agent, and Spaces', () => {
    openCenter();
    expect(labels('.control-center-list > button, .control-center-group-head')).toEqual(['Attach images', 'Library', 'Create', 'Agent', 'Spaces']);
  });
  it('attaching works directly, and clicking Create expands mode options inline', () => {
    const onAdd = openCenter();
    act(() => byText('.control-center-list button', 'Attach images').click());
    expect(onAdd).toHaveBeenCalled();
    act(() => host.querySelector<HTMLElement>('[aria-label="Control center"]')!.click());
    act(() => { byText('.control-center-group-head', 'Create').click(); });
    expect(labels('.control-center-group.is-open .control-center-group-body button')).toEqual(['Image', 'Video', 'Audio', '3D']);
  });
  it('Create and Agent change the mode; in Designer they open Conversation/Create without moving the toolbox off the bottom dock', () => {
    act(() => setUi({ workspace: 'designer', designerDock: 'tools' }));
    const opened: string[] = [];
    const onCorner = (e: Event) => opened.push((e as CustomEvent<string>).detail);
    window.addEventListener('ogs:designer-corner', onCorner);
    try {
      openCenter();
      act(() => byText('.control-center-list button', 'Agent').click());
      expect(useStore.getState().composer.mode).toBe('agent');
      expect(useStore.getState().ui.designerDock).toBe('tools');
      expect(opened).toEqual(['chat']);

      act(() => host.querySelector<HTMLElement>('[aria-label="Control center"]')!.click());
      act(() => { byText('.control-center-group-head', 'Create').click(); });
      act(() => byText('.control-center-group.is-open button', 'Image').click());
      expect(useStore.getState().composer.mode).toBe('image');
      expect(useStore.getState().ui.designerDock).toBe('tools');
      expect(opened).toEqual(['chat', 'create']);
    } finally {
      window.removeEventListener('ogs:designer-corner', onCorner);
    }
  });
  it('a space button changes the workspace', () => {
    act(() => setUi({ workspace: 'chat' }));
    openCenter();
    act(() => { byText('.control-center-group-head', 'Spaces').click(); });
    expect(labels('.control-center-group.is-open .control-center-group-body button')).toEqual(['Chat', 'Nodes', 'Designer', 'Omnicanvas']);
    act(() => byText('.control-center-group.is-open button', 'Nodes').click());
    expect(useStore.getState().ui.workspace).toBe('node');
  });
});

describe('the strip above the prompt', () => {
  it('renders 3-pill Agent bar and shows Brand, Skills, Workflows inside Options popover', () => {
    act(() => { setUi({ workspace: 'chat' }); setComposer({ mode: 'agent', skillId: null, workflowId: null }); });
    act(() => root.render(createElement(ComposerStrip)));
    expect(host.querySelector('.composer-media-bar.is-agent-bar')).not.toBeNull();
    expect(host.querySelector('.agent-mode')?.textContent).toContain('Auto');
    const optBtn = host.querySelector<HTMLButtonElement>('.agent-options-btn')!;
    expect(optBtn.textContent).toContain('Presets');
    act(() => optBtn.click());
    const popText = document.body.querySelector('.agent-options-pop')?.textContent ?? '';
    expect(popText).toContain('Skills');
    expect(popText).toContain('Workflows');
    expect(host.querySelector('.composer-agent-end')!.children.length).toBeGreaterThan(1);
  });
  it('hides AgentMode and Models in Designer workspace while keeping Options', () => {
    act(() => { setUi({ workspace: 'designer' }); setComposer({ mode: 'agent' }); });
    act(() => root.render(createElement(ComposerStrip)));
    expect(host.querySelector('.agent-mode')).toBeNull();
    expect(host.querySelector('.agent-options-btn')).not.toBeNull();
  });
  it('marks only the expanded accordion group as open', () => {
    act(() => root.render(createElement(ComposerOptions, { onAsset: () => undefined, onAdd: () => undefined, label: 'Attach', disabled: false } as never)));
    act(() => (host.querySelector('button') as HTMLButtonElement).click());
    expect(document.querySelectorAll('.control-center-group.is-open')).toHaveLength(0);
    act(() => { byText('.control-center-group-head', 'Library').click(); });
    expect(labels('.control-center-group.is-open .control-center-group-head')).toEqual(['Library']);
    expect(byText('.control-center-group.is-open button', 'Open Library')).toBeTruthy();
  });
});
