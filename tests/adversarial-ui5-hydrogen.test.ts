import { beforeEach, describe, expect, it } from 'vitest';
import { resetStore } from './library-kits-final-fixtures';
import { createCanvas } from '../src/lib/media';
import {
  addEmptyLayer, ensurePaintLayer, getDoc, mutateDoc, newBlankDoc, resolvePaintTarget, undoDoc,
} from '../src/engine/design/actions';
import { newRasterLayer, newTextLayer, newVectorLayer } from '../src/engine/design/doc';
import { addPageAction, arrangePagesAction, selectPageAction } from '../src/engine/design/pageOps';
import { pagesOf } from '../src/engine/design/pages';
import { ensureBuffers, setBuffer, getBuffer } from '../src/engine/design/raster';
import { DEFAULT_STROKE_STYLE, newStroke } from '../src/engine/design/strokes';
import { historyDepth } from '../src/engine/design/history';
import { builderSet } from '../src/engine/design/shapeBuilderSet';
import { applyTemplateToPage, saveDocAsTemplate } from '../src/engine/libraryTemplate';
import { run } from '../src/engine/commands';
import { DEFAULT_TEXT_STYLE } from '../src/engine/storeBindings';
import { setUi, useStore } from '../src/store/store';
import type { RasterLayer, TextLayer, VectorLayer, VectorShape } from '../src/engine/types';

function makeRect(
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  extra: Partial<VectorShape> = {},
): VectorShape {
  return { id, type: 'rect', x, y, w, h, radius: 0, fill, stroke: null, strokeWidth: 0, ...extra };
}

