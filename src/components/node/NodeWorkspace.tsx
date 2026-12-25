import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  SelectionMode,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Edge,
  type NodeChange,
  type EdgeChange,
} from '@xyflow/react';
import { setUi, toast, useStore } from '../../store/store';
import { ensureOmniNodes } from '../../engine/nodes/omni';
import { addAssetAsNode, addConnected, addNode, deleteNodes, disconnectEdges, duplicateNode, layoutAll, newNodeData, runnableIds, tryConnect } from '../../engine/flow/actions';
import { connectionError, estimatedHeight, findFreePositionFor, nodeRect, nodeWidth, outputPort, NODE_WIDTH } from '../../engine/flow/graph';
import { focusNodes, setNodeSelection, useNodeFocus } from '../../engine/flow/selection';
import type { GraphNodeData } from '../../engine/types';
import { TopbarActions } from '../shell/TopBar';
import { Popover } from '../ui/Popover';
import { StudioNode, type FlowNode } from './nodes';
import { AddNodeItems } from './AddNodeItems';
import { AddNodeMenu, CanvasChatImport, RunAll } from './NodeCanvasParts';
import { omniWidth } from '../omni/RefNode';
import { useOmniFraming } from '../omni/useOmniFraming';
import { useViewMemory } from './useViewMemory';
import { revealRect } from '../omni/revealNode';
import { useOmniEntries } from '../omni/useOmniEntries';
import { settleNewNodes } from '../../engine/flow/actions';
import { ConnectionPreview } from './ConnectedNodeMenu';
import { connectionDrop, reportRefusedDrop, usePortZoom } from './connectionDrop';
import { CanvasPanels } from './SelectionPanel';
import { CanvasNavigation, NODE_MAX_ZOOM, NODE_MIN_ZOOM, type NodeTool } from './CanvasNavigation';
import { useCutTool } from './CutTool';
import { GroupNode, Operations } from './Operations';
import { DeleteRequestContext, LinkBar, useDeleteRequest } from './LinkBar';
import { createEmptyGroup, ungroup } from '../../engine/flow/arrange';
import { groupChain, groupSubtree } from '../../engine/flow/groupTree';
import { liveGroupsMap, useNodeDrag } from './useNodeDrag';
import { EmbeddedControls } from '../studio/EmbeddedControls';
import { loadNodeTool, importImageNodes } from './nodeToolStorage';
import { BoxSelectRect, GroupContextMenu, NodeContextMenu } from './NodeCanvasMenus';
import { NodeEmptyState } from './NodeEmptyState';
import { useBoardFocus } from '../studio/useBoardFocus';
import { closedGroupNotices, useCanvasElements, useCanvasGroups } from './CanvasElements';
import { CanvasProblems, noticeEdgeTypes } from './CanvasNotices';
import { useCanvasGraphs, useCanvasNotices } from './useCanvasNotices';
import { useLoadedIds } from './useLoadedIds';
import { useBoxSelect } from './useBoxSelect';
import { useCanvasShortcuts } from './useCanvasShortcuts';

const nodeTypes = { studio: StudioNode, group: GroupNode };

