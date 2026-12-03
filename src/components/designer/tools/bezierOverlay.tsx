import type { StageState } from '../stageState';
import { bezierPath } from './bezierGeometry';

export function BezierOverlay({ state: { view, bezier: { points, hover } } }: { state: StageState }) {
  if (!points.length) return null;
  const draft = hover ? [...points, { ...hover, dx: 0, dy: 0 }] : points;
  const r = 4 / view.zoom;
  return <svg aria-hidden="true" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', overflow: 'visible' }}>
    <g transform={`translate(${view.x} ${view.y}) scale(${view.zoom})`} fill="none" stroke="#d4f25a" strokeWidth={1.5 / view.zoom}>
      <path d={bezierPath(draft, false)} />
      {points.map((p, i) => <g key={i}>
        {(p.dx !== 0 || p.dy !== 0) && <line x1={p.x - p.dx} y1={p.y - p.dy} x2={p.x + p.dx} y2={p.y + p.dy} />}
        <circle cx={p.x} cy={p.y} r={r} fill="#202020" />
      </g>)}
    </g>
  </svg>;
}
