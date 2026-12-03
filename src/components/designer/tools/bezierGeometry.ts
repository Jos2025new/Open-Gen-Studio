export interface BezierPoint { x: number; y: number; dx: number; dy: number }

/** Each drag points the outgoing tangent; its opposite is the incoming tangent. */
export function bezierPath(points: BezierPoint[], closed: boolean): string {
  if (!points.length) return '';
  const first = points[0];
  const segment = (a: BezierPoint, b: BezierPoint) =>
    a.dx || a.dy || b.dx || b.dy
      ? `C ${a.x + a.dx} ${a.y + a.dy} ${b.x - b.dx} ${b.y - b.dy} ${b.x} ${b.y}`
      : `L ${b.x} ${b.y}`;
  let path = `M ${first.x} ${first.y}`;
  for (let i = 1; i < points.length; i++) path += ` ${segment(points[i - 1], points[i])}`;
  if (closed && points.length > 1) path += ` ${segment(points[points.length - 1], first)} Z`;
  return path;
}
