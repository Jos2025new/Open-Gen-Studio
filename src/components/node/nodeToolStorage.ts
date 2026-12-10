import type { ReactFlowInstance } from '@xyflow/react';
import { uploadFiles } from '../../engine/actions';
import { addNode } from '../../engine/flow/actions';
import { estimatedHeight, findFreePosition, NODE_WIDTH, type NodeRect } from '../../engine/flow/graph';
import type { Generation, GraphNodeData } from '../../engine/types';
import { prepareImportFile } from '../../lib/imports';
import { toast } from '../../store/store';
import type { NodeTool } from './CanvasNavigation';

const TOOL_KEY = 'ogs.nodeTool.v2';

/** The remembered canvas tool (select or pan); the passing cut tool is never stored. */
export function loadNodeTool(): NodeTool {
  try { return localStorage.getItem(TOOL_KEY) === 'select' ? 'select' : 'pan'; } catch { return 'pan'; }
}

/** A chat result offered for import into the canvas. */
export function chatItem(g: Generation): { id: string; assetId: string; label: string } {
  return { id: g.id, assetId: g.assetIds[0], label: g.op ? g.op.id.replace(/_/g, ' ') : g.prompt.split(/[.,\n]/)[0].slice(0, 60) || g.kind };
}

/** Convert/upload dropped or pasted image files and place them as Asset nodes on the canvas. */
export async function importImageNodes(
  sessionId: string,
  files: File[],
  canvas: HTMLDivElement | null,
  rf: ReactFlowInstance,
  liveOccupied: () => NodeRect[],
  selectNodes: (ids: Iterable<string>) => void,
  position?: { x: number; y: number },
): Promise<void> {
  // EPS and HEIC/HEIF become PNG first (the same conversion as the Designer); unreadable files say why.
  const ready: File[] = [];
  for (const f of files) {
    const r = await prepareImportFile(f);
    if (typeof r === 'string') toast(r, 'error'); else ready.push(r);
  }
  const images = ready.filter((f) => f.type.startsWith('image/'));
  if (!images.length) return;
  const r = canvas?.getBoundingClientRect();
  const pos = position ?? (r ? rf.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2.6 }) : { x: 0, y: 0 });
  const ids = await uploadFiles(images);
  const occ = liveOccupied();
  const added = ids.map((assetId, i) => {
    const data: GraphNodeData = { kind: 'asset', title: 'Image', assetId };
    const h = estimatedHeight(data);
    const p = findFreePosition({ x: pos.x - NODE_WIDTH / 2 + i * (NODE_WIDTH + 30), y: pos.y }, { width: NODE_WIDTH, height: h }, occ, { gapX: 48, gapY: 56 });
    occ.push({ x: p.x, y: p.y, width: NODE_WIDTH, height: h });
    return addNode(sessionId, data, p);
  });
  if (added.length) selectNodes(added);
}
