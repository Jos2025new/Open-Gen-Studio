import { useEffect, type MutableRefObject } from 'react';
import { copyNodes, groupNodes, hasNodeClipboard, pasteNodes, ungroup, wholeGroup } from '../../engine/flow/arrange';
import { toast, useStore } from '../../store/store';
import type { NodeTool } from './CanvasNavigation';

const inField = (t: EventTarget | null) => t instanceof Element && Boolean(t.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])'));

interface UseCanvasShortcutsOpts {
  sessionId: string;
  embedded: boolean;
  insideRef: MutableRefObject<boolean>;
  toolRef: MutableRefObject<NodeTool>;
  lastTool: MutableRefObject<'select' | 'pan'>;
  pickToolRef: MutableRefObject<(t: NodeTool) => void>;
  selectedRef: MutableRefObject<Set<string>>;
  requestDeleteRef: MutableRefObject<(nodes: string[], edges?: string[], after?: () => void) => void>;
  importImages: (files: File[], position?: { x: number; y: number }) => Promise<void>;
  selectNodes: (ids: Iterable<string>) => void;
}

/** Paste (images or copied nodes), cut-tool toggle (X/Escape), and Ctrl/Cmd+C/X/G/Shift+G shortcuts on the node canvas. */
export function useCanvasShortcuts({
  sessionId,
  embedded,
  insideRef,
  toolRef,
  lastTool,
  pickToolRef,
  selectedRef,
  requestDeleteRef,
  importImages,
  selectNodes,
}: UseCanvasShortcutsOpts) {
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if (!insideRef.current || e.defaultPrevented || inField(e.target)) return;
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (!files.length) {
        if (!hasNodeClipboard()) return;
        e.preventDefault();
        const ids = pasteNodes(sessionId);
        if (ids.length) selectNodes(ids);
        return;
      }
      e.preventDefault();
      void importImages(files);
    };
    document.addEventListener('paste', paste);
    return () => document.removeEventListener('paste', paste);
  }, [importImages, sessionId, insideRef, selectNodes]);

  useEffect(() => {
    if (embedded) return;
    const key = (e: KeyboardEvent) => {
      if (!insideRef.current || e.ctrlKey || e.metaKey || e.altKey || inField(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === 'x') {
        e.preventDefault();
        pickToolRef.current(toolRef.current === 'cut' ? lastTool.current : 'cut');
      } else if (k === 'escape' && toolRef.current === 'cut') {
        pickToolRef.current(lastTool.current);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [embedded, insideRef, lastTool, pickToolRef, toolRef]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!insideRef.current || !(e.ctrlKey || e.metaKey) || inField(e.target)) return;
      const g = useStore.getState().sessions[sessionId]?.graph;
      const ids = g?.nodes.filter((n) => selectedRef.current.has(n.id)).map((n) => n.id) ?? [];
      const gids = g?.groups?.filter((x) => selectedRef.current.has(x.id)).map((x) => x.id) ?? [];
      const k = e.key.toLowerCase();
      if ((!ids.length && !gids.length) || window.getSelection()?.toString()) return;
      if (k === 'c') {
        const n = copyNodes(sessionId, ids, gids);
        toast(`Copied ${n}`, 'success');
      } else if (k === 'x') {
        requestDeleteRef.current([...gids, ...ids], [], () => {
          copyNodes(sessionId, ids, gids);
        });
      } else if (k === 'g' && e.shiftKey) {
        const grp = gids.length === 1 ? g?.groups?.find((x) => x.id === gids[0]) : wholeGroup(g!, ids);
        if (grp) ungroup(sessionId, grp.id);
      } else if (k === 'g' && gids.length + ids.length > 1) {
        groupNodes(sessionId, [...gids, ...ids]);
      } else {
        return;
      }
      e.preventDefault();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [sessionId, insideRef, selectedRef, requestDeleteRef]);
}
