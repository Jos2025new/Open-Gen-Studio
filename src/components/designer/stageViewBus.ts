import { useSyncExternalStore } from 'react';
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

export function useStageView(): StageViewSnapshot {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },
    getStageViewSnapshot,
    getStageViewSnapshot,
  );
}

export function subscribeStageCommands(fn: (cmd: StageViewCommand) => void): () => void {
  commandListeners.add(fn);
  return () => { commandListeners.delete(fn); };
}

export function dispatchStageCommand(cmd: StageViewCommand) {
  commandListeners.forEach((fn) => fn(cmd));
}
