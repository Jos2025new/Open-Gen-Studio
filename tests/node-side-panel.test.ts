// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { act, createElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

vi.mock('@xyflow/react', () => ({ Panel: ({ children, className }: { children: ReactNode; className?: string }) => createElement('div', { className }, children) }));
vi.mock('../src/components/chat/FeedList', () => ({ FeedList: () => createElement('div', { className: 'feed-mock' }), NoticeView: () => createElement('button', null, 'Undo') }));
vi.mock('../src/components/node/ResultSummary', () => ({ ResultSummary: () => createElement('div', { className: 'info-mock' }) }));
vi.mock('../src/components/composer/Composer', () => ({ AttachStrip: () => null, SendDirect: ({ kind }: { kind: string }) => createElement('button', { className: 'send-mock' }, `Generate ${kind}`) }));
vi.mock('../src/components/composer/DesignerTargetChip', () => ({ DesignerTargetChip: () => createElement('span', { className: 'target-mock' }, 'New layer') }));
vi.mock('../src/components/composer/MediaControls', () => ({ ModelChip: ({ kind }: { kind: string }) => createElement('span', { className: 'model-mock' }, kind), MediaControls: () => null }));
vi.mock('../src/lib/idb', () => ({ stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined }, cacheDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined } }));
import { CornerButtons, NodeSide, useCorner } from '../src/components/node/NodeSide';
import { DesignerCorner } from '../src/components/designer/DesignerSideFrame';
import { setNodeSelection } from '../src/engine/flow/selection';
import { useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (typeof globalThis.ResizeObserver === 'undefined') {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
const initial = useStore.getState();
const id = initial.activeSessionId;
afterEach(() => {
  document.body.innerHTML = '';
  useStore.setState(initial, true);
  useCorner.setState({ view: 'create', open: false });
});

const setSession = (patch: object) => useStore.setState({ sessions: { ...initial.sessions, [id]: { ...initial.sessions[id], ...patch } as never } });
const user = { id: 'u', createdAt: 0, type: 'user', text: 'hello', attachments: [] };

function mount() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(createElement('div', null, createElement('nav', { className: 'tools' }, createElement(CornerButtons, { sessionId: id })), createElement(NodeSide, { sessionId: id }))));
  return { host, root, click: (sel: string) => act(() => host.querySelector<HTMLElement>(sel)?.click()) };
}

it('Create and Conversation live in the toolbox: each opens its view, the same button or the X closes it; closed, nothing shows', () => {
  const { host, root, click } = mount();
  expect([...host.querySelectorAll('.tools button')].map((b) => b.getAttribute('aria-label'))).toEqual(['Create', 'Conversation']);
  expect(host.querySelector('.node-side')).toBeNull();
  click('.tools [aria-label="Create"]');
  expect(host.querySelector('.side-create')).not.toBeNull();
  expect(host.querySelector('.side-title')?.textContent).toBe('Create');
  expect(host.querySelector('.tools [aria-label="Create"]')?.getAttribute('aria-pressed')).toBe('true');
  click('.tools [aria-label="Conversation"]');
  expect(host.querySelector('.side-title')?.textContent).toBe('Conversation');
  click('.tools [aria-label="Conversation"]');
  expect(host.querySelector('.node-side')).toBeNull();
  click('.tools [aria-label="Create"]');
  click('[aria-label="Close panel"]');
  expect(host.querySelector('.node-side')).toBeNull();
  act(() => root.unmount());
});

it('Create uses the prompt box’s own state: kind, prompt and Generate are linked', () => {
  useStore.setState({ composer: { ...initial.composer, mode: 'agent', text: '' } });
  const { host, root, click } = mount();
  click('.tools [aria-label="Create"]');
  expect(host.querySelector('.side-kind-pill')?.textContent).toContain('Image');
  click('.side-kind-pill');
  expect(document.body.querySelector('.side-kind.is-active')?.textContent).toContain('Image');
  act(() => [...document.body.querySelectorAll<HTMLElement>('.side-kind')].find((b) => b.textContent?.includes('Video'))?.click());
  expect(useStore.getState().composer.mode).toBe('video');
  expect(host.querySelector('.model-mock')?.textContent).toBe('video');
  expect(host.querySelector('.send-mock')?.textContent).toBe('Generate video');
  act(() => useStore.setState({ composer: { ...useStore.getState().composer, text: 'a red fox' } }));
  expect(host.querySelector<HTMLTextAreaElement>('.side-prompt')?.value).toBe('a red fox');
  act(() => root.unmount());
});

