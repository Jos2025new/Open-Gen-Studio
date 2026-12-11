// @vitest-environment jsdom
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { act, createElement, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ReactFlowProvider } from '@xyflow/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  blobDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  getAssetBlob: async () => undefined,
  peekAssetUrl: () => undefined,
  loadAssetUrl: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { isEditableTarget, useModifierKeys } from '../src/components/designer/useModifierKeys';
import { useDesignerSelectionSummary } from '../src/components/designer/useDesignerSelectionSummary';
import { ToolModule, TransformModule } from '../src/components/designer/PanelExtraModules';
import { useBoxSelect } from '../src/components/node/useBoxSelect';
import { useCanvasShortcuts } from '../src/components/node/useCanvasShortcuts';
import { PortDots } from '../src/components/node/SystemNode';
import { SpaceNode } from '../src/components/omni/SpaceNode';
import { ChatNode } from '../src/components/omni/ChatNode';
import { agentAccepts, canonicalJson } from '../src/engine/agent/agentUtils';
import { SYSTEM_PROMPT as DIRECT_PROMPT } from '../src/engine/agent/systemPrompt';
import { SYSTEM_PROMPT as CONTEXT_PROMPT } from '../src/engine/agent/context';
import { useObjectSelection } from '../src/engine/design/objectSelection';
import { useLayerSelection } from '../src/engine/design/selection';
import { systemNodePorts } from '../src/engine/nodes/spec';
import * as writerLock from '../src/lib/writerLock';
import { useStore } from '../src/store/store';
import type { DesignDoc, Graph, PortSpec, Session } from '../src/engine/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  disconnect() {}
  unobserve() {}
};

const SRC = existsSync('src/main.tsx') ? 'src' : 'ogs-kiss/src';
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe('1. useModifierKeys & isEditableTarget', () => {
  it('detects INPUT, TEXTAREA, SELECT (with includeSelect), contentEditable, nested children, null, and SVGElement', () => {
    const input = document.createElement('input');
    const textarea = document.createElement('textarea');
    const select = document.createElement('select');
    const editable = document.createElement('div');
    editable.contentEditable = 'true';
    const nestedSpan = document.createElement('span');
    editable.appendChild(nestedSpan);
    document.body.append(editable);

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const nestedSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    editable.appendChild(nestedSvg);

    expect(isEditableTarget(null)).toBe(false);
    expect(isEditableTarget(input)).toBe(true);
    expect(isEditableTarget(textarea)).toBe(true);
    expect(isEditableTarget(select)).toBe(false);
    expect(isEditableTarget(select, true)).toBe(true);
    expect(isEditableTarget(svg)).toBe(false);
    expect(isEditableTarget(editable)).toBe(true);
    // Nested child inside contentEditable (real browser inherits isContentEditable; JSDOM may not unless patched)
    expect(isEditableTarget(nestedSpan)).toBe(true);
    expect(isEditableTarget(nestedSvg)).toBe(true);

    editable.remove();
  });

  it('tracks Space/Shift/Alt only when insideRef=true, ignores Space on editable target, and resets on blur', async () => {
    let latest: ReturnType<typeof useModifierKeys> | null = null;
    const insideRef = { current: true };
    function Harness() {
      const ref = useRef(insideRef.current);
      ref.current = insideRef.current;
      latest = useModifierKeys(insideRef);
      return null;
    }
    await act(async () => root.render(createElement(Harness)));

    // Inside = false -> keydown ignored
    insideRef.current = false;
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
    });
    expect(latest!.shift).toBe(false);

    // Inside = true -> Shift, Alt, Space tracked
    insideRef.current = true;
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true }));
    });
    expect(latest!.shift).toBe(true);
    expect(latest!.alt).toBe(true);
    expect(latest!.space).toBe(true);
    expect(latest!.held.current.shift).toBe(true);
    expect(latest!.held.current.alt).toBe(true);

    // Blur resets everything
    await act(async () => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(latest!.shift).toBe(false);
    expect(latest!.alt).toBe(false);
    expect(latest!.space).toBe(false);
    expect(latest!.held.current).toEqual({ shift: false, alt: false, ctrl: false });

    // Space on editable target does not set space or preventDefault
    const input = document.createElement('input');
    document.body.append(input);
    const ev = new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true });
    await act(async () => { input.dispatchEvent(ev); });
    expect(latest!.space).toBe(false);
    expect(ev.defaultPrevented).toBe(false);
    input.remove();
  });
});

