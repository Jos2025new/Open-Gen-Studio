import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { DesignDoc } from '../../engine/types';
import { setUi, toast, useStore } from '../../store/store';
import { knifeCut, knifeCutDocument } from '../../engine/design/knifeCut';
import type { Pt } from '../../engine/design/pathNodes';
import { documentToScreen, screenToDocument, stageOriginRect, type View } from '../../engine/design/viewCoordinates';
import { Toggle } from '../ui/primitives';
import { InlineSlider } from './InlineControls';
import { useBoardOverlay } from './useBoardOverlay';
import type { ToolSettingsProps } from './tools/types';
import '../../styles/shape-builder.css';

/*
 * Knife tool (Shift+K): drag a line across the page and every picked object it crosses is cut (nothing picked: every object of the
 * active layer it crosses); hold Shift for a straight line, Esc cancels the drag. With «Cut the document» on, a straight vertical or
 * horizontal line splits the page into two documents instead. The cutting is engine/design/knifeCut.ts. Like the Shape Builder, the overlay
 * covers the canvas; middle button and Space+drag pass to the Stage to pan.
 */
export function Knife({ view, sessionId, doc }: { view: View; sessionId: string; doc: DesignDoc }) {
  const ref = useRef<SVGSVGElement>(null);
  const line = useRef<Pt[] | null>(null);
  const [, redraw] = useState(0);
  const onDocument = useStore((s) => !!s.ui.knifeDocument);
  const [host, setHost] = useState<Element | null>(null);
  useLayoutEffect(() => { setHost(ref.current?.closest('.stage') ?? null); }, []);
  const page = (e: { clientX: number; clientY: number }): Pt => { const p = screenToDocument({ x: e.clientX, y: e.clientY }, view, stageOriginRect(ref.current)); return [p.x, p.y]; };
  const scr = (p: Pt) => { const q = documentToScreen({ x: p[0], y: p[1] }, view, { left: 0, top: 0 }); return `${q.x},${q.y}`; };

  useBoardOverlay(ref, () => { if (line.current) { line.current = null; redraw((n) => n + 1); } else setUi({ tool: 'move' }); });

  const move = (e: React.PointerEvent) => {
    const cur = line.current;
    if (!cur) return;
    const p = page(e);
    if (e.shiftKey || onDocument) { cur.splice(1, cur.length, p); } else if (Math.hypot(p[0] - cur[cur.length - 1][0], p[1] - cur[cur.length - 1][1]) * view.zoom >= 2) cur.push(p);
    redraw((n) => n + 1);
  };
  const up = (e: React.PointerEvent) => {
    const cur = line.current;
    line.current = null;
    if (cur && cur.length > 1 && Math.hypot(cur[cur.length - 1][0] - cur[0][0], cur[cur.length - 1][1] - cur[0][1]) * view.zoom > 3) {
      // A straight line (Shift, or the document cut) is two points however it was dragged.
      const pts = e.shiftKey || onDocument ? [cur[0], cur[cur.length - 1]] : cur;
      if (onDocument) void knifeCutDocument(sessionId, doc.id, pts);
      else if (!knifeCut(sessionId, doc.id, pts)) toast('The line did not cross anything to cut. Pick objects or draw across the active layer.', 'info', 3000);
    }
    redraw((n) => n + 1);
  };
  const hint = onDocument ? 'Knife: drag a straight vertical or horizontal line to split the document in two · Esc cancels'
    : 'Knife: drag a line across objects to cut them (picked ones, else the active layer) · Shift = straight line · Esc cancels';
  const pts = line.current;
  return <>
    <svg ref={ref} className="stroke-ruler shape-knots shape-builder is-placing knife" aria-label="Knife"
      onPointerDown={(e) => { if (e.button !== 0) return; e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); const p = page(e); line.current = [p, p]; redraw((n) => n + 1); }}
      onPointerMove={move} onPointerUp={up} onPointerCancel={() => { line.current = null; redraw((n) => n + 1); }}>
      <rect x={-4000} y={-4000} width={12000} height={12000} fill="transparent" />
      {pts && pts.length > 1 && <polyline className="sb-trail is-delete" points={pts.map(scr).join(' ')} />}
    </svg>
    {host ? createPortal(<div className="stage-hint">{hint}</div>, host) : <div className="stage-hint">{hint}</div>}
  </>;
}

/** Tool settings of the Knife (toolbox card): the document cut. */
export function KnifeSettings(_: ToolSettingsProps) {
  const on = useStore((s) => !!s.ui.knifeDocument), gap = useStore((s) => s.ui.cutGap ?? 0);
  // Gap: the same ui.cutGap as the node editor's Cut mode (NodeEditBar), the space left between the cut pieces.
  return <div className="knife-settings">
    <Toggle checked={on} onChange={(v) => setUi({ knifeDocument: v })} label="Cut the document" />
    <InlineSlider label="Gap" unit="px" min={0} max={20} step={0.5} allowManualOverflow value={gap} onChange={(v) => setUi({ cutGap: Math.max(0, v) })} />
  </div>;
}
