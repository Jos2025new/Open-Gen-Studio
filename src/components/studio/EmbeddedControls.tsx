import { useSyncExternalStore, type ReactNode } from 'react';
import { Panel, useReactFlow } from '@xyflow/react';
import { Maximize, Minus, Plus, Redo2, Trash, Undo2 } from '../ui/icons';
import { IconButton } from '../ui/primitives';
import { reconcileDeletionNotices, toast, useStore } from '../../store/store';
import { applyEdit } from '../../engine/nodecore/edit';
import { graphEditProblem, lockedNodes } from '../../engine/flow/locks';
import { graphHistory, historyRevision, subscribeGraphHistory, travelGraph } from '../../engine/flow/history';

export interface EmbeddedControlsProps {
  sessionId: string;
  add?: ReactNode;
  selectedCount: number;
  onDelete: () => void;
}

/** Essential embedded Nodes bar: Add node, Undo/Redo, Delete selection, and Zoom/Fit in one compact horizontal row. */
export function EmbeddedControls({ sessionId, add, selectedCount, onDelete }: EmbeddedControlsProps) {
  const rf = useReactFlow();
  const hasRunning = useStore((s) => s.sessions[sessionId]?.graph.nodes.some((n) => 'generationId' in n.data && Boolean(n.data.generationId) && ['running', 'queued'].includes(s.generations[n.data.generationId!]?.status)) ?? false);
  useSyncExternalStore(subscribeGraphHistory, historyRevision);
  const blocked = lockedNodes(sessionId).size > 0 || hasRunning;
  const canUndo = !blocked && graphHistory(sessionId, 'undo').length > 0;
  const canRedo = !blocked && graphHistory(sessionId, 'redo').length > 0;

  const travel = (dir: 'undo' | 'redo') => {
    const st = useStore.getState();
    const current = st.sessions[sessionId]?.graph;
    if (!current) return;
    const busy = lockedNodes(sessionId).size > 0 || current.nodes.some((n) => 'generationId' in n.data && Boolean(n.data.generationId) && ['running', 'queued'].includes(st.generations[n.data.generationId!]?.status));
    if (busy) return;
    travelGraph(sessionId, current, dir, 1, (next) => {
      const problem = graphEditProblem(sessionId, current, next);
      if (problem) { toast(problem, 'error'); return false; }
      applyEdit({ session: sessionId, op: { op: 'travel', graph: next } });
      reconcileDeletionNotices(sessionId);
      return true;
    });
  };

  return (
    <Panel position="bottom-left" className="canvas-navigation studio-node-controls">
      {add}
      <span className="studio-node-sep" aria-hidden="true" />
      <IconButton icon={Undo2} label="Undo" size="sm" disabled={!canUndo} onClick={() => travel('undo')} />
      <IconButton icon={Redo2} label="Redo" size="sm" disabled={!canRedo} onClick={() => travel('redo')} />
      {selectedCount > 0 ? <IconButton icon={Trash} label="Delete selected" size="sm" tone="danger" onClick={onDelete} /> : null}
      <span className="studio-node-sep" aria-hidden="true" />
      <IconButton icon={Minus} label="Zoom out" size="sm" onClick={() => void rf.zoomOut({ duration: 150 })} />
      <IconButton icon={Plus} label="Zoom in" size="sm" onClick={() => void rf.zoomIn({ duration: 150 })} />
      <IconButton icon={Maximize} label="Fit view" size="sm" onClick={() => void rf.fitView({ padding: 0.2, duration: 150 })} />
    </Panel>
  );
}