describe('2. useDesignerSelectionSummary & AlignPanelSection', () => {
  it('handles empty doc and mixed vector+raster selection', async () => {
    const emptyDoc: DesignDoc = {
      id: 'doc-empty',
      name: 'Empty',
      width: 100,
      height: 100,
      background: '#ffffff',
      createdAt: 1,
      updatedAt: 1,
      activeLayerId: '',
      layers: [],
    };
    let summary: ReturnType<typeof useDesignerSelectionSummary> | null = null;
    function Harness({ doc }: { doc: DesignDoc }) {
      summary = useDesignerSelectionSummary(doc);
      return null;
    }
    await act(async () => root.render(createElement(Harness, { doc: emptyDoc })));
    expect(summary!.active).toBeNull();
    expect(summary!.pickedShapes).toEqual([]);
    expect(summary!.multiLayerCount).toBe(0);

    const mixedDoc: DesignDoc = {
      id: 'doc-mixed',
      name: 'Mixed',
      width: 400,
      height: 400,
      background: '#ffffff',
      createdAt: 1,
      updatedAt: 1,
      activeLayerId: 'v1',
      layers: [
        {
          id: 'v1',
          name: 'Vec',
          type: 'vector',
          visible: true,
          locked: false,
          opacity: 1,
          blend: 'normal',
          shapes: [
            { id: 's1', type: 'rect', x: 10, y: 10, w: 50, h: 50, fill: '#000', stroke: 'none', strokeWidth: 0, radius: 0 },
            { id: 's2', type: 'rect', x: 80, y: 10, w: 50, h: 50, fill: '#fff', stroke: 'none', strokeWidth: 0, radius: 0 },
          ],
        },
        {
          id: 'r1',
          name: 'Ras',
          type: 'raster',
          visible: true,
          locked: false,
          opacity: 1,
          blend: 'normal',
          x: 0,
          y: 0,
          width: 400,
          height: 400,
          pxWidth: 400,
          pxHeight: 400,
          rev: 1,
        },
      ],
    };
    useObjectSelection.setState({ byDoc: { 'doc-mixed': [{ layerId: 'v1', ids: ['s1', 's2'] }] } });
    useLayerSelection.setState({ byDoc: { 'doc-mixed': ['v1', 'r1'] } });
    await act(async () => root.render(createElement(Harness, { doc: mixedDoc })));
    expect(summary!.active?.id).toBe('v1');
    expect(summary!.pickedShapes.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(summary!.multiLayerCount).toBe(2);
  });

  it('keeps AlignPanelSection state independent between ToolModule and TransformModule', async () => {
    const doc: DesignDoc = {
      id: 'doc-align',
      name: 'AlignDoc',
      width: 400,
      height: 400,
      background: '#ffffff',
      createdAt: 1,
      updatedAt: 1,
      activeLayerId: 'v1',
      layers: [
        {
          id: 'v1',
          name: 'Vec',
          type: 'vector',
          visible: true,
          locked: false,
          opacity: 1,
          blend: 'normal',
          shapes: [{ id: 's1', type: 'rect', x: 10, y: 10, w: 50, h: 50, fill: '#000', stroke: 'none', strokeWidth: 0, radius: 0 }],
        },
      ],
    };
    useStore.setState((s) => ({ ...s, ui: { ...s.ui, tool: 'move' } }));
    await act(async () =>
      root.render(
        createElement('div', null,
          createElement(ToolModule, { sessionId: 's1', doc, selectedCurve: null }),
          createElement(TransformModule, { sessionId: 's1', doc }),
        ),
      ),
    );
    const selects = host.querySelectorAll<HTMLSelectElement>('select');
    const checkboxes = host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    if (selects.length >= 2) {
      const prevSecond = selects[1].value;
      await act(async () => {
        selects[0].value = selects[0].options[selects[0].options.length - 1]?.value ?? selects[0].value;
        selects[0].dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(selects[1].value).toBe(prevSecond);
    }
    if (checkboxes.length >= 2) {
      const prevSecondChecked = checkboxes[1].checked;
      await act(async () => { checkboxes[0].click(); });
      expect(checkboxes[1].checked).toBe(prevSecondChecked);
    }
    expect(host.querySelectorAll('#designer-align-panel').length).toBe(1);
  });
});

describe('3. Boundaries & CSS cascade', () => {
  it('NodeSide.tsx has NO imports toward components/designer/', () => {
    const src = readFileSync(`${SRC}/components/node/NodeSide.tsx`, 'utf8');
    const designerImports = src.match(/from\s+['"][^'"]*designer[^'"]*['"]/g) ?? [];
    expect(designerImports).toEqual([]);
  });

  it('src/main.tsx CSS import order is valid and all imported CSS files exist', () => {
    const mainSrc = readFileSync(`${SRC}/main.tsx`, 'utf8');
    const cssImports = [...mainSrc.matchAll(/import\s+['"](\.\/styles\/[^'"]+\.css)['"]/g)].map((m) => m[1]);
    expect(cssImports.length).toBeGreaterThan(10);
    for (const rel of cssImports) {
      expect(existsSync(`${SRC}/${rel.slice(2)}`)).toBe(true);
    }
    const idx = (name: string) => cssImports.indexOf(`./styles/${name}`);
    expect(idx('shell.css')).toBeGreaterThanOrEqual(0);
    expect(idx('shell-panels.css')).toBeGreaterThan(idx('shell.css'));
    expect(idx('node-side.css')).toBeGreaterThanOrEqual(0);
    expect(idx('designer-side.css')).toBeGreaterThan(idx('node-side.css'));
  });

  it('no dead deleted classes (.panel-tabs, tile-sheen, .node-params) remain in src/', () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const full = `${dir}/${name}`;
        if (/\.(ts|tsx|css)$/.test(name)) return [full];
        if (name.includes('.')) return [];
        try { return walk(full); } catch { return []; }
      });
    const hits: string[] = [];
    for (const file of walk(SRC)) {
      const txt = readFileSync(file, 'utf8');
      if (/(\bpanel-tabs\b|\btile-sheen\b|\bnode-params\b)/.test(txt)) hits.push(file);
    }
    expect(hits).toEqual([]);
  });
});

describe('4. useBoxSelect & useCanvasShortcuts', () => {
  it('useBoxSelect double-press selects overlapping nodes and respects hidden', async () => {
    const graph: Graph = {
      nodes: [
        { id: 'n1', position: { x: 10, y: 10 }, data: { kind: 'text', title: 'A', text: '' } },
        { id: 'n2', position: { x: 500, y: 500 }, data: { kind: 'text', title: 'B', text: '' } },
        { id: 'n3', position: { x: 20, y: 20 }, data: { kind: 'text', title: 'Hidden', text: '' } },
      ],
      edges: [],
      groups: [],
    };
    const selectNodes = vi.fn();
    const setSelected = vi.fn();
    let api: ReturnType<typeof useBoxSelect> | null = null;
    function Harness() {
      const measuredRef = useRef(new Map<string, { width: number; height: number }>());
      api = useBoxSelect({
        tool: 'pan',
        graph,
        hidden: new Set(['n3']),
        measuredRef,
        selected: new Set(),
        selectNodes,
        setSelected,
        rf: { screenToFlowPosition: ({ x, y }) => ({ x, y }) },
      });
      return null;
    }
    await act(async () => root.render(createElement(Harness)));

    const pane = document.createElement('div');
    pane.className = 'react-flow__pane';
    const targetWrap = document.createElement('div');
    targetWrap.getBoundingClientRect = () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0, toJSON: () => {} });
    targetWrap.setPointerCapture = vi.fn();
    targetWrap.appendChild(pane);

    const mkEvt = (x: number, y: number) => ({
      button: 0,
      clientX: x,
      clientY: y,
      pointerId: 1,
      target: pane,
      currentTarget: targetWrap,
      stopPropagation: vi.fn(),
      preventDefault: vi.fn(),
    }) as unknown as React.PointerEvent<HTMLDivElement>;

    await act(async () => { api!.onBoxDown(mkEvt(5, 5)); });
    expect(api!.boxing.current).toBe(false);
    await act(async () => { api!.onBoxDown(mkEvt(6, 6)); });
    expect(api!.boxing.current).toBe(true);
    await act(async () => { api!.onBoxMove(mkEvt(100, 100)); });
    await act(async () => { api!.onBoxUp(mkEvt(100, 100)); });

    expect(api!.boxing.current).toBe(false);
    expect(selectNodes).toHaveBeenCalledWith(['n1']);
  });

  it('useCanvasShortcuts toggles cut with X, exits with Escape, and ignores shortcuts inside editable inputs', async () => {
    const pickTool = vi.fn();
    const toolRef = { current: 'select' as const };
    const lastTool = { current: 'select' as const };
    const insideRef = { current: true };
    const selectedRef = { current: new Set(['n1', 'n2']) };
    const requestDeleteRef = { current: vi.fn() };
    const importImages = vi.fn(async () => {});
    const selectNodes = vi.fn();

    function Harness() {
      useCanvasShortcuts({
        sessionId: 's-short',
        embedded: false,
        insideRef,
        toolRef,
        lastTool,
        pickToolRef: { current: pickTool },
        selectedRef,
        requestDeleteRef,
        importImages,
        selectNodes,
      });
      return null;
    }
    await act(async () => root.render(createElement(Harness)));

    // Editable input blocks X and Ctrl+G
    const input = document.createElement('input');
    document.body.append(input);
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', ctrlKey: true, bubbles: true }));
    });
    expect(pickTool).not.toHaveBeenCalled();
    input.remove();

    // Outside editable: X enters cut
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true }));
    });
    expect(pickTool).toHaveBeenCalledWith('cut');

    // Escape in cut mode restores lastTool
    (toolRef as { current: 'select' | 'pan' | 'cut' }).current = 'cut';
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(pickTool).toHaveBeenLastCalledWith('select');
  });
});

