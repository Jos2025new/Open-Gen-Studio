/*
 * Previews that redraw a whole document or layer (Navigator, layer thumbnails) wait for the pointer to be released:
 * during a drag they would repaint every object on every move, which in large scenes cost as much as the stage.
 * One listener set for the page; the latest redraw per key runs once at release.
 */
const held = new Set<number>();
const waiting = new Map<object, () => void>();
let listening = false;

function flush(): void {
  if (held.size) return;
  const runs = [...waiting.values()];
  waiting.clear();
  for (const run of runs) run();
}
function listen(): void {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('pointerdown', (e) => held.add(e.pointerId), true);
  const release = (e: PointerEvent) => { held.delete(e.pointerId); flush(); };
  window.addEventListener('pointerup', release, true);
  window.addEventListener('pointercancel', release, true);
  // A lost pointerup must not keep previews stale.
  window.addEventListener('blur', () => { held.clear(); flush(); });
}

listen();

/** Runs `redraw` now, or at the end of the current pointer gesture (only the latest one per `key`). */
export function redrawWhenReleased(key: object, redraw: () => void): void {
  if (!held.size) { waiting.delete(key); redraw(); return; }
  waiting.set(key, redraw);
}
/** Forget a pending redraw (an unmounted preview). */
export function cancelRedraw(key: object): void { waiting.delete(key); }
