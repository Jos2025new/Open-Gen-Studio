import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { BezierPoint } from './bezierGeometry';
import { bezierPath } from './bezierGeometry';
import { pathBox } from '../../../engine/design/shapeTools';
import { drawShape } from '../../../engine/design/drawShape';
import { uid } from '../../../lib/id';
import type { UiState } from '../../../store/store';

type Point = { x: number; y: number };
export const addBezierPoint = (points: BezierPoint[], p: Point): BezierPoint[] => [...points, { ...p, dx: 0, dy: 0 }];
export const dragBezierPoint = (points: BezierPoint[], p: Point): BezierPoint[] => points.map((a, i) => i === points.length - 1 ? { ...a, dx: p.x - a.x, dy: p.y - a.y } : a);
export const shouldCloseBezier = (points: BezierPoint[], p: Point, zoom: number): boolean => points.length >= 2 && Math.hypot(points[0].x - p.x, points[0].y - p.y) * zoom <= 8;

export function useBezierSession(sessionId: string, docId: string, tool: string, style: UiState['shape'], inside: RefObject<boolean>) {
  const [points, setPoints] = useState<BezierPoint[]>([]);
  const [hover, setHover] = useState<Point | null>(null);
  const current = useRef(points);
  const update = (next: BezierPoint[]) => { current.current = next; setPoints(next); };
  const cancel = () => { update([]); setHover(null); };
  const finish = (closed: boolean) => {
    if (current.current.length < 2) { cancel(); return; }
    const d = bezierPath(current.current, closed);
    const box = pathBox(d);
    if (box) {
      const { join, cap, miter, dash, dashOffset, paintOrder, fillToken, fillOpacity, strokeToken, strokeOpacity } = style;
      drawShape(sessionId, docId, { id: uid('shp'), type: 'path', d, box0: box, ...box, fill: closed ? style.fill : null,
        stroke: style.stroke ?? (!closed ? style.fill ?? '#ffffff' : null), strokeWidth: style.strokeWidth,
        radius: 0, join, cap, miter, dash, dashOffset, paintOrder, fillToken, fillOpacity, strokeToken, strokeOpacity });
    }
    cancel();
  };
  useEffect(() => { cancel(); }, [docId, tool]);
  useEffect(() => {
    if (tool !== 'bezier') return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (!inside.current || !current.current.length || target?.matches?.('input, textarea, select, [contenteditable="true"]') || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault(); e.stopImmediatePropagation();
        if (e.key === 'Escape') cancel(); else finish(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [tool, docId, sessionId, style, inside]);
  return { points, hover, down(p: Point, zoom: number) { if (shouldCloseBezier(current.current, p, zoom)) { finish(true); return false; } update(addBezierPoint(current.current, p)); setHover(null); return true; },
    move(p: Point) { update(dragBezierPoint(current.current, p)); }, hoverAt: setHover, cancel };
}
