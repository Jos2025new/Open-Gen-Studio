export interface Point { x: number; y: number }
export interface ViewCamera { flipX?: boolean; flipY?: boolean; rotate?: number }
export interface View extends Point, ViewCamera { zoom: number }
type Origin = { left: number; top: number; width?: number; height?: number };

export function normalizeAngle(deg = 0): number {
  const n = ((deg % 360) + 360) % 360;
  return n === 360 ? 0 : n;
}

export function hasCameraTransform(camera?: ViewCamera): boolean {
  return Boolean(camera && (camera.flipX || camera.flipY || normalizeAngle(camera.rotate ?? 0) !== 0));
}

/** Extra margin around the canvas when rotated so corners and edges of `.stage` are 100% covered with zero dead zones. */
export function stageCanvasPadding(size: { w: number; h: number }, camera?: ViewCamera): number {
  if (!normalizeAngle(camera?.rotate ?? 0)) return 0;
  const diag = Math.hypot(size.w, size.h);
  return Math.max(0, Math.ceil((diag - Math.min(size.w, size.h)) / 2));
}

/** Map a client-space delta (e.g. pan drag) into untransformed viewport space. */
export function unprojectViewportDelta(dx: number, dy: number, camera?: ViewCamera): Point {
  if (!hasCameraTransform(camera)) return { x: dx, y: dy };
  const rad = (normalizeAngle(camera?.rotate ?? 0) * Math.PI) / 180;
  const c = Math.cos(rad), s = Math.sin(rad);
  const rx = dx * c + dy * s;
  const ry = -dx * s + dy * c;
  return { x: camera?.flipX ? -rx : rx, y: camera?.flipY ? -ry : ry };
}

/** Map a client point relative to the untransformed stage wrapper into untransformed local viewport coordinates. */
export function unprojectViewportPoint(point: Point, origin: Origin, camera?: ViewCamera): Point {
  const lx = point.x - origin.left;
  const ly = point.y - origin.top;
  if (!hasCameraTransform(camera) || !origin.width || !origin.height) return { x: lx, y: ly };
  const cx = origin.width / 2;
  const cy = origin.height / 2;
  const u = unprojectViewportDelta(lx - cx, ly - cy, camera);
  return { x: cx + u.x, y: cy + u.y };
}

/** Return the untransformed `.stage` rect (when inside a CSS-transformed `.stage-viewport`), or the element's own rect. */
export function stageOriginRect(el: Element | null): Origin {
  const host = el?.closest?.('.stage') ?? el;
  return host ? host.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
}

/** Map a client pointer event into untransformed local stage viewport coordinates. */
export function stageLocalPoint(e: { clientX: number; clientY: number }, el: Element | null, camera?: ViewCamera): Point {
  return unprojectViewportPoint({ x: e.clientX, y: e.clientY }, stageOriginRect(el), camera);
}

export function screenToDocument(point: Point, view: View, origin: Origin): Point {
  const local = unprojectViewportPoint(point, origin, view);
  return { x: (local.x - view.x) / view.zoom, y: (local.y - view.y) / view.zoom };
}
export function documentToScreen(point: Point, view: View, origin: Origin): Point {
  return { x: origin.left + view.x + point.x * view.zoom, y: origin.top + view.y + point.y * view.zoom };
}
export const MAX_ZOOM = 32;

export function zoomAt(view: View, px: number, py: number, factor: number): View {
  // Up to 3200 %, as Photoshop: close enough to paint single pixels.
  const zoom = Math.min(MAX_ZOOM, Math.max(0.05, view.zoom * factor));
  const k = zoom / view.zoom;
  return { ...view, zoom, x: px - (px - view.x) * k, y: py - (py - view.y) * k };
}
