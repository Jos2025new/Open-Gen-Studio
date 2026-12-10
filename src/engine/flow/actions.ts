import { localTimeZone } from '../feedMeta';
import { placeFor } from '../place';
import { uid } from '../../lib/id';
import { cleanFileName } from '../../lib/media';
import { defaultOpParams, OPS } from '../ops';
import type { GenNodeData, GraphNode, GraphNodeData, LinkKind, OpId, SystemNodeType } from '../types';
import { appendFeed, updateFeedItem, toast, useStore } from '../../store/store';
import { autoLayout, connectionError, inferReplaces, inputPorts, NODE_WIDTH, runsGeneration, nodeOutputAsset } from './graph';
import { settleFresh } from './graph-layout';
import { deleteAssets } from '../actions';
import { findCycle } from '../nodecore/deps';
import { applyEdit, editCompound, editError, editPresentation } from '../nodecore/edit';
import { descriptorOf } from '../nodecore/registry';

const get = useStore.getState;

/**
 * An asset dropped on the canvas. A generated 3D model comes back as its 3D node (result, model and settings) with
 * the images it was made from connected; anything else is an Asset node.
 */
export function addAssetAsNode(sessionId: string, assetId: string, position: { x: number; y: number }): string {
  const st = get(), asset = st.assets[assetId];
  const g = asset?.generationId ? st.generations[asset.generationId] : undefined;
  if (asset?.kind !== 'model3d' || !g || g.status !== 'done' || g.kind !== 'model3d') return addNode(sessionId, { kind: 'asset', title: 'Asset', assetId }, position);
  const id = addNode(sessionId, { kind: 'model3d', title: '3D model', prompt: g.prompt, modelRef: g.modelRef, settings: structuredClone(g.settings), outputIndex: Math.max(0, g.assetIds.indexOf(assetId)), generationId: g.id }, position);
  g.inputs.refs.filter(r => st.assets[r]).forEach((r, i) => {
    const src = addNode(sessionId, { kind: 'asset', title: 'Asset', assetId: r }, { x: position.x - NODE_WIDTH - 100, y: position.y + i * 360 });
    tryConnect(sessionId, { source: src, target: id, targetHandle: 'ref' });
  });
  return id;
}

export function newNodeData(kind: GraphNodeData['kind'], opts: { op?: OpId; assetId?: string; type?: SystemNodeType; ref?: string } = {}): GraphNodeData {
  const defaults = descriptorOf(kind)?.defaults;
  if (!defaults) throw new Error(`Node type "${kind}" declares no defaults.`);
  return defaults(opts, get());
}

export function addNode(sessionId: string, data: GraphNodeData, position: { x: number; y: number }): string {
  const id = uid('nd');
  const done = applyEdit({ session: sessionId, op: { op: 'add', node: { id, position, data } } });
  // A refused add says why instead of leaving the user clicking an entry that does nothing; no node, no id.
  if (!done.ok) { if (!done.notified) toast(`Could not add the node: ${done.error}`, 'error'); return ''; }
  return id;
}

export function patchNodeData(sessionId: string, nodeId: string, patch: Partial<GraphNodeData>): string | null {
  return editError(applyEdit({ session: sessionId, op: { op: 'set', node: nodeId, patch } }));
}

export function deleteNodes(sessionId: string, ids: string[], dropGroups?: string[]): string | null {
  const graph = get().sessions[sessionId]?.graph;
  if (!graph) return 'No such session.';
  const missing = ids.find(id => !graph?.nodes.some(n => n.id === id));
  if (missing) return `No such node: ${missing}.`;
  const drop = new Set(ids);
  const deleted = { nodes: structuredClone(graph.nodes.filter(n => drop.has(n.id))), edges: structuredClone(graph.edges.filter(e => drop.has(e.source) || drop.has(e.target))) };
  const error = editError(applyEdit({ session: sessionId, op: { op: 'delete', nodes: ids, ...(dropGroups?.length ? { groups: dropGroups } : {}) } }));
  const restorable = deleted.nodes.filter(n => n.data.kind !== 'ref' || (n.data.type === 'prompt' && n.data.ref !== 'composer'));
  if (!error && restorable.length) {
    const ids = new Set(restorable.map(n => n.id));
    const undoNodes = { nodes: restorable, edges: deleted.edges.filter(e => ids.has(e.source) || ids.has(e.target)) };
    const results = restorable.some(n => n.data.kind !== 'ref') ? ' Results remain in the Library.' : '';
    appendFeed(sessionId, { id: uid('fd'), createdAt: Date.now(), workspace: 'node', type: 'notice', level: 'info', text: `Deleted nodes: ${restorable.map(n => n.data.title).join(', ')}.${results}`, undoNodes, meta: { timeZone: localTimeZone(), space: placeFor(get().ui, 'node') } });
  }
  return error;
}

