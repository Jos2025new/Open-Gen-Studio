import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { DesignDoc } from '../../engine/types';
import { setUi } from '../../store/store';
import { onlyPick, useObjectSelection } from '../../engine/design/objectSelection';
import { serializeSegs, type Pt } from '../../engine/design/pathNodes';
import { applyBuilder, builderModel, faceAt, pickedShapes } from '../../engine/design/shapeBuilder';
import { documentToScreen, screenToDocument, stageOriginRect, type View } from '../../engine/design/viewCoordinates';
import { boardKey } from './boardKey';
import '../../styles/shape-builder.css';

/*
 * Shape Builder (Shift+M, Illustrator's tool): with two or more shapes picked, the regions they make are shown as you
 * hover them; click or drag across regions to merge them into one shape; Delete mode (the toggle, or Alt held) removes them
 * instead, Esc cancels the drag. Faces come from engine/design/shapeBuilder.ts (computed once per set of shapes). It covers the canvas while
 * the tool is active, so the Stage never sees its pointer events (wheel zoom is passed on to the canvas).
 */
type Gesture = { start: Pt; startFace: number; touched: number[]; last: Pt; trail: Pt[]; layerId: string; ids: string[] };

export function ShapeBuilder({ view, sessionId, doc }: { view: View; sessionId: string; doc: DesignDoc }) {
  const pick = onlyPick(useObjectSelection((st) => st.byDoc[doc.id]));
  const got = pickedShapes(doc, pick);
  const model = got ? builderModel(got.shapes) : null;
  const ref = useRef<SVGSVGElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [hover, setHover] = useState(-1);
  const [, redraw] = useState(0);
  const [alt, setAlt] = useState(false);
  const [del, setDel] = useState(false); // Delete mode chosen with the visible toggle; Alt flips it while held
  const space = useRef(false);
  const page = (e: { clientX: number; clientY: number }): Pt => { const p = screenToDocument({ x: e.clientX, y: e.clientY }, view, stageOriginRect(ref.current)); return [p.x, p.y]; };
  const scr = (p: Pt): Pt => { const q = documentToScreen({ x: p[0], y: p[1] }, view, { left: 0, top: 0 }); return [q.x, q.y]; };
  const cancel = () => { gesture.current = null; redraw((n) => n + 1); };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code === 'Space') { space.current = e.type === 'keydown'; return; }
      if (e.key === 'Alt') { setAlt(e.type === 'keydown'); return; }
      if (e.key !== 'Escape' || !boardKey(e)) return;
      e.stopImmediatePropagation();
      if (gesture.current) cancel(); else setUi({ tool: 'move' });
    };
    window.addEventListener('keydown', key, true); window.addEventListener('keyup', key, true);
    // Alt can be swallowed by the window manager (its keyup never arrives): losing focus drops it.
    const blur = () => { setAlt(false); space.current = false; };
    window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('keyup', key, true); window.removeEventListener('blur', blur); };
  }, []);
  useEffect(() => {
    // Middle button and Space+drag pan the Stage: hand it the press and capture the pointer there, so it gets the rest of the drag.
    // Wheel events bubble directly to `.stage` (which owns `onWheel` and non-passive `preventDefault`).
    const el = ref.current, canvas = el?.parentElement?.querySelector('canvas.stage-canvas');
    if (!el || !canvas) return;
    const pan = (e: PointerEvent) => {
      if (e.button === 0 && !space.current) return;
      e.preventDefault(); e.stopPropagation();
      try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      canvas.dispatchEvent(new (typeof PointerEvent === 'function' ? PointerEvent : MouseEvent)('pointerdown', { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY, button: e.button, buttons: e.buttons, pointerId: e.pointerId } as PointerEventInit));
    };
    el.addEventListener('pointerdown', pan, true);
    return () => { el.removeEventListener('pointerdown', pan, true); };
  }, [!!got]);

  const touch = (g: Gesture, to: Pt) => {
    // Sample the way between pointer events, every 2 screen px, so a fast drag cannot skip a thin region.
    const n = Math.max(1, Math.ceil((Math.hypot(to[0] - g.last[0], to[1] - g.last[1]) * view.zoom) / 2));
    for (let i = 1; i <= n; i++) {
      const f = faceAt(model!, [g.last[0] + ((to[0] - g.last[0]) * i) / n, g.last[1] + ((to[1] - g.last[1]) * i) / n]);
      if (f >= 0 && !g.touched.includes(f)) g.touched.push(f);
    }
    g.last = to; g.trail.push(to);
  };
  const done = (e: React.PointerEvent) => {
    const g = gesture.current;
    gesture.current = null;
    if (g && g.touched.length) applyBuilder(sessionId, doc.id, g.layerId, g.ids, g.touched, del !== e.altKey ? 'delete' : 'merge', g.startFace);
    redraw((n) => n + 1);
  };

  const note = !got ? 'Shape Builder: pick two or more shapes with the Edit tool first (Shift-click), then come back.'
    : model!.faces === null ? 'These shapes are too complex for the Shape Builder. Pick fewer or simpler shapes.'
    : model!.shapes.length < 2 ? 'Shape Builder needs two or more shapes with a fill.' : null;
  const g = gesture.current, touched = g?.touched ?? [];
  const faces = model?.faces ?? [];
  const mode = del !== alt ? 'delete' : 'merge';
  const [stageHost, setStageHost] = useState<Element | null>(null);
  useLayoutEffect(() => {
    setStageHost(ref.current?.closest('.stage') ?? null);
  }, []);
  const hud = <>
    {!note && <div className="shape-builder-mode" role="group" aria-label="Shape Builder mode">
      {([['merge', 'Merge', 'Drag across regions to merge them into one shape'], ['delete', 'Delete', 'Drag across regions to delete them · hold Alt to flip the mode for a moment']] as const).map(([m, label, tip]) =>
        <button key={m} type="button" className={`opt sb-mode${(m === 'delete') === del ? ' is-on' : ''}${m === 'delete' ? ' is-delete' : ''}`} aria-pressed={(m === 'delete') === del} data-tip={tip} onClick={() => setDel(m === 'delete')}>{label}</button>)}
    </div>}
    {note && <div className="stage-hint">{note}</div>}
  </>;
  return <>
    <svg ref={ref} className="stroke-ruler shape-knots shape-builder is-placing" aria-label="Shape Builder"
      onPointerDown={(e) => {
        if (e.button !== 0 || !got || !model?.faces) return;
        e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId);
        const p = page(e), f = faceAt(model, p);
        gesture.current = { start: p, startFace: f, touched: f >= 0 ? [f] : [], last: p, trail: [p], layerId: got.layerId, ids: got.shapes.map((s) => s.id) };
        setAlt(e.altKey); redraw((n) => n + 1);
      }}
      onPointerMove={(e) => {
        if (!model?.faces) return;
        setAlt(e.altKey);
        const p = page(e), cur = gesture.current;
        if (cur) { touch(cur, p); redraw((n) => n + 1); } else setHover(faceAt(model, p));
      }}
      onPointerUp={done} onPointerCancel={cancel} onPointerLeave={() => setHover(-1)}>
      <rect x={-4000} y={-4000} width={12000} height={12000} fill="transparent" />
      <defs>
        {['sb-hatch', 'sb-hatch-del'].map((id) => <pattern key={id} id={id} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line className={id} x1="0" y1="0" x2="0" y2="6" /></pattern>)}
      </defs>
      {faces.map((f, i) => {
        const on = touched.includes(i), over = !g && hover === i;
        if (!on && !over) return null;
        const d = serializeSegs(f.segs.map((s) => ({ c: s.c, p: s.p.map(scr) })));
        return <path key={i} className={`sb-face ${on ? 'is-touched' : 'is-hover'}${mode === 'delete' ? ' is-delete' : ''}`} d={d} fillRule="evenodd" data-face={i} />;
      })}
      {g && g.trail.length > 1 && <polyline className={`sb-trail${mode === 'delete' ? ' is-delete' : ''}`} points={g.trail.map((q) => scr(q).join(',')).join(' ')} />}
    </svg>
    {stageHost ? createPortal(hud, stageHost) : hud}
  </>;
}
