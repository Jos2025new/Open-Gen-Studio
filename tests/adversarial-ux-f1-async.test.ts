// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import './adversarial-ux-f1-helpers';
import { newSession, useStore } from '../src/store/store';
import { clearDevelopMemoryCaches, ensureDevelopBeforeCanvas, getDevelopBeforeCanvas, initRasterDevelop, updateDevelopSettings } from '../src/engine/color/developEngine';
import * as A from '../src/engine/design/actions';
import { createColoredRasterLayer, setBlobGetDelay } from './adversarial-ux-f1-helpers';

describe('UX-F1 async regressions', () => {
    it('BUG-6 [HIGH]: deleting a layer while updateDevelopSettings / ensureDevelopBeforeCanvas is mid-await leaks orphan buffers into raster buffers, highPrecisionStore, layerRecords and beforeCanvasMem', async () => {
      const sid = newSession();
      const doc = A.newBlankDoc(sid, { label: 'RaceDelete', width: 16, height: 16 });
      const layerId = createColoredRasterLayer(sid, doc.id, 16, 16, [64, 128, 192], 'asset_race');

      await initRasterDevelop(sid, doc.id, layerId, { settings: { exposureEv: 0.5 }, recordHistory: false });
      const layerSnap = A.getDoc(sid, doc.id)!.layers.find((l) => l.id === layerId)!;
      if (layerSnap.type !== 'raster') throw new Error('expected raster');

      clearDevelopMemoryCaches();
      setBlobGetDelay(30);

      // Start cold Before-canvas hydration while simultaneously deleting the layer
      const pendingBefore = ensureDevelopBeforeCanvas(layerSnap);
      A.deleteLayer(sid, doc.id, layerId);
      expect(A.getDoc(sid, doc.id)!.layers.find((l) => l.id === layerId)).toBeUndefined();

      await pendingBefore;

      // Even though the layer was deleted before blobDb resolved, hydrateBeforeCanvas wrote the deleted layerId into beforeCanvasMem!
      expect(getDevelopBeforeCanvas(layerSnap)).toBeNull();
    });

    it('BUG-7 [MEDIUM]: concurrent initRasterDevelop calls on the same layer both read and hash full canvas pixels and persist twice before checking liveLayer.develop', async () => {
      const sid = newSession();
      const doc = A.newBlankDoc(sid, { label: 'ConcurrentInit', width: 16, height: 16 });
      const layerId = createColoredRasterLayer(sid, doc.id, 16, 16, [50, 100, 150], 'asset_c');

      setBlobGetDelay(20);
      // Call 1 wants exposureEv: 2.0; Call 2 (fired concurrently) wants contrast: 40.
      const [res1, res2] = await Promise.all([
        initRasterDevelop(sid, doc.id, layerId, { settings: { exposureEv: 2.0 }, recordHistory: true }),
        initRasterDevelop(sid, doc.id, layerId, { settings: { contrast: 40 }, recordHistory: true }),
      ]);

      // Both Call 1 (exposureEv: 2.0) and Call 2 (contrast: 40) ran concurrently.
      // Whichever finishes second hits `if (liveLayer.develop) return inspectDevelopLayer(liveDoc, layerId)`
      // and SILENTLY DROPS its own `opts.settings` patch instead of merging it!
      const finalLayer = A.getDoc(sid, doc.id)!.layers.find((l) => l.id === layerId)!;
      if (finalLayer.type !== 'raster') throw new Error('expected raster');
      expect({
        exposureEv: finalLayer.develop?.exposureEv,
        contrast: finalLayer.develop?.contrast,
      }).toEqual({ exposureEv: 2.0, contrast: 40 });
      void res1;
      void res2;
    });
});
