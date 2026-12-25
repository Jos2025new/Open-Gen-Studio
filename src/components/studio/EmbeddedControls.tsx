import type { ReactNode, RefObject } from 'react';
import { Panel, useReactFlow } from '@xyflow/react';
import { Maximize, Minus, Plus, Redo2, Trash, Undo2 } from '../ui/icons';
import { IconButton } from '../ui/primitives';
import { useGraphHistory } from '../node/useGraphHistory';

export interface EmbeddedControlsProps {
  sessionId: string;
  insideRef: RefObject<boolean>;
  add?: ReactNode;
  selectedCount: number;
  onDelete: () => void;
}

/** Essential embedded Nodes bar: Add node, Undo/Redo (scoped Ctrl+Z/Y), Delete selection, and Zoom/Fit in one compact horizontal row. */
export function EmbeddedControls({ sessionId, insideRef, add, selectedCount, onDelete }: EmbeddedControlsProps) {
  const rf = useReactFlow();
  const { canUndo, canRedo, travel } = useGraphHistory(sessionId, { keyboard: true, insideRef });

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