it('with a Nodes conversation it opens on it; before any, the Conversation view holds the notices (Undo)', () => {
  setSession({ feed: [{ id: 'n', createdAt: 0, type: 'notice', workspace: 'node', undoNodes: { nodes: [], edges: [] } }] });
  const first = mount();
  first.click('.tools [aria-label="Conversation"]');
  expect(first.host.textContent).toContain('Undo');
  act(() => first.root.unmount());
  setSession({ feed: [{ ...user, workspace: 'node', mode: 'agent' }] });
  const second = mount();
  expect(second.host.querySelector('.side-body .feed-mock')).not.toBeNull();
  act(() => second.root.unmount());
});

it('one selected node with a result shows its details; closing them returns to the open view', () => {
  const asset = { id: 'a1', kind: 'image', mime: 'image/png', width: 8, height: 8, sessionId: id, origin: 'upload', createdAt: 0 };
  const node = { id: 'nd1', position: { x: 0, y: 0 }, data: { kind: 'asset', title: 'Ref', assetId: 'a1' } };
  useStore.setState({ assets: { a1: asset } as never });
  setSession({ feed: [{ ...user, workspace: 'node', mode: 'agent' }], graph: { ...initial.sessions[id].graph, nodes: [node] } });
  act(() => setNodeSelection(id, ['nd1']));
  const { host, root, click } = mount();
  expect(host.querySelector('.side-title')?.textContent).toBe('Ref');
  expect(host.querySelector('.tools .canvas-nav-badge')?.textContent).toBe('1');
  expect(host.querySelector('.side-body .info-mock')).not.toBeNull();
  click('[aria-label="Close details"]');
  expect(host.querySelector('.side-body .feed-mock')).not.toBeNull();
  act(() => { setNodeSelection(id, []); root.unmount(); });
});

it('Nodes keeps the floating prompt box; Create attaches through its picker; the corner stays clear of it', () => {
  const composer = readFileSync('src/components/composer/Composer.tsx', 'utf8');
  expect(composer).toMatch(/\{workspace !== 'chat' && workspace !== 'node' \? <ThreadPeek workspace=\{workspace\} \/> : null\}/);
  expect(composer).toMatch(/\}, \[text, mode, showTools, workspace, promptWidth\]\);/);
  expect(composer).toMatch(/window\.addEventListener\('ogs:attach', pick\)/);
  expect(readFileSync('src/components/node/NodeSide.tsx', 'utf8')).toMatch(/window\.dispatchEvent\(new Event\('ogs:attach'\)\)/);
  expect(readFileSync('src/components/node/SelectionPanel.tsx', 'utf8')).toMatch(/<NodeSide sessionId=\{sessionId\} \/>/);
  const css = readFileSync('src/styles/node-side.css', 'utf8');
  expect(readFileSync('src/styles/prompt-box.css', 'utf8')).toMatch(/\.composer-dock\.dock-node::before \{ content: ''[^}]*inset: -0\.75rem 0 -2\.5rem; background: var\(--bg-canvas\); pointer-events: none; \}/);
  expect(readFileSync('src/components/node/CanvasNavigation.tsx', 'utf8')).toMatch(/\{add\}\s*\{omni \? null : <CornerButtons sessionId=\{sessionId\} \/>\}\s*<span className="canvas-nav-sep" \/>/);
  expect(css).toMatch(/body:has\(\.canvas-nav-pop, \.node-lib-pop\) \.react-flow__panel\.node-side, \.react-flow:has\(\.canvas-map\) \.react-flow__panel\.node-side \{ display: none; \}/);
  const node = readFileSync('src/styles/node.css', 'utf8');
  expect(node).toMatch(/:root \{ --canvas-pop-gap: 0\.375rem; \}/);
  expect(node).toMatch(/\.popover\.node-lib-pop, \.popover\.canvas-nav-pop, \.popover\.designs-pop \{ margin-left: calc\(var\(--canvas-pop-gap\) - 1px\); border-color: var\(--panel-line\); border-radius: var\(--toolbar-radius\); \}/);
  expect(css).toMatch(/\.react-flow__panel\.node-side \{ left: calc\(var\(--control-h\) \+ 2 \* var\(--toolbar-padding\) \+ 0\.125rem \+ var\(--canvas-pop-gap\)\);/);
  expect(css).toMatch(/\.react-flow__panel\.node-side \{[^}]*max-height: calc\(100% - var\(--composer-height, 7\.5rem\) - 3\.75rem\);[^}]*border: 1px solid var\(--bar-line\); border-radius: var\(--toolbar-radius\)/);
});

