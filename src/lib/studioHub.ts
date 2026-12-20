import { useSyncExternalStore } from 'react';

export type StudioHubTab = 'recents' | 'projects' | 'browse';

/** Studio sessions hub (Recents | Projects | Browse): one UI-only source shared by App, TopBar, the mobile bar and the desktop sidebar. Not persisted. */
let open = false;
let tab: StudioHubTab = 'recents';
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export function setStudioHub(next: boolean, nextTab?: StudioHubTab): void {
  const tabChanged = nextTab !== undefined && nextTab !== tab;
  if (open === next && !tabChanged) return;
  open = next;
  if (nextTab !== undefined) tab = nextTab;
  notify();
}

export function setStudioHubTab(nextTab: StudioHubTab): void {
  if (tab === nextTab) return;
  tab = nextTab;
  notify();
}

export function useStudioHub(): boolean {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => open, () => false);
}

export function useStudioHubTab(): StudioHubTab {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => tab, () => 'recents');
}
