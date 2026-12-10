import { useRef, useState, type MutableRefObject, type PointerEvent } from 'react';
import type { ReactFlowInstance } from '@xyflow/react';
import { NODE_WIDTH } from '../../engine/flow/graph';
import type { Graph } from '../../engine/types';
import { isNodeSelectable } from './CanvasElements';
import type { NodeTool } from './CanvasNavigation';

interface UseBoxSelectOpts {
  tool: NodeTool;
  graph: Graph;
  hidden: Set<string>;
  measuredRef: MutableRefObject<Map<string, { width: number; height: number }>>;
  selected: Set<string>;
  selectNodes: (ids: Iterable<string>) => void;
  setSelected: (next: Set<string>) => void;
  rf: Pick<ReactFlowInstance, 'screenToFlowPosition'>;
}

/** Double-press on the empty canvas and hold: a selection box (screen coordinates inside .node-canvas). */
export function useBoxSelect({ tool, graph, hidden, measuredRef, selected, selectNodes, setSelected, rf }: UseBoxSelectOpts) {
  const lastPress = useRef<{ t: number; x: number; y: number } | null>(null);
  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  // d3-zoom pans on mousedown, which follows pointerdown: block it too while a box is being drawn.
  const boxing = useRef(false);

  const onBoxDown = (e: PointerEvent<HTMLDivElement>) => {
    if (tool !== 'pan' || e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (!target.closest('.react-flow__pane') || target.closest('.react-flow__node, .react-flow__panel, .react-flow__edge')) {
      lastPress.current = null;
      return;
    }
    const prev = lastPress.current;
    const now = performance.now();
    lastPress.current = { t: now, x: e.clientX, y: e.clientY };
    if (!prev || now - prev.t > 350 || Math.hypot(e.clientX - prev.x, e.clientY - prev.y) > 12) return;
    // Second press: take the pointer away from React Flow's pan for this gesture.
    e.stopPropagation();
    e.preventDefault();
    lastPress.current = null;
    boxing.current = true;
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    e.currentTarget.setPointerCapture(e.pointerId);
    setBox({ x0: x, y0: y, x1: x, y1: y });
  };

  const onBoxMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!box) return;
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    setBox({ ...box, x1: e.clientX - r.left, y1: e.clientY - r.top });
  };

  const onBoxUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!box) return;
    e.stopPropagation();
    boxing.current = false;
    const r = e.currentTarget.getBoundingClientRect();
    const a = rf.screenToFlowPosition({ x: r.left + Math.min(box.x0, box.x1), y: r.top + Math.min(box.y0, box.y1) });
    const b = rf.screenToFlowPosition({ x: r.left + Math.max(box.x0, box.x1), y: r.top + Math.max(box.y0, box.y1) });
    setBox(null);
    if (b.x - a.x < 2 && b.y - a.y < 2) return;
    // Partial overlap counts, as with the Select tool, sharing the same selectability rule.
    const hit = graph.nodes.filter((n) => {
      if (!isNodeSelectable(n.id, hidden)) return false;
      const m = measuredRef.current.get(n.id) ?? { width: NODE_WIDTH, height: 120 };
      return n.position.x < b.x && n.position.x + m.width > a.x && n.position.y < b.y && n.position.y + m.height > a.y;
    }).map((n) => n.id);
    if (e.shiftKey || e.ctrlKey || e.metaKey) setSelected(new Set([...selected, ...hit]));
    else selectNodes(hit);
  };

  return { box, boxing, onBoxDown, onBoxMove, onBoxUp };
}
