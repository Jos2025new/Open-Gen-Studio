import { useSyncExternalStore } from 'react';

export interface ViewportDisplayState {
  wireframe: boolean;
  fxEnabled: boolean;
  overlays: boolean;
}

const DEFAULT_STATE: ViewportDisplayState = {
  wireframe: false,
  fxEnabled: true,
  overlays: true,
};

/** Ephemeral UI-only viewport display state (never persisted to DesignDoc, never pushes undo, never affects exports). */
let state: ViewportDisplayState = DEFAULT_STATE;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((l) => l());
}

export function getViewportDisplay(): ViewportDisplayState {
  return state;
}

export function setViewportDisplay(patch: Partial<ViewportDisplayState>): void {
  const next: ViewportDisplayState = {
    wireframe: patch.wireframe ?? state.wireframe,
    fxEnabled: patch.fxEnabled ?? state.fxEnabled,
    overlays: patch.overlays ?? state.overlays,
  };
  if (
    next.wireframe === state.wireframe &&
    next.fxEnabled === state.fxEnabled &&
    next.overlays === state.overlays
  ) {
    return;
  }
  state = next;
  emit();
}

export function toggleWireframe(): void {
  setViewportDisplay({ wireframe: !state.wireframe });
}

export function toggleFxEnabled(): void {
  setViewportDisplay({ fxEnabled: !state.fxEnabled });
}

export function toggleOverlays(): void {
  setViewportDisplay({ overlays: !state.overlays });
}

export function resetViewportDisplay(): void {
  if (
    state.wireframe === DEFAULT_STATE.wireframe &&
    state.fxEnabled === DEFAULT_STATE.fxEnabled &&
    state.overlays === DEFAULT_STATE.overlays
  ) {
    return;
  }
  state = DEFAULT_STATE;
  emit();
}

export function useViewportDisplay(): ViewportDisplayState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    getViewportDisplay,
    () => DEFAULT_STATE,
  );
}
