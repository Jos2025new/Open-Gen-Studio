import type { DesignDoc, Graph } from '../engine/types';

/** Startup wiring for graph hydration. Standalone store consumers can load without registering descriptors. */
export const sessionLoadHooks = {
  migrateGraph: (graph: Graph): Graph => graph,
  /** A loaded document made safe (pages.ts registers sanitizePages); identity until the designer engine loads. */
  sanitizeDoc: (doc: DesignDoc): DesignDoc => doc,
};
