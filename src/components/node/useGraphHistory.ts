import { useEffect, useRef, useSyncExternalStore, type RefObject } from 'react';
import { reconcileDeletionNotices, toast, useStore } from '../../store/store';
import { applyEdit } from '../../engine/nodecore/edit';
import { graphEditProblem, lockedNodes } from '../../engine/flow/locks';
import { graphHistory, historyRevision, subscribeGraphHistory, travelGraph } from '../../engine/flow/history';

/** Shared Undo/Redo state, travel action and optional scoped Ctrl+Z/Y shortcuts for Full Nodes and Embedded Nodes. */
export function useGraphHistory(
  sessionId: string,
  opts: { keyboard?: boolean; insideRef?: RefObject<boolean>; onTravel?: () => void } = {},
) {
  const { keyboard = true, insideRef, onTravel } = opts;
  const hasRunning = useStore(
    (s) => s.sessions[sessionId]?.graph.nodes.some(
      (n) => 'generationId' in n.data && Boolean(n.data.generationId) && ['running', 'queued'].includes(s.generations[n.data.generationId!]?.status),
    ) ?? false,
  );
  useSyncExternalStore(subscribeGraphHistory, historyRevision);
  const past = graphHistory(sessionId, 'undo');
  const future = graphHistory(sessionId, 'redo');
  const blocked = lockedNodes(sessionId).size > 0 || hasRunning;

  const travel = (dir: 'undo' | 'redo', count = 1) => {
    const st = useStore.getState();
    const current = st.sessions[sessionId]?.graph;
    if (!current) return;
    const busy = lockedNodes(sessionId).size > 0 || current.nodes.some(
      (n) => 'generationId' in n.data && Boolean(n.data.generationId) && ['running', 'queued'].includes(st.generations[n.data.generationId!]?.status),
    );
    if (busy) return;
    travelGraph(sessionId, current, dir, count, (next) => {
      const problem = graphEditProblem(sessionId, current, next);
      if (problem) { toast(problem, 'error'); return false; }
      applyEdit({ session: sessionId, op: { op: 'travel', graph: next } });
      reconcileDeletionNotices(sessionId);
      return true;
    });
    onTravel?.();
  };

  const travelRef = useRef(travel);
  travelRef.current = travel;

  useEffect(() => {
    if (!keyboard) return;
    const key = (e: KeyboardEvent) => {
      if (insideRef && !insideRef.current) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, [contenteditable]:not([contenteditable="false"])')) return;
      if (!(e.ctrlKey || e.metaKey) || !['z', 'y'].includes(e.key.toLowerCase())) return;
      e.preventDefault();
      travelRef.current(e.key.toLowerCase() === 'y' || e.shiftKey ? 'redo' : 'undo');
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [keyboard, insideRef]);

  return { past, future, blocked, canUndo: !blocked && past.length > 0, canRedo: !blocked && future.length > 0, travel };
}