it('the selected result is a compact card: model, prompt, inputs, settings chips, then Reusar · Copy · All details on one line', () => {
  const src = readFileSync('src/components/node/ResultSummary.tsx', 'utf8');
  const order = ['rs-line"><Layers', 'rs-prompt', 'rs-inputs', 'rs-chips', 'rs-actions', '<ReuseButton', 'icon={Copy}', 'All details <ChevronDown', '{more ? <GenerationInfo'].map((t) => src.indexOf(t));
  expect(order.every((i) => i > 0)).toBe(true);
  expect([...order].sort((a, b) => a - b)).toEqual(order);
  expect(src).toContain('className="cc-mini num"');
  expect(readFileSync('src/styles/node-side.css', 'utf8')).toMatch(/\.react-flow__panel\.node-side\.has-result \{ width: min\(17\.5rem/);
});

it('Create uses the grid icon; Auto layout in the toolbox uses the tidy-blocks icon (not the Nodes icon), so the two never look alike', () => {
  expect(readFileSync('src/components/node/NodeSide.tsx', 'utf8')).toMatch(/<IconButton icon=\{LayoutGrid\} label="Create"/);
  const nav = readFileSync('src/components/node/CanvasNavigation.tsx', 'utf8');
  expect(nav).toMatch(/<IconButton icon=\{LayoutDashboard\} label="Auto layout"/);
  expect(nav).not.toContain('Workflow');
  expect(nav).not.toContain('LayoutGrid');
});

it('the Designer side toolbox opens the same panel: Create offers only Image (with the target layer), Conversation shows its thread', () => {
  setSession({ feed: [{ ...user, workspace: 'designer' }] });
  useStore.setState({ composer: { ...initial.composer, mode: 'image', text: '' } });
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(createElement('div', null, createElement('nav', { className: 'tools' }, createElement(CornerButtons, { sessionId: id, space: 'designer' })), createElement(DesignerCorner, { sessionId: id }))));
  expect(host.querySelector('.designer-corner')).toBeNull();
  expect(host.querySelector('.tools .canvas-nav-badge')?.textContent).toBe('1');
  act(() => host.querySelector<HTMLElement>('.tools [aria-label="Create"]')?.click());
  const kindPill = host.querySelector<HTMLButtonElement>('.designer-corner .side-kind-pill');
  expect(kindPill).not.toBeNull();
  act(() => kindPill?.click());
  expect([...document.body.querySelectorAll<HTMLButtonElement>('.side-kind')].map((b) => `${b.textContent?.trim()}${b.disabled ? ' off' : ''}`)).toEqual(['Image', 'Video off', 'Audio off', '3D off']);
  expect(host.querySelector('.designer-corner .side-prompt')).not.toBeNull();
  act(() => document.body.querySelector<HTMLElement>('.side-kind')?.click());
  expect(useStore.getState().ui.designerDock).not.toBe('prompt');
  expect(host.querySelector('.designer-corner')).not.toBeNull();
  act(() => host.querySelector<HTMLElement>('.tools [aria-label="Conversation"]')?.click());
  expect(document.querySelector('.designer-corner .feed-mock')).not.toBeNull();
  act(() => root.unmount());
});

it('in the Designer the panel lives in the toolbox (bar or side), gives way to its popups and replaces the Conversation card', () => {
  const palette = readFileSync('src/components/designer/ToolPalette.tsx', 'utf8');
  expect(palette).toMatch(/<DesignsButton [^>]*\/>\s*<CornerButtons sessionId=\{settings\.sessionId\} space="designer" \/>/);
  expect(palette).toMatch(/<\/div>\s*<DesignerCorner sessionId=\{settings\.sessionId\}[^>]*\/>/);
  const css = readFileSync('src/styles/designer-side.css', 'utf8');
  // In the bar the panel opens above it, at its left, and the tool options give way; at the side it gives way to the tool cards.
  expect(css).toMatch(/\.composer-tools-bar \.node-side\.designer-corner \{ left: 0; top: auto; bottom: calc\(100% \+ var\(--canvas-pop-gap\)\); \}/);
  expect(css).toMatch(/\.composer:has\(\.designer-corner\) \.designer-dock-options \.tool-dock-stack \{ display: none; \}/);
  expect(css).toMatch(/\.designer-side:has\(\.tool-dock-stack > \*\) \.designer-corner, body:has\(\.designs-pop\) \.designer-corner \{ display: none; \}/);
  expect(css).toMatch(/\.ws-designer:has\(\.designer-side, \.designer-dock-start\) :is\(\.thread-peek, \.thread-peek-folded\) \{ display: none; \}/);
});
