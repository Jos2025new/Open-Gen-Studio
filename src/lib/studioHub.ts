import { useSyncExternalStore } from 'react';

/** Studio sessions hub (Recents | Projects | Browse): one UI-only source shared by App, TopBar, the mobile bar and the desktop sidebar. Not persisted. */
let open = false;
const listeners = new Set<() => void>();

export function setStudioHub(next: boolean): void {
  if (open === next) return;
  open = next;
  listeners.forEach((l) => l());
}

export function useStudioHub(): boolean {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => open, () => false);
}