describe('Hydrogen Adversarial QA — UI5 Engine, Templates, Commands, Paint & ShapeBuilder', () => {
  let sid: string;
  beforeEach(() => {
    sid = resetStore().id;
    setUi({ stageBg: null, text: { ...DEFAULT_TEXT_STYLE }, textColorCustom: false, toasts: [] });
  });

  describe('arrangePages adversarial cases', () => {
    it('moves locked layers, locked clipping groups (mask + clipped shapes), and strokes on locked layers, and restores all in 1 undo step', () => {
      const doc = newBlankDoc(sid, { label: 'P1', width: 400, height: 400 });
      const p2 = addPageAction(sid, doc.id, { x: 420, y: 0, width: 400, height: 400 })!;

      const lockedVec = newVectorLayer('Locked Vector + Clip + Stroke');
      lockedVec.locked = true;
      lockedVec.shapes = [
        makeRect('clip-mask', p2.x + 40, p2.y + 40, 120, 120, '#000000', { isClip: true, locked: true }),
        makeRect('clipped-child', p2.x + 60, p2.y + 60, 140, 140, '#ff3366', { clipBy: 'clip-mask', locked: true }),
      ];
      lockedVec.strokes = [
        newStroke(
          [[p2.x + 50, p2.y + 200, 0.5], [p2.x + 150, p2.y + 250, 0.5]],
          { ...DEFAULT_STROKE_STYLE, color: '#222222', size: 6 },
          false,
        ),
      ];

      const lockedTxt = newTextLayer('Locked Text', 'Hello P2', { x: p2.x + 30, y: p2.y + 300, width: 200 }, {});
      lockedTxt.locked = true;

      const lockedRas = newRasterLayer('Locked Raster', { x: p2.x + 10, y: p2.y + 10, width: 100, height: 100 }, { width: 100, height: 100 });
      lockedRas.locked = true;

      mutateDoc(sid, doc.id, (d) => ({
        ...d,
        layers: [...d.layers, lockedVec, lockedTxt, lockedRas],
        activeLayerId: lockedVec.id,
      }));

      // Column with gap 50 -> P2 moves from (420, 0) to (0, 450): dx = -420, dy = +450
      arrangePagesAction(sid, doc.id, 'column', 50, true);

      const after = getDoc(sid, doc.id)!;
      const afterP2 = pagesOf(after).find((p) => p.id === p2.id)!;
      expect(afterP2).toMatchObject({ x: 0, y: 450 });

      const afterVec = after.layers.find((l) => l.id === lockedVec.id) as VectorLayer;
      expect(afterVec.locked).toBe(true);
      expect(afterVec.shapes[0]).toMatchObject({ id: 'clip-mask', x: 40, y: 490, isClip: true, locked: true });
      expect(afterVec.shapes[1]).toMatchObject({ id: 'clipped-child', x: 60, y: 510, clipBy: 'clip-mask', locked: true });
      expect(afterVec.strokes![0].points[0][0]).toBe(50);
      expect(afterVec.strokes![0].points[0][1]).toBe(650);

      const afterTxt = after.layers.find((l) => l.id === lockedTxt.id) as TextLayer;
      expect(afterTxt).toMatchObject({ x: 30, y: 750, locked: true });

      const afterRas = after.layers.find((l) => l.id === lockedRas.id) as RasterLayer;
      expect(afterRas).toMatchObject({ x: 10, y: 460, locked: true });

      // Single undo restores all locked content & page positions cleanly
      undoDoc(sid, doc.id);
      const undone = getDoc(sid, doc.id)!;
      const undoneP2 = pagesOf(undone).find((p) => p.id === p2.id)!;
      expect(undoneP2).toMatchObject({ x: 420, y: 0 });
      const undoneVec = undone.layers.find((l) => l.id === lockedVec.id) as VectorLayer;
      expect(undoneVec.shapes[0]).toMatchObject({ x: 460, y: 40, locked: true });
      expect(undoneVec.shapes[1]).toMatchObject({ x: 480, y: 60, clipBy: 'clip-mask', locked: true });
      expect(undoneVec.strokes![0].points[0][0]).toBe(470);
      expect(undoneVec.strokes![0].points[0][1]).toBe(200);
      const undoneTxt = undone.layers.find((l) => l.id === lockedTxt.id) as TextLayer;
      expect(undoneTxt).toMatchObject({ x: 450, y: 300, locked: true });
      const undoneRas = undone.layers.find((l) => l.id === lockedRas.id) as RasterLayer;
      expect(undoneRas).toMatchObject({ x: 430, y: 10, locked: true });
    });

    it('clamps negative gap to 0, honors explicit 0 gap, and is a no-op on a single-page doc', () => {
      const single = newBlankDoc(sid, { label: 'Solo', width: 300, height: 300 });
      const depthBefore = historyDepth(single.id);
      arrangePagesAction(sid, single.id, 'row', 24, true);
      expect(historyDepth(single.id)).toStrictEqual(depthBefore);
      expect(pagesOf(getDoc(sid, single.id)!)[0]).toMatchObject({ x: 0, y: 0 });

      const multi = newBlankDoc(sid, { label: 'Multi', width: 200, height: 100 });
      addPageAction(sid, multi.id, { x: 500, y: 50, width: 200, height: 100 });

      arrangePagesAction(sid, multi.id, 'row', -40, true);
      const negPages = pagesOf(getDoc(sid, multi.id)!);
      expect(negPages[0]).toMatchObject({ x: 0, y: 0 });
      expect(negPages[1]).toMatchObject({ x: 200, y: 0 });

      arrangePagesAction(sid, multi.id, 'column', 0, true);
      const zeroPages = pagesOf(getDoc(sid, multi.id)!);
      expect(zeroPages[0]).toMatchObject({ x: 0, y: 0 });
      expect(zeroPages[1]).toMatchObject({ x: 0, y: 100 });
    });
  });

  describe('applyTemplateToPage adversarial cases', () => {
    it('2-page template applied to Page 1 when Page 2 has content keeps Page 2 intact and 1-step undo reverts both replacement and extra page', async () => {
      const tplDoc = newBlankDoc(sid, { label: 'TwoPageTpl', width: 350, height: 350 });
      const tplP2 = addPageAction(sid, tplDoc.id, { x: 370, y: 0, width: 350, height: 350 })!;
      const tplVec = newVectorLayer('Tpl Shapes');
      tplVec.shapes = [
        makeRect('tp1', 20, 20, 80, 80, '#00aa88'),
        makeRect('tp2', tplP2.x + 20, tplP2.y + 20, 80, 80, '#8800aa'),
      ];
      mutateDoc(sid, tplDoc.id, (d) => ({ ...d, layers: [tplVec], activeLayerId: tplVec.id }));
      const saved = await saveDocAsTemplate(sid, tplDoc.id, '2P Template');

      const target = newBlankDoc(sid, { label: 'Target', width: 400, height: 400 });
      const p1 = pagesOf(target)[0];
      const p2 = addPageAction(sid, target.id, { x: 420, y: 0, width: 400, height: 400 })!;
      const existing = newVectorLayer('Existing');
      existing.shapes = [
        makeRect('ex-p1', 15, 15, 90, 90, '#111111'),
        makeRect('ex-p2', p2.x + 15, p2.y + 15, 90, 90, '#ff9900'),
      ];
      mutateDoc(sid, target.id, (d) => ({ ...d, layers: [existing], activeLayerId: existing.id }));

      await applyTemplateToPage(sid, target.id, p1.id, saved.id);

      const after = getDoc(sid, target.id)!;
      const pages = pagesOf(after);
      expect(pages).toHaveLength(3);
      // Extra page (pages[2]) must not overlap Page 2
      expect(pages[2].x).toBeGreaterThanOrEqual(pages[1].x + pages[1].width);

      const shapes = after.layers.flatMap((l) => (l.type === 'vector' ? l.shapes : []));
      expect(shapes.some((s) => s.fill === '#111111')).toBe(false); // Page 1 replaced
      expect(shapes.some((s) => s.fill === '#ff9900')).toBe(true);  // Page 2 intact
      expect(shapes.some((s) => s.fill === '#00aa88')).toBe(true);  // Template P1 placed
      expect(shapes.some((s) => s.fill === '#8800aa')).toBe(true);  // Template P2 placed on Page 3

      // 1-step Undo removes BOTH Page 1 replacement AND Page 3 cleanly
      undoDoc(sid, target.id);
      const undone = getDoc(sid, target.id)!;
      expect(pagesOf(undone)).toHaveLength(2);
      const undoneShapes = undone.layers.flatMap((l) => (l.type === 'vector' ? l.shapes : []));
      expect(undoneShapes.some((s) => s.fill === '#111111')).toBe(true);
      expect(undoneShapes.some((s) => s.fill === '#ff9900')).toBe(true);
      expect(undoneShapes.some((s) => s.fill === '#00aa88' || s.fill === '#8800aa')).toBe(false);
    });

    it('template applied to a page with a clipping mask and locked layer removes them cleanly without leaving stale clipBy refs', async () => {
      const tplDoc = newBlankDoc(sid, { label: 'SimpleTpl', width: 400, height: 400 });
      const tplVec = newVectorLayer('Fresh');
      tplVec.shapes = [makeRect('fresh-1', 10, 10, 50, 50, '#2244cc')];
      mutateDoc(sid, tplDoc.id, (d) => ({ ...d, layers: [tplVec], activeLayerId: tplVec.id }));
      const saved = await saveDocAsTemplate(sid, tplDoc.id, 'Fresh Tpl');

      const target = newBlankDoc(sid, { label: 'ClippedTarget', width: 400, height: 400 });
      const p1 = pagesOf(target)[0];
      const p2 = addPageAction(sid, target.id, { x: 420, y: 0, width: 400, height: 400 })!;

      const lockedClip = newVectorLayer('Locked Clips');
      lockedClip.locked = true;
      lockedClip.shapes = [
        makeRect('m1', 20, 20, 100, 100, '#000', { isClip: true, locked: true }),
        makeRect('c1', 30, 30, 80, 80, '#f00', { clipBy: 'm1', locked: true }),
        makeRect('p2-keep', p2.x + 20, p2.y + 20, 60, 60, '#0f0'),
      ];
      mutateDoc(sid, target.id, (d) => ({ ...d, layers: [lockedClip], activeLayerId: lockedClip.id }));

      await applyTemplateToPage(sid, target.id, p1.id, saved.id);

      const after = getDoc(sid, target.id)!;
      const allShapes = after.layers.flatMap((l) => (l.type === 'vector' ? l.shapes : []));
      // Clipping group on Page 1 removed completely; no stale clipBy refs anywhere
      expect(allShapes.some((s) => s.id === 'm1' || s.id === 'c1')).toBe(false);
      const validIds = new Set(allShapes.map((s) => s.id));
      for (const s of allShapes) {
        if (s.clipBy) expect(validIds.has(s.clipBy)).toBe(true);
      }
      // Page 2 shape still intact
      expect(allShapes.some((s) => s.id === 'p2-keep')).toBe(true);
    });

    it('multi-page template with raster and text layers places each on its respective page with fresh pixel buffers', async () => {
      const tplDoc = newBlankDoc(sid, { label: 'MixedTpl', width: 300, height: 300 });
      const tplP2 = addPageAction(sid, tplDoc.id, { x: 320, y: 0, width: 300, height: 300 })!;

      const r1 = newRasterLayer('Raster P1', { x: 0, y: 0, width: 300, height: 300 }, { width: 300, height: 300 });
      setBuffer(r1.id, createCanvas(300, 300));
      const t2 = newTextLayer('Text P2', 'Page Two Headline', { x: tplP2.x + 20, y: tplP2.y + 30, width: 200 }, {});
      const r2 = newRasterLayer('Raster P2', { x: tplP2.x, y: tplP2.y, width: 300, height: 300 }, { width: 300, height: 300 });
      setBuffer(r2.id, createCanvas(300, 300));

      mutateDoc(sid, tplDoc.id, (d) => ({ ...d, layers: [r1, r2, t2], activeLayerId: t2.id }));
      const saved = await saveDocAsTemplate(sid, tplDoc.id, 'Mixed Multi-Page');

      const target = newBlankDoc(sid, { label: 'Dest', width: 500, height: 500 });
      const destP1 = pagesOf(target)[0];
      await applyTemplateToPage(sid, target.id, destP1.id, saved.id);

      const after = getDoc(sid, target.id)!;
      const pages = pagesOf(after);
      expect(pages).toHaveLength(2);
      const rasters = after.layers.filter((l): l is RasterLayer => l.type === 'raster');
      const texts = after.layers.filter((l): l is TextLayer => l.type === 'text');
      expect(rasters).toHaveLength(2);
      expect(texts).toHaveLength(1);
      // Fresh IDs (not reusing template layer IDs) and pixel buffers are stored and loadable
      await ensureBuffers(rasters);
      for (const r of rasters) {
        expect(r.id).not.toBe(r1.id);
        expect(r.id).not.toBe(r2.id);
        expect(getBuffer(r.id)).toBeDefined();
      }
      // Text landed on the newly created Page 2
      expect(texts[0].x).toBe(pages[1].x + 20);
      expect(texts[0].y).toBe(pages[1].y + 30);
    });

    it('honors replace: false and addExtraPages: false options', async () => {
      const tplDoc = newBlankDoc(sid, { label: 'OptTpl', width: 300, height: 300 });
      const tplP2 = addPageAction(sid, tplDoc.id, { x: 320, y: 0, width: 300, height: 300 })!;
      const tplVec = newVectorLayer('Tpl');
      tplVec.shapes = [
        makeRect('tp1', 10, 10, 40, 40, '#00cc44'),
        makeRect('tp2', tplP2.x + 10, tplP2.y + 10, 40, 40, '#cc0044'),
      ];
      mutateDoc(sid, tplDoc.id, (d) => ({ ...d, layers: [tplVec], activeLayerId: tplVec.id }));
      const saved = await saveDocAsTemplate(sid, tplDoc.id, 'Opt Tpl');

      const target = newBlankDoc(sid, { label: 'OptTarget', width: 300, height: 300 });
      const ex = newVectorLayer('Existing');
      ex.shapes = [makeRect('keep-me', 100, 100, 50, 50, '#222222')];
      mutateDoc(sid, target.id, (d) => ({ ...d, layers: [ex], activeLayerId: ex.id }));

      await applyTemplateToPage(sid, target.id, pagesOf(target)[0].id, saved.id, { replace: false, addExtraPages: false });

      const after = getDoc(sid, target.id)!;
      expect(pagesOf(after)).toHaveLength(1); // addExtraPages: false
      const shapes = after.layers.flatMap((l) => (l.type === 'vector' ? l.shapes : []));
      expect(shapes.some((s) => s.fill === '#222222')).toBe(true);  // replace: false kept existing
      expect(shapes.some((s) => s.fill === '#00cc44')).toBe(true);  // Page 1 template added
      expect(shapes.some((s) => s.fill === '#cc0044')).toBe(false); // Page 2 template NOT added
    });
  });

  describe('designer.workspace.set_background command validation', () => {
    it('accepts valid #RGB, #RRGGBB, uppercase, whitespace-padded hex, and null; rejects invalid colors', async () => {
      const doc = newBlankDoc(sid, { label: 'BgDoc', width: 400, height: 400 });
      const on = { session: sid, doc: doc.id };

      for (const [input, expected] of [
        ['#abc', '#abc'],
        ['#1a2b3c', '#1a2b3c'],
        ['#ABCDEF', '#ABCDEF'],
        ['  #1a2b3c  ', '#1a2b3c'],
        [null, null],
      ] as const) {
        const res = await run({ cmd: 'designer.workspace.set_background', args: { color: input }, on }, { caller: 'agent' });
        expect(res.ok, `expected "${String(input)}" to succeed`).toBe(true);
        expect(useStore.getState().ui.stageBg ?? null).toBe(expected);
      }

      // Set a known valid value before testing invalid rejections
      await run({ cmd: 'designer.workspace.set_background', args: { color: '#223344' }, on }, { caller: 'agent' });
      for (const bad of ['red', '#12345', 'rgb(0,0,0)', 'javascript:alert(1)', '']) {
        const res = await run({ cmd: 'designer.workspace.set_background', args: { color: bad }, on }, { caller: 'agent' });
        expect(res.ok, `expected "${bad}" to be rejected`).toBe(false);
        expect(useStore.getState().ui.stageBg).toBe('#223344');
      }
    });
  });

  describe('resolvePaintTarget + brush + eraser across pages', () => {
    it('eraser on Page 2 returns null when Page 2 only has a LOCKED or HIDDEN raster layer (never erases Page 1)', () => {
      const doc = newBlankDoc(sid, { label: 'ErasePages', width: 400, height: 400 });
      const p2 = addPageAction(sid, doc.id, { x: 440, y: 0, width: 400, height: 400 })!;

      const r1 = newRasterLayer('P1 Paint', { x: 0, y: 0, width: 400, height: 400 }, { width: 400, height: 400 });
      const r2Locked = newRasterLayer('P2 Locked', { x: p2.x, y: p2.y, width: 400, height: 400 }, { width: 400, height: 400 });
      r2Locked.locked = true;
      const r2Hidden = newRasterLayer('P2 Hidden', { x: p2.x, y: p2.y, width: 400, height: 400 }, { width: 400, height: 400 });
      r2Hidden.visible = false;

      mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [r1, r2Locked, r2Hidden], activeLayerId: r1.id }));
      const cur = getDoc(sid, doc.id)!;

      expect(resolvePaintTarget(cur, true, { x: p2.x + 100, y: 100 })).toBeNull();
      // Page 1 still resolves r1
      expect(resolvePaintTarget(cur, true, { x: 100, y: 100 })?.id).toBe(r1.id);
    });

    it('eraser on Page 2 skips top hidden/locked raster layer and picks bottom visible/unlocked one', () => {
      const doc = newBlankDoc(sid, { label: 'StackedP2', width: 400, height: 400 });
      const p2 = addPageAction(sid, doc.id, { x: 440, y: 0, width: 400, height: 400 })!;

      const r1 = newRasterLayer('P1 Paint', { x: 0, y: 0, width: 400, height: 400 }, { width: 400, height: 400 });
      const r2Bottom = newRasterLayer('P2 Bottom', { x: p2.x, y: p2.y, width: 400, height: 400 }, { width: 400, height: 400 });
      const r2TopHidden = newRasterLayer('P2 Top Hidden', { x: p2.x, y: p2.y, width: 400, height: 400 }, { width: 400, height: 400 });
      r2TopHidden.visible = false;
      const r2TopLocked = newRasterLayer('P2 Top Locked', { x: p2.x, y: p2.y, width: 400, height: 400 }, { width: 400, height: 400 });
      r2TopLocked.locked = true;

      mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [r1, r2Bottom, r2TopHidden, r2TopLocked], activeLayerId: r1.id }));
      const cur = getDoc(sid, doc.id)!;

      expect(resolvePaintTarget(cur, true, { x: p2.x + 120, y: 120 })?.id).toBe(r2Bottom.id);
    });

    it('brush on Page 2 with protected image never paints on it; creates new paint layer or picks non-protected paint layer', () => {
      const doc = newBlankDoc(sid, { label: 'BrushProtected', width: 400, height: 400 });
      const p2 = addPageAction(sid, doc.id, { x: 440, y: 0, width: 400, height: 400 })!;

      const p2Img = newRasterLayer('P2 Photo', { x: p2.x, y: p2.y, width: 400, height: 400 }, { width: 400, height: 400 }, 'asset-photo-1');
      mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [p2Img], activeLayerId: p2Img.id }));

      // resolvePaintTarget must refuse protected image
      expect(resolvePaintTarget(getDoc(sid, doc.id)!, false, { x: p2.x + 80, y: 80 })).toBeNull();

      // ensurePaintLayer creates a new non-protected Paint layer covering Page 2
      const created = ensurePaintLayer(sid, doc.id, { x: p2.x + 80, y: 80 });
      expect(created).not.toBeNull();
      expect(created!.id).not.toBe(p2Img.id);
      expect(created!.sourceAssetId).toBeUndefined();
      expect(created!.x).toBe(p2.x);
      expect(created!.y).toBe(p2.y);

      // Next brush stroke on Page 2 picks the existing non-protected Paint layer (even if p2Img is re-selected)
      mutateDoc(sid, doc.id, (d) => ({ ...d, activeLayerId: p2Img.id }), { record: false });
      expect(resolvePaintTarget(getDoc(sid, doc.id)!, false, { x: p2.x + 90, y: 90 })?.id).toBe(created!.id);
    });

    it('BUG: eraser must NOT target a protected image layer (sourceAssetId without allowPaint) on Page 1 or Page 2', () => {
      const doc = newBlankDoc(sid, { label: 'EraseProtected', width: 400, height: 400 });
      const p2 = addPageAction(sid, doc.id, { x: 440, y: 0, width: 400, height: 400 })!;

      const p1Paint = newRasterLayer('P1 Paint', { x: 0, y: 0, width: 400, height: 400 }, { width: 400, height: 400 });
      const p2Protected = newRasterLayer('P2 Photo', { x: p2.x, y: p2.y, width: 400, height: 400 }, { width: 400, height: 400 }, 'asset-photo-2');
      mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [p1Paint, p2Protected], activeLayerId: p1Paint.id }));

      // Eraser on Page 2 must NOT target p2Protected (rules.ts:66 protects images unless allowPaint is enabled)
      expect(resolvePaintTarget(getDoc(sid, doc.id)!, true, { x: p2.x + 100, y: 100 })).toBeNull();

      // Even if p2Protected is the active layer, eraser must NOT target it
      mutateDoc(sid, doc.id, (d) => ({ ...d, activeLayerId: p2Protected.id }), { record: false });
      expect(resolvePaintTarget(getDoc(sid, doc.id)!, true, { x: p2.x + 100, y: 100 })).toBeNull();
    });
  });

  describe('addEmptyLayer(text) custom text color consistency', () => {
    it('BUG: addEmptyLayer(text) must preserve explicit custom white color on a white page when textColorCustom is true', () => {
      const doc = newBlankDoc(sid, { label: 'WhiteDoc', width: 600, height: 600, background: '#ffffff' });
      setUi({ text: { ...DEFAULT_TEXT_STYLE, color: '#ffffff' }, textColorCustom: true });

      const id = addEmptyLayer(sid, doc.id, 'text');
      const layer = getDoc(sid, doc.id)!.layers.find((l): l is TextLayer => l.id === id);
      expect(layer?.color).toBe('#ffffff');
    });
  });

  describe('ShapeBuilder / builderSet adversarial cases', () => {
    it('does not pull shapes from another page when active page has only 1 shape, leaves clipping masks out, and honors explicit cross-layer picks', () => {
      const doc = newBlankDoc(sid, { label: 'SBDoc', width: 400, height: 400 });
      const p2 = addPageAction(sid, doc.id, { x: 440, y: 0, width: 400, height: 400 })!;
      selectPageAction(sid, doc.id, pagesOf(doc)[0].id);

      const l1 = newVectorLayer('Layer A');
      l1.shapes = [
        makeRect('p1-normal', 20, 20, 100, 100, '#ff0000'),
        makeRect('p1-mask', 40, 40, 100, 100, '#000000', { isClip: true }),
      ];

      const l2 = newVectorLayer('Layer B');
      l2.shapes = [
        makeRect('p2-s1', p2.x + 10, 10, 80, 80, '#00ff00'),
        makeRect('p2-s2', p2.x + 30, 30, 80, 80, '#0000ff'),
        makeRect('p2-s3', p2.x + 50, 50, 80, 80, '#ffff00'),
        makeRect('p2-s4', p2.x + 70, 70, 80, 80, '#00ffff'),
        makeRect('p2-s5', p2.x + 90, 90, 80, 80, '#ff00ff'),
      ];

      mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [l1, l2], activeLayerId: l1.id }));
      const cur = getDoc(sid, doc.id)!;

      // Active page (Page 1) has 1 normal shape + 1 clipping mask -> mask left out, NEVER pulls Page 2's 5 shapes
      const set = builderSet(cur, [], true);
      expect(set).not.toBeNull();
      expect(set!.ids).toEqual(['p1-normal']);

      // Explicit picks across layers still work (and still exclude clipping masks)
      const explicit = builderSet(cur, [
        { layerId: l1.id, ids: ['p1-normal', 'p1-mask'] },
        { layerId: l2.id, ids: ['p2-s1', 'p2-s2'] },
      ], true);
      expect(explicit).not.toBeNull();
      expect(explicit!.ids).toEqual(['p1-normal', 'p2-s1', 'p2-s2']);
      expect(explicit!.owner.get('p1-normal')).toBe(l1.id);
      expect(explicit!.owner.get('p2-s1')).toBe(l2.id);
    });
  });
});
