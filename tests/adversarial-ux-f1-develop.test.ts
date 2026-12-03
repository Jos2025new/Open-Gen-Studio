// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import './adversarial-ux-f1-helpers';
import { newSession, useStore } from '../src/store/store';
import { autoDevelopLayer, clearDevelopMemoryCaches, getDevelopLayerRecord, initRasterDevelop, restoreDevelopLayer, syncDevelopPreview, updateDevelopSettings } from '../src/engine/color/developEngine';
import { getHighPrecisionBuffer } from '../src/engine/color/highPrecisionStore';
import { composePrecisionDocument } from '../src/engine/design/precisionComposition';
import * as A from '../src/engine/design/actions';
import { cropCanvas } from '../src/engine/design/canvasSize';
import { historyDepth } from '../src/engine/design/history';
import { run } from '../src/engine/commands';
import { createColoredRasterLayer } from './adversarial-ux-f1-helpers';

describe('UX-F1 develop regressions', () => {
    it('BUG-1 [CRITICAL]: cropCanvas on a developed paint/raster layer (!sourceAssetId) mutates pxWidth/pxHeight via rebasePaintLayer, causing restoreDevelopLayer and cold export to crash permanently ("Develop source dimensions do not match the layer")', async () => {
      const sid = newSession();
      const doc = A.newBlankDoc(sid, { label: 'CropCrash', width: 100, height: 100 });
      // Layer without sourceAssetId (e.g. rasterized layer, empty layer painted on, or RAW/Develop layer)
      const layerId = createColoredRasterLayer(sid, doc.id, 100, 100, [120, 90, 60]);

      await initRasterDevelop(sid, doc.id, layerId, { settings: { exposureEv: 1.0 }, recordHistory: true });

      // Crop page to 50x50 at (10, 10) -> layer moves to (-10, -10) with width=100, height=100 on a 50x50 page,
      // OR crop to a box where layer is offset, triggering rebasePaintLayer!
      // Wait: if we crop (0, 0, 50, 50), layer is at (0,0,100,100) while page is (50,50).
      // Let's check rebasePaintPixels condition:
      // layer.x <= 0 (0<=0) && layer.x + layer.width >= page.width (100 >= 50) -> returns null!
      // Now what if layer was smaller or shifted so layer.x > 0 (e.g. moved to x=20, or crop expands/shifts)?
      A.patchLayer(sid, doc.id, layerId, { x: 20, y: 20, width: 60, height: 60 }, { record: true });
      // Wait: pxWidth is still 100, layer.width is 60 -> layer.width !== buf.width -> rebasePaintPixels triggers!
      const cropErr = cropCanvas(sid, doc.id, { x: 0, y: 0, width: 80, height: 80 });
      expect(cropErr).toBeNull();

      const afterCropLayer = A.getDoc(sid, doc.id)!.layers.find((l) => l.id === layerId)!;
      expect(afterCropLayer.type).toBe('raster');
      if (afterCropLayer.type !== 'raster') throw new Error('unreachable');

      // Layer still claims `develop` is active, yet rebasePaintPixels mutated pxWidth/pxHeight from 100x100 to 80x80!
      expect(afterCropLayer.develop).toBeDefined();

      // Simulate cold reload or export restorer -> restoreDevelopLayer explodes!
      clearDevelopMemoryCaches();
      await expect(restoreDevelopLayer(afterCropLayer)).resolves.toBeUndefined();
    });

    it('BUG-2 [CRITICAL]: highPrecisionBuffer in developEngine stores UNPREMULTIPLIED RGBA into TiledBuffer while composePrecisionDocument divides RGB by alpha assuming PREMULTIPLIED, blowing out semi-transparent pixels > 1.0', async () => {
      const sid = newSession();
      const doc = A.newBlankDoc(sid, { label: 'AlphaBug', width: 4, height: 4 });
      const layerId = A.addEmptyLayer(sid, doc.id, 'raster')!;

      // Create semi-transparent pixel: R=0.4, G=0.4, B=0.4, Alpha=0.1 (straight / unpremultiplied)
      const straightRgba = new Float32Array(4 * 4 * 4);
      for (let i = 0; i < straightRgba.length; i += 4) {
        straightRgba[i] = 0.4;
        straightRgba[i + 1] = 0.4;
        straightRgba[i + 2] = 0.4;
        straightRgba[i + 3] = 0.1;
      }

      await initRasterDevelop(sid, doc.id, layerId, {
        overrideRgba: straightRgba,
        settings: { exposureEv: 0, contrast: 0 },
        recordHistory: false,
      });

      const hp = getHighPrecisionBuffer(layerId)!;
      expect(hp).toBeDefined();
      const [storedR, , , storedA] = hp.getPixel(0, 0);

      // Now run precision composition (used in 16/32-bit mode and EXR/PNG16 export)
      const composed = await composePrecisionDocument(A.getDoc(sid, doc.id)!);
      // With straight R≈0.4 and A≈0.1 over transparent background:
      // Expected straight output R ≈ 0.4, A ≈ 0.1.
      // Because updatePreviewAndHighPrecision stored straight R=0.4 instead of premultiplied R*A=0.04,
      // composePrecisionDocument divides R by A: 0.4 / 0.1 = 4.0 (10x blowout!).
      expect(storedA).toBeCloseTo(0.1, 1);
      expect(composed.rgba[0]).toBeLessThanOrEqual(0.5);
      expect(storedR).toBeCloseTo(composed.rgba[0] * storedA, 2);
    });

    it('BUG-3 [HIGH]: headless / inspector-collapsed Undo & Redo leaves layerRecords and highPrecisionStore stale because syncDevelopPreview is ONLY wired inside DevelopPanel React useEffect', async () => {
      const sid = newSession();
      const doc = A.newBlankDoc(sid, { label: 'HeadlessUndo', width: 8, height: 8 });
      const layerId = createColoredRasterLayer(sid, doc.id, 8, 8, [100, 100, 100], 'asset_img');

      await initRasterDevelop(sid, doc.id, layerId, { settings: { exposureEv: 0 }, recordHistory: true });
      await updateDevelopSettings(sid, doc.id, layerId, { exposureEv: 2.5 }, { recordHistory: true });

      expect(getDevelopLayerRecord(layerId)?.settings.exposureEv).toBe(2.5);
      const brightHp = getHighPrecisionBuffer(layerId)!.getPixel(0, 0)[0];

      // Perform Undo via action / keyboard / ThumbQuickRail while DevelopPanel is NOT mounted (e.g. Photo Simple mode / Mobile closed sheet / Design persona)
      A.undoDoc(sid, doc.id);

      const undoneLayer = A.getDoc(sid, doc.id)!.layers.find((l) => l.id === layerId)!;
      if (undoneLayer.type !== 'raster') throw new Error('expected raster');
      expect(undoneLayer.develop?.exposureEv).toBe(0);

      // Engine sidecar record & highPrecisionStore MUST match the undone document state without needing a React panel mounted!
      expect(getDevelopLayerRecord(layerId)?.settings.exposureEv).toBe(0);
      expect(getHighPrecisionBuffer(layerId)!.getPixel(0, 0)[0]).toBeLessThan(brightHp * 0.5);
    });

    it('BUG-4 [HIGH]: autoDevelopLayer leaves a phantom Undo snapshot in history if initRasterDevelop or loadDecodedRawSource throws (e.g. unloaded raster buffer)', async () => {
      const sid = newSession();
      const doc = A.newBlankDoc(sid, { label: 'PhantomUndo', width: 16, height: 16 });
      // Add a raster layer via setDoc without loading its pixel buffer in memory
      const layerId = A.addEmptyLayer(sid, doc.id, 'raster')!;
      // Simulate buffer evicted / not loaded yet
      const depthBefore = historyDepth(doc.id).undo;

      // Corrupt/missing buffer: pass an unloaded raster layer by deleting buffer via replace or testing a fresh layer ID
      const unloadedLayerId = 'ly_unloaded_ghost';
      useStore.setState((st) => {
        const s = st.sessions[sid];
        return {
          sessions: {
            ...st.sessions,
            [sid]: {
              ...s,
              docs: s.docs.map((d) =>
                d.id === doc.id
                  ? {
                      ...d,
                      layers: [
                        ...d.layers,
                        {
                          id: unloadedLayerId,
                          type: 'raster',
                          name: 'Unloaded',
                          visible: true,
                          locked: false,
                          opacity: 1,
                          blend: 'normal',
                          x: 0,
                          y: 0,
                          width: 16,
                          height: 16,
                          pxWidth: 16,
                          pxHeight: 16,
                          rev: 0,
                        },
                      ],
                    }
                  : d,
              ),
            },
          },
        };
      });

      const undoBeforeAuto = historyDepth(doc.id).undo;
      await expect(autoDevelopLayer(sid, doc.id, unloadedLayerId)).rejects.toThrow(/not loaded/);

      // Because record(doc) ran BEFORE initRasterDevelop without try/catch unrecord(doc), undo history grew on a failed no-op!
      expect(historyDepth(doc.id).undo).toBe(undoBeforeAuto);
      void layerId;
      void depthBefore;
    });

    it('BUG-5 [HIGH]: designer.develop.set ADR 0030 command never records an Undo snapshot (recordHistory omitted -> undefined), breaking designer.doc.undo!', async () => {
      const sid = newSession();
      const doc = A.newBlankDoc(sid, { label: 'CmdUndo', width: 16, height: 16 });
      const layerId = createColoredRasterLayer(sid, doc.id, 16, 16, [80, 80, 80], 'asset_1');

      const r1 = await run(
        { cmd: 'designer.develop.enable', args: { layer: layerId }, on: { session: sid, doc: doc.id } },
        { caller: 'agent' },
      );
      expect(r1.ok).toBe(true);

      const undoAfterEnable = historyDepth(doc.id).undo;

      const r2 = await run(
        { cmd: 'designer.develop.set', args: { layer: layerId, exposure_ev: 3.0 }, on: { session: sid, doc: doc.id } },
        { caller: 'agent' },
      );
      expect(r2.ok).toBe(true);

      const afterSet = A.getDoc(sid, doc.id)!.layers.find((l) => l.id === layerId)!;
      if (afterSet.type !== 'raster') throw new Error('expected raster');
      expect(afterSet.develop?.exposureEv).toBe(3.0);

      // `designer.develop.set` is a write docCommand (` reversible in a single Undo step ` contract in ADR 0030),
      // YET develop.commands.ts:114 calls updateDevelopSettings WITHOUT `{ recordHistory: true }`!
      expect(historyDepth(doc.id).undo).toBe(undoAfterEnable + 1);

      A.undoDoc(sid, doc.id);
      const afterUndo = A.getDoc(sid, doc.id)!.layers.find((l) => l.id === layerId)!;
      if (afterUndo.type !== 'raster') throw new Error('expected raster');
      // Instead of undoing exposure_ev 3.0 -> 0, if undo wasn't recorded it either does nothing or undoes `enable` completely!
      expect(afterUndo.develop).toBeDefined();
      expect(afterUndo.develop?.exposureEv).toBe(0);
    });
});