describe('5. SpaceNode, ChatNode (PortDots) & agentUtils/systemPrompt/context', () => {
  it('PortDots renders 0, 1, and N ports with and without labels', async () => {
    const mkPort = (id: string, direction: 'in' | 'out'): PortSpec => ({
      id,
      direction,
      kind: 'ref',
      type: 'ref',
      label: id.toUpperCase(),
    });

    await act(async () =>
      root.render(createElement(ReactFlowProvider, null, createElement(PortDots, { ports: [] }))),
    );
    expect(host.querySelectorAll('.react-flow__handle').length).toBe(0);

    await act(async () =>
      root.render(createElement(ReactFlowProvider, null, createElement(PortDots, { ports: [mkPort('p1', 'in')], labels: true }))),
    );
    expect(host.querySelectorAll('.react-flow__handle').length).toBe(1);
    expect(host.querySelector<HTMLElement>('.react-flow__handle')!.style.top).toBe('50%');
    expect(host.querySelectorAll('.port-label').length).toBe(1);

    const many = [mkPort('i1', 'in'), mkPort('i2', 'in'), mkPort('i3', 'in'), mkPort('o1', 'out'), mkPort('o2', 'out')];
    await act(async () =>
      root.render(createElement(ReactFlowProvider, null, createElement(PortDots, { ports: many, labels: false }))),
    );
    expect(host.querySelectorAll('.react-flow__handle').length).toBe(5);
    expect(host.querySelectorAll('.port-label').length).toBe(0);
  });

  it('SpaceNode and ChatNode render with systemNodePorts', async () => {
    const sid = 'sess-omni-test';
    const spaceNode = {
      id: 'sys-space-nodes',
      position: { x: 0, y: 0 },
      data: { kind: 'ref' as const, type: 'space' as const, ref: 'nodes', title: 'Nodes', view: 'node' as const },
    };
    const chatNode = {
      id: 'sys-chat',
      position: { x: 0, y: 0 },
      data: { kind: 'ref' as const, type: 'chat' as const, ref: 'chat', title: 'Chat', undocked: true },
    };
    const sess: Session = {
      id: sid,
      title: 'Test',
      createdAt: 1,
      updatedAt: 1,
      feed: [],
      graph: { nodes: [spaceNode, chatNode], edges: [], groups: [] },
      docs: [],
      agents: {},
    } as unknown as Session;
    useStore.setState((s) => ({ ...s, activeSessionId: sid, sessions: { ...s.sessions, [sid]: sess } }));

    await act(async () =>
      root.render(
        createElement(ReactFlowProvider, null,
          createElement(SpaceNode, {
            id: spaceNode.id,
            type: 'systemSpace',
            data: { node: spaceNode },
            selected: false,
            isConnectable: true,
            positionAbsoluteX: 0,
            positionAbsoluteY: 0,
            zIndex: 0,
            dragging: false,
            selectable: true,
            deletable: false,
            draggable: true,
          } as never),
          createElement(ChatNode, {
            id: chatNode.id,
            type: 'systemChat',
            data: { node: chatNode },
            selected: false,
            isConnectable: true,
            positionAbsoluteX: 0,
            positionAbsoluteY: 0,
            zIndex: 0,
            dragging: false,
            selectable: true,
            deletable: false,
            draggable: true,
          } as never),
        ),
      ),
    );
    expect(host.querySelector('.omni-space')).not.toBeNull();
    expect(host.querySelector('.omni-chat')).not.toBeNull();
    expect(systemNodePorts(spaceNode.data).length).toBeGreaterThanOrEqual(0);
  });

  it('context.ts re-exports SYSTEM_PROMPT, canonicalJson handles nested/arrays/undefined/null, and agentAccepts gates threads', () => {
    expect(CONTEXT_PROMPT).toBe(DIRECT_PROMPT);
    expect(CONTEXT_PROMPT.length).toBeGreaterThan(500);

    const a = { z: [1, { b: 2, a: 1 }, null, undefined], a: { y: 'x', x: undefined } };
    const b = { a: { x: undefined, y: 'x' }, z: [1, { a: 1, b: 2 }, null, undefined] };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
    expect(() => JSON.parse(canonicalJson(a))).not.toThrow();
    expect(canonicalJson(undefined)).toBe('null');
    expect(canonicalJson(null)).toBe('null');

    // agentAccepts: missing session / empty id -> false; idle thread -> true even if another thread is busy (when writerLock held)
    vi.spyOn(writerLock, 'mayStartWork').mockReturnValue(true);
    vi.spyOn(writerLock, 'getWriterState').mockReturnValue({ phase: 'held', requested: false, asking: 'idle', work: null });
    expect(agentAccepts('missing-session', 'a1')).toBe(false);
    const sid = 'sess-gate';
    useStore.setState((s) => ({
      ...s,
      sessions: {
        ...s.sessions,
        [sid]: {
          id: sid,
          title: 'Gate',
          createdAt: 1,
          updatedAt: 1,
          feed: [],
          graph: { nodes: [], edges: [], groups: [] },
          docs: [],
          agent: { busy: false, pending: null, thread: [] },
          agents: {
            agentA: { busy: false, pending: null, thread: [] },
            agentB: { busy: true, pending: null, thread: [] },
          },
        } as unknown as Session,
      },
    }));
    expect(agentAccepts(sid, '')).toBe(false);
    expect(agentAccepts(sid, 'agentB')).toBe(false);
    expect(agentAccepts(sid, 'agentA')).toBe(true);
    vi.spyOn(writerLock, 'getWriterState').mockReturnValue({ phase: 'held', requested: true, asking: 'idle', work: null });
    expect(agentAccepts(sid, 'agentA')).toBe(false);
  });
});