export { addConnected } from './addConnected';

/** Change the model and preserve its cables. */
export function setNodeModel(sessionId: string, nodeId: string, patch: Pick<GenNodeData, 'modelRef' | 'settings'>): string | null {
  const node = get().sessions[sessionId]?.graph.nodes.find(n => n.id === nodeId);
  if (!node || !('modelRef' in node.data)) return `No generation node: ${nodeId}.`;
  const model = get().catalog.models[patch.modelRef];
  if (!model && !patch.modelRef.startsWith('local::')) return `Unknown model: ${patch.modelRef}.`;
  if (model && model.kind !== node.data.kind) return `${model.name} produces ${model.kind}, not ${node.data.kind}.`;
  const textOutput = node.data.kind === 'audio' && model?.textOutput ? true : undefined;
  return editCompound(sessionId, 'set-model', g => ({
    ...g,
    nodes: g.nodes.map(n => n.id === nodeId ? { ...n, data: { ...n.data, ...patch, textOutput } as GraphNodeData } : n),
  }));
}

/** Set (or clear, with `undefined`) a node's painted-over copy. The copy it replaces is deleted. */
export function setSketch(sessionId: string, nodeId: string, assetId: string | undefined): void {
  const node = get().sessions[sessionId].graph.nodes.find((n) => n.id === nodeId);
  if (!node || node.data.kind === 'text' || node.data.kind === 'ref') return;
  const prev = node.data.sketchAssetId;
  if (patchNodeData(sessionId, nodeId, { sketchAssetId: assetId })) return;
  if (prev && prev !== assetId) deleteAssets([prev]);
}

