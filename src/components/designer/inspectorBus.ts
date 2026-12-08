import type { OpId } from '../../engine/types';
import type { PanelModuleId } from './panelModules';

export interface InspectorIntent {
  module: PanelModuleId;
  mode: 'focus' | 'panel';
  section?: 'guides';
  aiOp?: OpId;
  expiresAt: number;
}

const INTENT_TTL_MS = 2000;

let pending: InspectorIntent | null = null;
const listeners = new Map<PanelModuleId, Set<(intent: InspectorIntent) => void>>();

/** Unified inspector module focus + sub-target handoff with 2s TTL (no timers). */
export function requestInspectorFocus(
  module: PanelModuleId,
  opts?: { mode?: 'focus' | 'panel'; section?: 'guides'; aiOp?: OpId },
): void {
  const mode = opts?.mode ?? 'focus';
  const intent: InspectorIntent = {
    module,
    mode,
    ...(opts?.section ? { section: opts.section } : {}),
    ...(opts?.aiOp ? { aiOp: opts.aiOp } : {}),
    expiresAt: Date.now() + INTENT_TTL_MS,
  };
  pending = intent;
  const eventName = mode === 'panel' ? 'ogs:designer-panel' : 'ogs:panel-focus-module';
  window.dispatchEvent(new CustomEvent(eventName, { detail: module }));
  const subs = listeners.get(module);
  if (subs && subs.size > 0 && pending === intent) {
    pending = null;
    for (const fn of [...subs]) fn(intent);
  }
}

export function consumeInspectorIntent(module: PanelModuleId): InspectorIntent | null {
  if (!pending) return null;
  if (Date.now() > pending.expiresAt) {
    pending = null;
    return null;
  }
  if (pending.module !== module) return null;
  const intent = pending;
  pending = null;
  return intent;
}

export function subscribeInspectorIntent(
  module: PanelModuleId,
  fn: (intent: InspectorIntent) => void,
): () => void {
  let set = listeners.get(module);
  if (!set) {
    set = new Set();
    listeners.set(module, set);
  }
  set.add(fn);
  return () => {
    set?.delete(fn);
    if (set && set.size === 0) listeners.delete(module);
  };
}

export function clearInspectorIntent(): void {
  pending = null;
}
