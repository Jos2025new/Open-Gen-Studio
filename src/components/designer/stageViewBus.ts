import { useRef, useSyncExternalStore } from 'react';
import type { View, ViewCamera } from '../../engine/design/viewCoordinates';

export type StageFitMode = 'page' | 'width';

export interface StageViewSnapshot {
  docId: string | null;
  view: View;
  size: { w: number; h: number };
  fitMode?: StageFitMode;
}

export type StageViewCommand =
  | { kind: 'setZoom'; zoom: number }
  | { kind: 'centerOn'; x: number; y: number }
  | { kind: 'fitBox'; box: { x: number; y: number; w: number; h: number } }
  | { kind: 'camera'; patch: Partial<ViewCamera> }
  | { kind: 'resetCamera' }
  | { kind: 'fit' }
  | { kind: 'fitWidth' };

let snapshot: StageViewSnapshot = {
  docId: null,
  view: { zoom: 1, x: 0, y: 0 },
  size: { w: 800, h: 600 },
};

const listeners = new Set<() => void>();
const commandListeners = new Set<(cmd: StageViewCommand) => void>();

export function publishStageView(next: StageViewSnapshot) {
  snapshot = next;
  listeners.forEach((fn) => fn());
}

export function getStageViewSnapshot(): StageViewSnapshot {
  return snapshot;
}

const subscribeStageView = (cb: () => void) => {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
};

export function useStageView(): StageViewSnapshot {
  return useSyncExternalStore(subscribeStageView, getStageViewSnapshot, getStageViewSnapshot);
}

export function useStageViewSelector<T>(
  selector: (snap: StageViewSnapshot) => T,
  isEqual: (a: T, b: T) => boolean = Object.is,
): T {
  const cacheRef = useRef<{ has: boolean; value: T }>({ has: false, value: undefined as T });
  const getSelection = () => {
    const next = selector(getStageViewSnapshot());
    const cache = cacheRef.current;
    if (cache.has && isEqual(cache.value, next)) return cache.value;
    cache.has = true;
    cache.value = next;
    return next;
  };
  return useSyncExternalStore(subscribeStageView, getSelection, getSelection);
}

export function subscribeStageCommands(fn: (cmd: StageViewCommand) => void): () => void {
  commandListeners.add(fn);
  return () => { commandListeners.delete(fn); };
}

export function dispatchStageCommand(cmd: StageViewCommand) {
  commandListeners.forEach((fn) => fn(cmd));
}
