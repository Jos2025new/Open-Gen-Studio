import { beforeEach, describe, expect, it } from 'vitest';
import { resetStore } from './library-kits-final-fixtures';
import { getDoc, mutateDoc, newBlankDoc, undoDoc } from '../src/engine/design/actions';
import { newVectorLayer } from '../src/engine/design/doc';
import { addPageAction, arrangePagesAction, movePageAction } from '../src/engine/design/pageOps';
import { pagesOf } from '../src/engine/design/pages';
import { applyTemplateToPage, saveDocAsTemplate } from '../src/engine/libraryTemplate';
import type { VectorLayer, VectorShape } from '../src/engine/types';

function makeRect(id: string, x: number, y: number, w: number, h: number, fill: string, locked = false): VectorShape {
  return { id, type: 'rect', x, y, w, h, radius: 0, fill, stroke: null, strokeWidth: 0, ...(locked ? { locked: true } : {}) };
}

describe('UI5 Block 1 — Engine data safety (arrange locked + template replace/multipage)', () => {
  let sid: string;
  beforeEach(() => { sid = resetStore().id; });

  it('arrangePagesAction moves locked layers and locked shapes with their owner page', () => {
    const doc = newBlankDoc(sid, { label: 'P1', width: 400, height: 400 });
    const p2 = addPageAction(sid, doc.id, { x: 420, y: 0, width: 400, height: 400 })!;

    const v1 = newVectorLayer('Unlocked layer');
    v1.shapes = [makeRect('sh-locked', p2.x + 50, p2.y + 60, 100, 80, '#22aa66', true)];

    const v2 = newVectorLayer('Locked layer');
    v2.locked = true;
    v2.shapes = [makeRect('sh-on-locked-layer', p2.x + 180, p2.y + 120, 80, 60, '#cc4422', false)];

    mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [...d.layers, v1, v2], activeLayerId: v2.id }));

    // Arrange into a vertical column: Page 2 moves from (420, 0) to (0, 400 + 64 = 464).
    arrangePagesAction(sid, doc.id, 'column', 64, true);

    const after = getDoc(sid, doc.id)!;
    const afterP2 = pagesOf(after).find((p) => p.id === p2.id)!;
    expect(afterP2.x).toBe(0);
    expect(afterP2.y).toBe(464);

    const afterV1 = after.layers.find((l) => l.id === v1.id) as VectorLayer;
    const afterV2 = after.layers.find((l) => l.id === v2.id) as VectorLayer;

    // Locked shape must move with Page 2: x = 0 + 50 = 50, y = 464 + 60 = 524
    expect(afterV1.shapes[0].x).toBe(50);
    expect(afterV1.shapes[0].y).toBe(524);
    expect(afterV1.shapes[0].locked).toBe(true);

    // Locked layer's shape must ALSO move with Page 2: x = 0 + 180 = 180, y = 464 + 120 = 584
    expect(afterV2.shapes[0].x).toBe(180);
    expect(afterV2.shapes[0].y).toBe(584);
    expect(afterV2.locked).toBe(true);
  });

  it('applyTemplateToPage replaces existing content (applying twice does not duplicate) and undoes in 1 step', async () => {
    const tplDoc = newBlankDoc(sid, { label: 'Tpl', width: 500, height: 500 });
    const tplLayer = newVectorLayer('Tpl shapes');
    tplLayer.shapes = [makeRect('tpl-r1', 40, 40, 120, 90, '#3366ff')];
    mutateDoc(sid, tplDoc.id, (d) => ({ ...d, layers: [tplLayer], activeLayerId: tplLayer.id }));
    const saved = await saveDocAsTemplate(sid, tplDoc.id, 'Card Template');

    // Target doc with 2 pages; put content on Page 1 and Page 2.
    const doc = newBlankDoc(sid, { label: 'Target', width: 600, height: 600 });
    const p1 = pagesOf(doc)[0];
    const p2 = addPageAction(sid, doc.id, { x: 640, y: 0, width: 600, height: 600 })!;
    const ex = newVectorLayer('Existing');
    ex.shapes = [
      makeRect('p1-r', 20, 20, 80, 80, '#111111'),
      makeRect('p2-r', p2.x + 20, p2.y + 20, 80, 80, '#ff0000'),
    ];
    mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [ex], activeLayerId: ex.id }));

    // Apply template to Page 2 TWICE.
    await applyTemplateToPage(sid, doc.id, p2.id, saved.id);
    await applyTemplateToPage(sid, doc.id, p2.id, saved.id);

    const after = getDoc(sid, doc.id)!;
    const allShapes = after.layers.flatMap((l) => (l.type === 'vector' ? l.shapes : []));
    const onP1 = allShapes.filter((sh) => sh.x < 600);
    const onP2 = allShapes.filter((sh) => sh.x >= 600);
    expect(onP1).toHaveLength(1);
    expect(onP1[0].fill).toBe('#111111');
    expect(onP2).toHaveLength(1);
    expect(onP2[0].fill).toBe('#3366ff');

    // Undo twice restores the red original on Page 2.
    undoDoc(sid, doc.id);
    undoDoc(sid, doc.id);
    const undone = getDoc(sid, doc.id)!;
    const undoneShapes = undone.layers.flatMap((l) => (l.type === 'vector' ? l.shapes : []));
    expect(undoneShapes.some((sh) => sh.fill === '#ff0000')).toBe(true);
    expect(undoneShapes.some((sh) => sh.fill === '#3366ff')).toBe(false);
    expect(pagesOf(undone).find((p) => p.id === p1.id)).toBeDefined();
  });

  it('applyTemplateToPage with a 2-page template adds extra page without overlapping neighbor pages', async () => {
    const tplDoc = newBlankDoc(sid, { label: 'TwoPageTpl', width: 400, height: 400 });
    const tplP2 = addPageAction(sid, tplDoc.id, { x: 420, y: 0, width: 400, height: 400 })!;
    const tplLayer = newVectorLayer('Tpl layers');
    tplLayer.shapes = [
      makeRect('t-p1', 30, 30, 100, 100, '#00aa88'),
      makeRect('t-p2', tplP2.x + 30, tplP2.y + 30, 100, 100, '#aa0088'),
    ];
    mutateDoc(sid, tplDoc.id, (d) => ({ ...d, layers: [tplLayer], activeLayerId: tplLayer.id }));
    const saved = await saveDocAsTemplate(sid, tplDoc.id, 'Brochure 2P');

    // Target doc already has 2 pages side by side: P1 at x=0..400, P2 at x=420..820.
    const doc = newBlankDoc(sid, { label: 'Doc', width: 400, height: 400 });
    const p1 = pagesOf(doc)[0];
    const p2 = addPageAction(sid, doc.id, { x: 420, y: 0, width: 400, height: 400 })!;

    // Apply the 2-page template to Page 1. Page 2 (neighbor) must NOT be overlapped!
    await applyTemplateToPage(sid, doc.id, p1.id, saved.id);

    const after = getDoc(sid, doc.id)!;
    const afterPages = pagesOf(after);
    expect(afterPages).toHaveLength(3);
    const extraPage = afterPages[2];
    expect(extraPage.x).toBeGreaterThanOrEqual(p2.x + p2.width);

    const purple = after.layers.flatMap((l) => (l.type === 'vector' ? l.shapes : [])).find((sh) => sh.fill === '#aa0088');
    expect(purple).toBeDefined();
    expect(purple!.x).toBeGreaterThanOrEqual(extraPage.x);
    expect(purple!.x).toBeLessThan(extraPage.x + extraPage.width);
  });

  it('movePageAction moves locked layers and locked shapes along with their page', () => {
    const doc = newBlankDoc(sid, { label: 'MoveLock', width: 400, height: 400 });
    const p1 = pagesOf(doc)[0];

    const v1 = newVectorLayer('Unlocked with locked shape');
    v1.shapes = [makeRect('ls1', 40, 50, 80, 60, '#22aa66', true)];
    const v2 = newVectorLayer('Locked layer');
    v2.locked = true;
    v2.shapes = [makeRect('ls2', 150, 100, 70, 50, '#cc4422', false)];
    mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [...d.layers, v1, v2], activeLayerId: v1.id }));

    movePageAction(sid, doc.id, p1.id, 100, 200, true);

    const after = getDoc(sid, doc.id)!;
    const afterV1 = after.layers.find((l) => l.id === v1.id) as VectorLayer;
    const afterV2 = after.layers.find((l) => l.id === v2.id) as VectorLayer;
    expect(afterV1.shapes[0].x).toBe(140);
    expect(afterV1.shapes[0].y).toBe(250);
    expect(afterV2.shapes[0].x).toBe(250);
    expect(afterV2.shapes[0].y).toBe(300);
  });
});
