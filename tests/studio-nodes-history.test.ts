// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, Fragment, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Edge, EdgeChange, Node, NodeChange } from '@xyflow/react';

const flow = vi.hoisted(() => ({
  props: null as null | {
    nodes: Node[];
    edges: Edge[];
    children: ReactNode;
    onNodesChange(changes: NodeChange[]): void;
    onEdgesChange(changes: EdgeChange[]): void;
  },
}));

vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@xyflow/react')>();
  return {
    ...actual,
    ReactFlow(props: NonNullable<typeof flow.props>) {
      flow.props = props;
      return createElement(Fragment, null, props.children);
    },
    useReactFlow: () => ({
      fitView: vi.fn(), screenToFlowPosition: (p: { x: number; y: number }) => p,
      flowToScreenPosition: (p: { x: number; y: number }) => p,
      setViewport: vi.fn(), setCenter: vi.fn(), getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
      zoomIn: vi.fn(), zoomOut: vi.fn(), zoomTo: vi.fn(), getZoom: () => 1, getNodes: () => [],
    }),
    useOnViewportChange: () => {},
    useViewport: () => ({ x: 0, y: 0, zoom: 1 }),
    useConnection: () => false,
    useUpdateNodeInternals: () => () => {},
    useStore: (selector: (state: { transform: [number, number, number] }) => unknown) => selector({ transform: [0, 0, 1] }),
    Background: () => null,
    MiniMap: () => null,
    Panel: ({ children, className, role }: { children?: ReactNode; className?: string; role?: string }) => createElement('div', { className, role }, children),
    Handle: () => null,
    NodeToolbar: ({ children }: { children?: ReactNode }) => createElement('div', null, children),
  };
});

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
  peekAssetUrl: () => undefined,
  loadAssetUrl: async () => undefined,
}));