/** `embedded`: Studio's board. A smaller canvas: no Add node, Operations, import from chat or top bar; shortcuts only while focus is inside it. */
function Canvas({ embedded = false, omni = false }: { embedded?: boolean; omni?: boolean }) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const insideRef = useBoardFocus(embedded ? canvasRef : undefined);
  const sessionId = useStore((s) => s.activeSessionId);
  const fullGraph = useStore((s) => s.sessions[s.activeSessionId].graph);
  // The ordinary canvas draws what it always drew: the omnicanvas-only nodes (system parts, Spaces) stay out of it.
  const { graph, revision, fullRevision, ordinaryRevision } = useCanvasGraphs(fullGraph, omni);
  // Opening the omnicanvas brings the session's parts in as nodes (idempotent; no undo step).
  useEffect(() => { if (omni) ensureOmniNodes(sessionId); }, [omni, sessionId]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectedEdges, setSelectedEdges] = useState<Set<string>>(new Set());
  const del = useDeleteRequest(sessionId, (removedNodes, removedEdges) => {
    if (removedNodes.length) setSelected((prev) => { const next = new Set(prev); removedNodes.forEach((id) => next.delete(id)); return next; });
    if (removedEdges.length) setSelectedEdges((prev) => { const next = new Set(prev); removedEdges.forEach((id) => next.delete(id)); return next; });
  });
  const selectNodes = useCallback((ids: Iterable<string>) => { setSelected(new Set(ids)); setSelectedEdges(new Set()); }, []);
  // Default (pan): drag moves the canvas, wheel/touchpad scrolls it, double-press-and-drag draws a selection box.
  // Select: a plain drag draws the box (the previous behaviour). New key so everyone starts on the new default.
  // Cut (scissors, X) is a passing tool: it is not remembered, and X or Escape returns to the last one.
  const [tool, setTool] = useState<NodeTool>(loadNodeTool);
  const lastTool = useRef<'select' | 'pan'>(tool === 'select' ? 'select' : 'pan');
  const pickTool = (t: NodeTool) => { setTool(t); if (t === 'cut') return; lastTool.current = t; try { localStorage.setItem('ogs.nodeTool.v2', t); } catch { /* storage blocked */ } };
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const pickToolRef = useRef(pickTool);
  pickToolRef.current = pickTool;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const requestDeleteRef = useRef(del.request);
  requestDeleteRef.current = del.request;
  const cut = useCutTool({ active: tool === 'cut', canvasRef, onCut: (ids) => void disconnectEdges(sessionId, ids) });
  // Shared with the agent (not persisted): what "this" means in a request.
  useEffect(() => setNodeSelection(sessionId, selected), [sessionId, selected]);
  const rf = useReactFlow();
  const rfRef = useRef(rf);
  rfRef.current = rf;
  const view = useViewMemory(sessionId, omni, !embedded);
  useOmniFraming(omni, sessionId, rf, Boolean(view.saved));
  usePortZoom(canvasRef);
  // Nodes the agent just added: frame them once they are measured.
  const focusTick = useNodeFocus((s) => s.tick);
  useEffect(() => {
    const focus = useNodeFocus.getState();
    if (!focusTick || focus.sessionId !== sessionId) return;
    const t = window.setTimeout(() => void rfRef.current.fitView({ nodes: focus.ids.map((id) => ({ id })), padding: 0.3, maxZoom: 1, duration: 450 }), 150);
    return () => window.clearTimeout(t);
  }, [focusTick, sessionId]);
  // Controlled flow: React Flow reports measured sizes as changes; nodes passed back without them stay hidden.
  const [measured, setMeasured] = useState<Map<string, { width: number; height: number }>>(new Map());
  const measuredRef = useRef(measured);
  measuredRef.current = measured;
  const loadedRef = useLoadedIds(sessionId, fullGraph);
  const loadedIdsRef = useRef(loadedRef);
  loadedIdsRef.current = loadedRef;
  useEffect(() => {
    const live = new Set(fullRevision.nodes.map((n) => n.id));
    setMeasured((prev) => {
      for (const id of prev.keys()) if (!live.has(id)) return new Map([...prev].filter(([k]) => live.has(k)));
      return prev;
    });
  }, [fullRevision.nodes]);
  const { dragPos, applyDragChanges, startDrag, endDrag, startSelection, endSelection } = useNodeDrag(sessionId, measuredRef);

  const { notices, byPort, byCable, spaceProblems } = useCanvasNotices(fullRevision, ordinaryRevision, omni, sessionId);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const toggleGroup = useCallback((id: string) => {
    setClosed(prev => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
    setSelected(new Set());
    setSelectedEdges(new Set());
  }, []);
  const groupNotices = useMemo(() => closedGroupNotices(revision.groups, closed, notices), [revision.groups, closed, notices]);
  const { frames, hidden } = useCanvasGroups(graph, measured, sessionId, closed, groupNotices, toggleGroup, dragPos, selected);
  const { box, boxing, onBoxDown, onBoxMove, onBoxUp } = useBoxSelect({ tool, graph, hidden, measuredRef, selected, selectNodes, setSelected, rf });
  const jumpToNode = useCallback((id: string) => {
    const owner = revision.groups?.find((g) => g.nodeIds.includes(id));
    const chain = owner ? groupChain(revision.groups, owner.id) : [];
    if (chain.some((g) => closed.has(g.id))) setClosed((prev) => new Set([...prev].filter((gid) => !chain.some((g) => g.id === gid))));
    selectNodes([id]);
    focusNodes(sessionId, [id]);
  }, [revision.groups, closed, selectNodes, sessionId]);

  const { nodes, edges } = useCanvasElements({
    graph, revision, dragPos, selected, selectedEdges, measured, frames, hidden,
    byPort, byCable, spaceProblems, sessionId, omni, embedded,
  });

  const onNodesChange = useCallback(
    (changes: NodeChange<FlowNode>[]) => {
      const removed: string[] = [];
      const picks: Array<[string, boolean]> = [];
      const sizes: Array<[string, { width: number; height: number }]> = [];
      const { liveGraph, groupById } = liveGroupsMap(sessionId);
      for (const c of changes) {
        if ('id' in c && groupById.has(c.id)) {
          const g = groupById.get(c.id)!;
          if (c.type === 'select') picks.push([g.id, c.selected], ...(c.selected ? [...groupSubtree(liveGraph?.groups, g.id).nodeIds].map((id) => [id, true] as [string, boolean]) : []));
          else if (c.type === 'remove') ungroup(sessionId, g.id);
          continue;
        }
        if (c.type === 'dimensions' && c.dimensions) sizes.push([c.id, c.dimensions]);
        else if (c.type === 'remove') removed.push(c.id);
        else if (c.type === 'select') picks.push([c.id, c.selected]);
      }
      applyDragChanges(changes);
      if (removed.length) deleteNodes(sessionId, removed);
      // Functional updates: several reports can arrive before a re-render; none may be lost.
      if (picks.length || removed.length) {
        setSelected((prev) => {
          const next = new Set(prev);
          for (const [id, on] of picks) (on ? next.add(id) : next.delete(id));
          for (const id of removed) next.delete(id);
          return next;
        });
      }
      if (sizes.length) setMeasured((prev) => new Map([...prev, ...sizes]));
      // First sizes of nodes added or imported in this session of the interface: settle them off their neighbours (no undo step
      // of its own). Cards restored from the saved graph are never moved: their saved position is exact.
      const fresh = new Set(sizes.filter(([id]) => !measuredRef.current.has(id) && !loadedIdsRef.current.current?.ids.has(id)).map(([id]) => id));
      if (fresh.size) settleNewNodes(sessionId, fresh, new Map([...measuredRef.current, ...sizes]));
    },
    [sessionId, applyDragChanges],
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange<Edge>[]) => {
      const removed = new Set<string>();
      const picks: Array<[string, boolean]> = [];
      for (const c of changes) {
        if (c.type === 'remove') removed.add(c.id);
        else if (c.type === 'select') picks.push([c.id, c.selected]);
      }
      if (removed.size) disconnectEdges(sessionId, [...removed]);
      if (picks.length || removed.size) {
        setSelectedEdges((prev) => {
          const next = new Set(prev);
          for (const [id, on] of picks) (on ? next.add(id) : next.delete(id));
          for (const id of removed) next.delete(id);
          return next;
        });
      }
    },
    [sessionId],
  );

  const isValidConnection = useCallback(
    (c: Connection | Edge) => {
      const st = useStore.getState();
      return connectionError(st.sessions[sessionId].graph, st.assets, { source: c.source, target: c.target, targetHandle: c.targetHandle ?? null, sourceHandle: c.sourceHandle }) === null;
    },
    [sessionId],
  );

  const liveOccupied = useCallback(() => {
    const g = useStore.getState().sessions[sessionId]?.graph;
    return (g?.nodes ?? []).map((n) => nodeRect(n, measuredRef.current));
  }, [sessionId]);

  const freePos = useCallback((desired: { x: number; y: number }, data: GraphNodeData) => {
    return findFreePositionFor(data, desired, liveOccupied(), { width: omni ? omniWidth(data, NODE_WIDTH) : nodeWidth(data) });
  }, [omni, liveOccupied]);

  const centerPos = () => { const r = canvasRef.current?.getBoundingClientRect(); return r ? rf.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2.6 }) : { x: 0, y: 0 }; };
  const addAtCenter = (data: GraphNodeData) => {
    const c = centerPos(), pos = freePos({ x: c.x - NODE_WIDTH / 2, y: c.y }, data), id = addNode(sessionId, data, pos);
    if (!id) return;
    selectNodes([id]);
    revealRect(rf, canvasRef.current, { ...pos, width: omni ? omniWidth(data, NODE_WIDTH) : nodeWidth(data), height: Math.min(estimatedHeight(data), 160) });
  };
  const addGroup = (at?: { x: number; y: number }) => { const id = createEmptyGroup(sessionId, at ?? centerPos()); if (id) selectNodes([id]); };

  const omniEntries = useOmniEntries({ omni, sessionId, rf, canvasRef, freePos, selectNodes });

  const fileInput = useRef<HTMLInputElement>(null);
  const importPosition = useRef<{ x: number; y: number } | undefined>(undefined);
  const importAtCenter = () => { importPosition.current = canvasRef.current ? centerPos() : undefined; fileInput.current?.click(); };
  const importImages = useCallback(
    (files: File[], position?: { x: number; y: number }) =>
      importImageNodes(sessionId, files, canvasRef.current, rfRef.current, liveOccupied, selectNodes, position),
    [sessionId, liveOccupied, selectNodes],
  );

  useEffect(() => {
    if (embedded) return;
    const open = () => fileInput.current?.click();
    window.addEventListener('ogs:upload', open);
    return () => window.removeEventListener('ogs:upload', open);
  }, [embedded]);

  useCanvasShortcuts({ sessionId, embedded, insideRef, toolRef, lastTool, pickToolRef, selectedRef, requestDeleteRef, importImages, selectNodes });

  const runIds = useMemo(() => runnableIds(revision.nodes), [revision]);

  const selectedNodes = useMemo(() => selected.size ? revision.nodes.filter(n => selected.has(n.id)) : [], [revision.nodes, selected]);
  const selectedGroups = useMemo(() => selected.size ? (revision.groups ?? []).filter((g) => selected.has(g.id)).map((g) => g.id) : [], [revision.groups, selected]);
  const liveSelected = useMemo(() => selectedNodes.map(n => n.id), [selectedNodes]);
  const liveSelectedEdgeSet = useMemo(() => {
    const ids = new Set(graph.edges.map((e) => e.id));
    return new Set([...selectedEdges].filter((id) => ids.has(id)));
  }, [graph.edges, selectedEdges]);

  // Right-click menu, anchored to an invisible point at the cursor.
  const menuAnchor = useRef<HTMLDivElement>(null);
  const connectionMenu = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; nodeId?: string; from?: string; handle?: string | null } | null>(null);
  const openMenu = (e: React.MouseEvent | MouseEvent, nodeId?: string) => {
    e.preventDefault();
    const r = canvasRef.current?.getBoundingClientRect();
    setMenu({ x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0), nodeId });
  };
  useEffect(() => { setMenu(null); }, [sessionId]);
  const menuSource = menu?.from ? revision.nodes.find((n) => n.id === menu.from) : undefined;
  const menuOutput = useStore(s => menuSource ? outputPort(menuSource.data, s.assets) : null);
  const menuOpen = Boolean(menu) && (!menu?.from || Boolean(menuOutput));
  const menuNode = menu?.nodeId ? graph.nodes.find((n) => n.id === menu.nodeId) : undefined;
  const menuGroup = menu?.nodeId ? graph.groups?.find((g) => g.id === menu.nodeId) : undefined;
  const menuPos = (m: { x: number; y: number }) => { const r = canvasRef.current?.getBoundingClientRect(); return rf.screenToFlowPosition({ x: m.x + (r?.left ?? 0), y: m.y + (r?.top ?? 0) }); };
  const emptyCanvas = !graph.nodes.length && !graph.groups?.length;

  return (
    <div
      ref={canvasRef}
      className={`node-canvas ${omni ? 'is-omni' : ''} ${embedded ? 'is-embedded' : ''}${tool === 'cut' ? ' is-cut-tool' : ''}`}
      onPointerDownCapture={(e) => { cut.down(e); onBoxDown(e); }}
      onMouseDownCapture={(e) => { if (boxing.current || cut.cutting) e.stopPropagation(); }}
      onPointerMoveCapture={(e) => { cut.move(e); onBoxMove(e); }}
      onPointerUpCapture={(e) => { cut.up(e); onBoxUp(e); }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('application/x-ogs-asset')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={(e) => {
        const assetId = e.dataTransfer.getData('application/x-ogs-asset');
        if (!assetId) return;
        e.preventDefault();
        const pos = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
        const data: GraphNodeData = { kind: 'asset', title: 'Asset', assetId };
        addAssetAsNode(sessionId, assetId, freePos({ x: pos.x - NODE_WIDTH / 2, y: pos.y - 40 }, data));
      }}
    >
      <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.svg,image/heic,image/heif,.heic,.heif,.eps,application/postscript" multiple hidden onChange={e => {
        const files = [...(e.currentTarget.files ?? [])];
        e.currentTarget.value = '';
        void importImages(files, importPosition.current);
      }} />
      {embedded ? null : <TopbarActions>
        <RunAll sessionId={sessionId} ids={runIds} />
      </TopbarActions>}
      <DeleteRequestContext.Provider value={del.request}>
      <ReactFlow<FlowNode, Edge>
        nodes={nodes}
        edges={edges}
        edgeTypes={noticeEdgeTypes}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStart={startDrag}
        onSelectionDragStart={startSelection}
        onNodeDragStop={endDrag}
        onSelectionDragStop={endSelection}
        onEdgesChange={onEdgesChange}
        onPaneContextMenu={(e) => openMenu(e)}
        onNodeContextMenu={(e, n) => {
          selectNodes([n.id]);
          openMenu(e, n.id);
        }}
        onConnect={(c) => void tryConnect(sessionId, { source: c.source, target: c.target, targetHandle: c.targetHandle ?? null, sourceHandle: c.sourceHandle })}
        onConnectEnd={(e, state) => {
          if (embedded) return;
          const g = useStore.getState();
          if (reportRefusedDrop(state, g.sessions[sessionId].graph, g.assets, toast)) return;
          const dropped = connectionDrop(e, state, canvasRef.current);
          if (dropped) setMenu(dropped);
        }}
        connectOnClick={false}
        connectionLineStyle={{ stroke: 'var(--text-2)', strokeWidth: 2, strokeDasharray: '6 6' }}
        isValidConnection={isValidConnection}
        colorMode="dark"
        fitView={!view.saved}
        defaultViewport={view.saved}
        onMoveEnd={view.onMoveEnd}
        fitViewOptions={{ padding: 0.25, maxZoom: 1 }}
        minZoom={NODE_MIN_ZOOM}
        maxZoom={NODE_MAX_ZOOM}
        onBeforeDelete={del.before}
        deleteKeyCode={insideRef.current ? ['Backspace', 'Delete'] : null}
        selectionOnDrag={tool === 'select'}
        panOnDrag={tool === 'pan' ? true : [1, 2]}
        panOnScroll
        zoomOnDoubleClick={false}
        selectionMode={SelectionMode.Partial}
        defaultEdgeOptions={{ type: 'default' }}
        proOptions={{ hideAttribution: false }}
      >
        {box ? <BoxSelectRect box={box} /> : null}
        {cut.overlay}
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} color="var(--text-4)" />
        {embedded ? null : <CanvasPanels sessionId={sessionId} nodes={selectedNodes} />}
        {embedded ? (
          <>
            <Operations sessionId={sessionId} graph={revision} ids={liveSelected} sizes={measured} onSelect={selectNodes} onDelete={del.request} />
            <EmbeddedControls
              sessionId={sessionId}
              add={<AddNodeMenu onAdd={addAtCenter} onImport={importAtCenter} onGroup={() => addGroup()} />}
              selectedCount={liveSelected.length + selectedGroups.length + liveSelectedEdgeSet.size}
              onDelete={() => del.request([...selectedGroups, ...liveSelected], [...liveSelectedEdgeSet])}
            />
          </>
        ) : <><Operations sessionId={sessionId} graph={revision} ids={liveSelected} sizes={measured} onSelect={selectNodes} onDelete={del.request} />
        <CanvasNavigation
          sessionId={sessionId}
          add={<AddNodeMenu onAdd={addAtCenter} onImport={importAtCenter} onGroup={() => addGroup()} omni={omniEntries} />}
          onAutoLayout={() => {
            layoutAll(sessionId);
            window.setTimeout(() => void rf.fitView({ padding: 0.2, duration: 300 }), 30);
          }}
          onSelect={id => hidden.has(id) ? jumpToNode(id) : selectNodes([id])}
          tool={tool}
          onTool={pickTool}
          selectedCount={liveSelected.length + selectedGroups.length + liveSelectedEdgeSet.size}
          selectedIds={liveSelected}
          onDelete={() => del.request([...selectedGroups, ...liveSelected], [...liveSelectedEdgeSet])}
          omni={omni}
        /></>}
        <CanvasProblems notices={notices} onJump={jumpToNode} />
        <LinkBar sessionId={sessionId} graph={graph} selected={liveSelectedEdgeSet} />
        {del.card}
      </ReactFlow>
      </DeleteRequestContext.Provider>
      <div ref={menuAnchor} className="ctx-anchor" style={menu ? { left: menu.x, top: menu.y } : undefined} />
      <Popover open={menuOpen} placement={menu?.from ? 'right-start' : 'top-start'} anchor={menuAnchor} onClose={() => setMenu(null)} width={240} label={menuNode ? 'Node' : menuGroup ? 'Group' : 'Add node'}>
        <div ref={connectionMenu}>
        {menu?.from ? <div className="menu-sep-label">Add connected node</div> : null}
        {menuNode ? (
          <NodeContextMenu onDuplicate={() => (duplicateNode(sessionId, menuNode), setMenu(null))} onDelete={() => { del.request([menuNode.id]); setMenu(null); }} />
        ) : menuGroup ? (
          <GroupContextMenu sessionId={sessionId} graph={graph} group={menuGroup} onDone={(pick) => { if (pick) selectNodes(pick); setMenu(null); }} onDelete={() => { del.request([menuGroup.id]); setMenu(null); }} />
        ) : menu ? (
          <AddNodeItems
            searchable={Boolean(menu.from)}
            accepts={menuOutput ?? undefined}
            onImport={menu.from ? undefined : () => { importPosition.current = menuPos(menu); fileInput.current?.click(); setMenu(null); }}
            onGroup={menu.from ? undefined : () => { addGroup(menuPos(menu)); setMenu(null); }}
            onPick={(data) => {
              const pos = menuPos(menu);
              const id = menu.from ? addConnected(sessionId, menu.from, data, freePos({ x: pos.x, y: pos.y - 40 }, data), menu.handle) : addNode(sessionId, data, freePos(pos, data));
              if (id) selectNodes([id]);
              setMenu(null);
            }}
            onAsset={() => { setMenu(null); setUi({ panel: 'gallery' }); }}
          />
        ) : null}
        </div>
      </Popover>
      {menuOpen && menu?.from ? <ConnectionPreview from={menu.from} menu={connectionMenu} /> : null}
      {embedded || omni ? null : <CanvasChatImport sessionId={sessionId} content={fullRevision.nodes} />}
      {emptyCanvas && omni ? null : emptyCanvas ? (
        <NodeEmptyState onAdd={(kind) => addAtCenter(newNodeData(kind))} />
      ) : null}
    </div>
  );
}

export function NodeWorkspace() {
  const sessionId = useStore((s) => s.activeSessionId);
  return (
    <ReactFlowProvider key={sessionId}>
      <Canvas />
    </ReactFlowProvider>
  );
}

/** The node canvas inside Studio's board (the workspace itself is not mounted: no double mounting). */
export function EmbeddedNodeCanvas() {
  const sessionId = useStore((s) => s.activeSessionId);
  return (
    <ReactFlowProvider key={sessionId}>
      <Canvas embedded />
    </ReactFlowProvider>
  );
}

/** The omnicanvas: the same node canvas (select, edit, add from the library), showing the session's parts as nodes. */
export function OmniCanvas() {
  const sessionId = useStore((s) => s.activeSessionId);
  return (
    <ReactFlowProvider key={sessionId}>
      <Canvas omni />
    </ReactFlowProvider>
  );
}