/** A copy without a result of its own, with the same cables (every input; outputs only into multi-input ports). */
export function duplicateNode(sessionId: string, node: GraphNode): string {
  const data = structuredClone(node.data) as GraphNodeData;
  if (runsGeneration(data)) {
    delete (data as GenNodeData).generationId;
    delete (data as GenNodeData).sketchAssetId;
    (data as GenNodeData).outputIndex = 0;
  }
  const id = uid('nd');
  const st = get();
  const graph = st.sessions[sessionId]?.graph;
  if (!graph) return id;
  // "Image (copy 1)", "Image (copy 2)"…: the next free number for that name.
  const base = data.title.replace(/ \(copy(?: \d+)?\)$/, '');
  const taken = graph.nodes.map((n) => new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(copy(?: (\\d+))?\\)$`).exec(n.data.title)).filter(Boolean).map((m) => Number(m![1] ?? 1));
  data.title = `${base} (copy ${Math.max(0, ...taken) + 1})`;
  let next: import('../types').Graph = { ...graph, nodes: [...graph.nodes, { id, position: { x: node.position.x + 40, y: node.position.y + 60 }, data }] };
  for (const e of graph.edges.filter((x) => x.target === node.id)) {
    const c = { source: e.source, target: id, targetHandle: e.targetHandle, sourceHandle: e.sourceHandle, kind: e.kind, both: e.both };
    if (!connectionError(next, st.assets, c)) next = { ...next, edges: [...next.edges, { ...e, id: uid('edge'), target: id }] };
  }
  for (const e of graph.edges.filter((x) => x.source === node.id)) {
    const target = next.nodes.find((n) => n.id === e.target);
    const port = target ? inputPorts(target.data).find((p) => p.id === e.targetHandle) : undefined;
    const c = { source: id, target: e.target, targetHandle: e.targetHandle, kind: e.kind, both: e.both };
    if (port?.multi && (e.kind ?? 'data') === 'data' && !connectionError(next, st.assets, c)) next = { ...next, edges: [...next.edges, { ...e, id: uid('edge'), source: id }] };
  }
  editCompound(sessionId, 'duplicate', () => next);
  return id;
}

/** Rename a node; its result takes the same name (used for downloads). The extension never changes: it is the file's. */
export function renameNode(sessionId: string, nodeId: string, typed: string): void {
  const name = cleanFileName(typed);
  const st = get();
  const node = st.sessions[sessionId]?.graph.nodes.find((n) => n.id === nodeId);
  if (!node || !name) return;
  patchNodeData(sessionId, nodeId, { title: name });
  const asset = nodeOutputAsset(node, st.generations);
  if (asset && st.assets[asset]) useStore.setState((s0) => ({ assets: { ...s0.assets, [asset]: { ...s0.assets[asset], name } } }));
}

export function connectNodes(
  sessionId: string,
  c: { source: string; target: string; targetHandle: string | null; sourceHandle?: string | null; kind?: LinkKind; both?: boolean; replaces?: string | null },
): string | null {
  let replaces = c.replaces;
  if (replaces === undefined) {
    // Canvas gestures see the current input. Commands and agent tools pass null when they name no cable.
    const { sessions, assets } = get();
    replaces = inferReplaces(sessions[sessionId]?.graph, assets, c);
  }
  const done = applyEdit({ session: sessionId, op: { op: 'connect', ...c, replaces: replaces ?? null } });
  if (c.replaces === undefined && !done.ok && done.conflict) toast(done.error, 'error');
  return editError(done);
}
export function tryConnect(
  sessionId: string,
  c: { source: string; target: string; targetHandle: string | null; sourceHandle?: string | null; kind?: LinkKind; both?: boolean },
): boolean {
  return connectNodes(sessionId, c) === null;
}
export function disconnectEdges(sessionId: string, ids: string[]): string | null {
  const graph = get().sessions[sessionId]?.graph;
  if (!graph) return 'No such session.';
  return editError(applyEdit({ session: sessionId, op: { op: 'disconnect', edges: ids } }));
}

export function setNodeOp(sessionId: string, nodeId: string, op: OpId): string | null {
  const node = get().sessions[sessionId]?.graph.nodes.find(n => n.id === nodeId);
  if (node?.data.kind !== 'tool') return `No tool node: ${nodeId}.`;
  return editCompound(sessionId, 'set-op', g => ({
    ...g,
    nodes: g.nodes.map(n => n.id === nodeId ? { ...n, data: { ...n.data, op, params: defaultOpParams(OPS[op]), title: OPS[op].label, generationId: undefined } as GraphNodeData } : n),
  }));
}

export function layoutAll(sessionId: string): void {
  const graph = get().sessions[sessionId].graph;
  const pos = autoLayout(graph.nodes, graph.edges, { x: 0, y: 0 });
  editPresentation(sessionId, (g) => ({ ...g, nodes: g.nodes.map((n) => ({ ...n, position: pos.get(n.id) ?? n.position })) }));
}

export function runnableIds(nodes: GraphNode[]): string[] {
  return nodes.filter((n) => runsGeneration(n.data)).map((n) => n.id);
}

export { previewRun, prepareNodeRun, runNodes, type NodeRunPreview } from './run';

export interface DeletedNodes { nodes: GraphNode[]; edges: import('../types').GraphEdge[] }
export function deleteNodesWithUndo(sessionId: string, ids: string[]): { error: string | null; deleted?: DeletedNodes } {
  const graph = get().sessions[sessionId]?.graph;
  if (!graph) return { error: 'No such session.' };
  const deleted = { nodes: structuredClone(graph.nodes.filter(n => ids.includes(n.id))), edges: structuredClone(graph.edges.filter(e => ids.includes(e.source) || ids.includes(e.target))) };
  const error = deleteNodes(sessionId, ids);
  return error ? { error } : { error: null, deleted };
}

/** Restore only the deletion, leaving later nodes, edits and occupied ports intact. */
export function restoreNodes(sessionId: string, deleted: DeletedNodes): { error: string | null; skipped: string[] } {
  const graph = get().sessions[sessionId]?.graph;
  if (!graph) return { error: 'No such session.', skipped: [] };
  if (deleted.nodes.some(n => graph.nodes.some(live => live.id === n.id))) return { error: 'A deleted node ID is already in use.', skipped: [] };
  let next = { ...graph, nodes: [...graph.nodes, ...structuredClone(deleted.nodes)] };
  const skipped: string[] = [];
  for (const edge of deleted.edges) {
    if (next.edges.some(e => e.id === edge.id)) continue;
    const target = next.nodes.find(n => n.id === edge.target);
    const port = target && inputPorts(target.data).find(p => p.id === edge.targetHandle);
    const occupied = port && !port.multi && next.edges.some(e => e.target === edge.target && e.targetHandle === edge.targetHandle);
    const problem = connectionError(next, get().assets, edge);
    if (occupied || problem) { skipped.push(`${edge.id}: ${occupied ? 'port changed since deletion' : problem}`); continue; }
    const candidate = { ...next, edges: [...next.edges, { ...edge }] };
    // Subjects can close a loop the cable-to-cable check does not see.
    if (findCycle(candidate, get().assets)) { skipped.push(`${edge.id}: would create a loop`); continue; }
    next = candidate;
  }
  return { error: editCompound(sessionId, 'restore', () => next), skipped };
}

/** Both chat Undo and requested agent recovery restore the same deletion snapshot. */
export function restoreNodeDeletion(sessionId: string, itemId: string, nodeIds?: string[]): string | null {
  const item = get().sessions[sessionId]?.feed.find(f => f.id === itemId);
  if (item?.type !== 'notice' || !item.undoNodes || item.undone) return 'This deletion is no longer available to undo.';
  const snapshot = item.undoNodes;
  if (nodeIds?.some(id => !snapshot.nodes.some(n => n.id === id))) return 'A requested node is not part of this deletion.';
  const nodes = nodeIds ? snapshot.nodes.filter(n => nodeIds.includes(n.id)) : snapshot.nodes;
  if (!nodes.length) return 'No deleted nodes selected.';
  const ids = new Set(nodes.map(n => n.id));
  const restored = restoreNodes(sessionId, { nodes, edges: snapshot.edges.filter(e => ids.has(e.source) || ids.has(e.target)) });
  if (restored.error) return restored.error;
  const remaining = snapshot.nodes.filter(n => !ids.has(n.id));
  updateFeedItem(sessionId, itemId, { undone: !remaining.length, undoNodes: { nodes: remaining, edges: snapshot.edges.filter(e => remaining.some(n => n.id === e.source || n.id === e.target)) }, text: `Restored: ${nodes.map(n => n.data.title).join(', ')}.${restored.skipped.length ? ` Connections not restored: ${restored.skipped.join('; ')}` : ''}${remaining.length ? ' Undo is available for the remaining deleted nodes.' : ''}` });
  return null;
}

/** Reuse a saved attempt's controls without executing or selecting its output. */
export function restoreNodeGeneration(sessionId: string, nodeId: string, generationId: string): string | null {
  const st = get(), node = st.sessions[sessionId]?.graph.nodes.find(n => n.id === nodeId), g = st.generations[generationId];
  if (!node || !g || g.sessionId !== sessionId || (g.stepId !== nodeId && (!('generationId' in node.data) || node.data.generationId !== g.id))) return 'This generation does not belong to this node.';
  if (node.data.kind === 'tool') {
    if (!g.op) return 'This generation has no operation parameters.';
    if (node.data.op !== g.op.id) {
      const error = setNodeOp(sessionId, nodeId, g.op.id);
      if (error) return error;
    }
    return patchNodeData(sessionId, nodeId, { params: structuredClone(g.op.params), generationId: node.data.generationId });
  }
  if (!('modelRef' in node.data)) return 'This node has no generation controls.';
  let prompt = g.prompt;
  if (g.nodeRequest) {
    const request = JSON.parse(g.nodeRequest) as { prompt?: string; incoming?: { port: string; value: unknown }[] };
    if (typeof request.prompt === 'string') {
      prompt = request.prompt;
      const input = request.incoming?.find(e => e.port === 'prompt')?.value;
      if (typeof input === 'string' && input.trim()) {
        const prefix = input.trim();
        prompt = prompt === prefix ? '' : prompt.startsWith(`${prefix}\n`) ? prompt.slice(prefix.length + 1) : prompt;
      }
    }
  }
  const error = setNodeModel(sessionId, nodeId, { modelRef: g.modelRef, settings: structuredClone(g.settings) });
  return error ?? patchNodeData(sessionId, nodeId, { prompt });
}

/** Moves the first-measured nodes that stack on their neighbours (see `settleFresh`). Writes the store without an undo step. */
export function settleNewNodes(sessionId: string, fresh: ReadonlySet<string>, measured: Map<string, { width: number; height: number }>): void {
  const graph = useStore.getState().sessions[sessionId]?.graph;
  if (!graph) return;
  // Elements brought from Library keep the places the entry gives them, overlaps included.
  const placed = new Set((graph.groups ?? []).flatMap((g) => Object.keys(g.library?.ids ?? {})));
  const moved = settleFresh(graph.nodes, new Set([...fresh].filter((id) => !placed.has(id))), measured);
  if (!moved.size) return;
  editPresentation(sessionId, (g) => ({ ...g, nodes: g.nodes.map((n) => (moved.has(n.id) ? { ...n, position: moved.get(n.id)! } : n)) }), { silent: true });
}