import { EmbeddedNodeCanvas } from '../src/components/node/NodeWorkspace';
import { useDeleteRequest } from '../src/components/node/LinkBar';
import type { Generation, GraphNode } from '../src/engine/types';
import { createSession, useStore } from '../src/store/store';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let host: HTMLDivElement;
let root: Root;
let sid: string;
const nodes = () => useStore.getState().sessions[sid].graph.nodes;
const press = (target: EventTarget, init: KeyboardEventInit) => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  act(() => { target.dispatchEvent(event); });
  return event;
};
const addNode = async (label: string) => {
  await act(async () => { document.querySelector<HTMLButtonElement>('button[aria-label="Add node…"]')!.click(); });
  const option = [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')]
    .find((el) => el.querySelector('.node-lib-text > span')?.textContent === label);
  expect(option).toBeDefined();
  await act(async () => { option!.click(); });
};

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  localStorage.clear();
  const session = createSession(`nodes-history-${Math.random()}`);
  sid = session.id;
  useStore.setState((s) => ({
    activeSessionId: sid,
    generations: {},
    sessions: { ...s.sessions, [sid]: { ...session, graph: { nodes: [], edges: [] }, feed: [] } },
  }));
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(createElement(EmbeddedNodeCanvas)));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('embedded Nodes history and keyboard scope', () => {
  it('adds nodes and travels exactly once only while the board owns focus', async () => {
    await addNode('Text');
    await addNode('Text');
    expect(nodes()).toHaveLength(2);

    const chat = document.createElement('textarea');
    document.body.append(chat);
    act(() => chat.focus());
    const outside = press(chat, { key: 'z', ctrlKey: true });
    expect(nodes()).toHaveLength(2);
    expect(outside.defaultPrevented).toBe(false);

    act(() => {
      document.querySelector('.node-canvas.is-embedded')!
        .dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    const undo = press(document.body, { key: 'z', ctrlKey: true });
    expect(nodes()).toHaveLength(1);
    expect(undo.defaultPrevented).toBe(true);

    const redo = press(document.body, { key: 'z', ctrlKey: true, shiftKey: true });
    expect(nodes()).toHaveLength(2);
    expect(redo.defaultPrevented).toBe(true);

    act(() => chat.focus());
    press(chat, { key: 'z', ctrlKey: true });
    expect(nodes()).toHaveLength(2);
    chat.remove();
  });

  it('blocks buttons and keyboard travel while a generation is running or queued', async () => {
    await addNode('Image');
    const id = nodes()[0].id;
    act(() => {
      useStore.setState((s) => ({
        generations: { job: { id: 'job', status: 'running', assetIds: [] } as unknown as Generation },
        sessions: {
          ...s.sessions,
          [sid]: {
            ...s.sessions[sid],
            graph: {
              ...s.sessions[sid].graph,
              nodes: s.sessions[sid].graph.nodes.map((n) => n.id === id
                ? { ...n, data: { ...n.data, generationId: 'job' } } as GraphNode
                : n),
            },
          },
        },
      }));
    });

    const undoButton = document.querySelector<HTMLButtonElement>('.studio-node-controls button[aria-label="Undo"]');
    expect(undoButton?.disabled).toBe(true);
    act(() => {
      document.querySelector('.node-canvas.is-embedded')!
        .dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    press(document.body, { key: 'z', ctrlKey: true });
    expect(nodes()).toHaveLength(1);
    expect(nodes()[0].data).toMatchObject({ generationId: 'job' });
  });

  it('asks contextual confirmation on Trash icon click ({ confirm: true }) while keyboard Delete stays immediate', async () => {
    await addNode('Text');
    await addNode('Text');
    expect(nodes()).toHaveLength(2);
    const [first, second] = nodes();

    let api!: ReturnType<typeof useDeleteRequest>;
    function Harness() {
      api = useDeleteRequest(sid, () => undefined);
      return api.card;
    }
    const hHost = document.createElement('div');
    document.body.append(hHost);
    const hRoot = createRoot(hHost);
    act(() => hRoot.render(createElement(Harness)));

    // Icon click: asks confirmation, Cancel keeps the node
    act(() => api.request([first.id], [], undefined, { confirm: true }));
    expect(nodes()).toHaveLength(2);
    const dialog = hHost.querySelector('[role="alertdialog"]');
    expect(dialog).not.toBeNull();
    const cancelBtn = [...hHost.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cancel')!;
    act(() => cancelBtn.click());
    expect(nodes()).toHaveLength(2);
    expect(hHost.querySelector('[role="alertdialog"]')).toBeNull();

    // Icon click again + confirm Delete removes the node
    act(() => api.request([first.id], [], undefined, { confirm: true }));
    const confirmBtn = [...hHost.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Delete')!;
    act(() => confirmBtn.click());
    expect(nodes()).toHaveLength(1);
    expect(nodes()[0].id).toBe(second.id);

    // Keyboard Delete (del.before): deletes immediately without dialog
    await act(async () => { await api.before({ nodes: [{ id: second.id }], edges: [] }); });
    expect(nodes()).toHaveLength(0);
    expect(hHost.querySelector('[role="alertdialog"]')).toBeNull();

    // Empty group with Trash icon ({ confirm: true }): shows group name, never "Remove 0 links?"
    act(() => {
      useStore.setState((s) => ({
        sessions: {
          ...s.sessions,
          [sid]: {
            ...s.sessions[sid],
            graph: { ...s.sessions[sid].graph, groups: [{ id: 'g-empty', title: 'Empty Frame', nodeIds: [] }] },
          },
        },
      }));
    });
    act(() => api.request(['g-empty'], [], undefined, { confirm: true }));
    const groupDialog = hHost.querySelector('[role="alertdialog"]');
    expect(groupDialog?.textContent).toContain('Delete Empty Frame?');
    expect(groupDialog?.textContent).not.toContain('0 links');
    const confirmGroup = [...hHost.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Delete')!;
    act(() => confirmGroup.click());
    expect(useStore.getState().sessions[sid].graph.groups ?? []).toHaveLength(0);

    act(() => hRoot.unmount());
    hHost.remove();
  });
});
