// Startup wiring for Designer and Nodes hooks registered into storeBindings (DIP for src/store/store.ts).
import './flow/locks';
import './flow/history';
import './design/paintMode';
import { historyDepth } from './design/history';
import { objectPicks } from './design/objectSelection';
import { flushRaster, pendingRaster } from './design/raster';
import { useLayerSelection } from './design/selection';
import { storeHooks } from './storeBindings';
import { sanitizePages } from './design/pages';
import { sessionLoadHooks } from '../lib/sessionLoadHooks';
import { toast } from '../store/toasts';

storeHooks.loadRaster = async () => ({ flushRaster });
storeHooks.designerTestInfo = (docId) => ({
  selection: {
    layers: docId ? useLayerSelection.getState().byDoc[docId] ?? [] : [],
    objects: docId ? objectPicks(docId) : [],
  },
  history: docId ? historyDepth(docId) : { undo: 0, redo: 0 },
  raster: pendingRaster(),
});

/*
 * Pages of every loaded document are checked at startup (explicit, like nodecore/migrate in main.tsx). Repairs are
 * never silent: one non-blocking toast after the load names them.
 */
let repairs: Array<{ name: string; pages: number }> = [];
sessionLoadHooks.sanitizeDoc = (doc) => sanitizePages(doc, (pages) => {
  if (!repairs.length) setTimeout(showRepairs, 0);
  repairs.push({ name: typeof doc.name === 'string' ? doc.name : 'Untitled', pages });
});
export function showRepairs(): void {
  const list = repairs;
  repairs = [];
  if (!list.length) return;
  const n = list.reduce((a, r) => a + r.pages, 0), s = n === 1 ? '' : 's';
  toast(list.length === 1 ? `Repaired ${n} page${s} in "${list[0].name}"` : `Repaired ${n} page${s} in ${list.length} documents`, 'info', 6000);
}
