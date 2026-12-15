import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetStore } from './library-kits-final-fixtures';
import { getDoc, mutateDoc, newBlankDoc } from '../src/engine/design/actions';
import { newRasterLayer, newVectorLayer } from '../src/engine/design/doc';
import { addPageAction, countPageObjects, partitionLayersByPage, removePageObjects } from '../src/engine/design/pageOps';
import { pagesOf } from '../src/engine/design/pages';
import { applyTemplateToPage, saveDocAsTemplate } from '../src/engine/libraryTemplate';
import { command, invoke } from '../src/engine/commands';
import { blobDb } from '../src/lib/idb';
import { eraser } from '../src/components/designer/tools/paint';
import { pickUi, sanitizeUi } from '../src/store/persistUi';
import { useStore } from '../src/store/store';
import type { VectorLayer, VectorShape } from '../src/engine/types';

function makeRect(id: string, x: number, y: number, w: number, h: number, fill: string): VectorShape {
  return { id, type: 'rect', x, y, w, h, radius: 0, fill, stroke: null, strokeWidth: 0 };
}

describe('UI5 KISS × SOLID polish fixes', () => {
  let sid: string;
  beforeEach(() => { sid = resetStore().id; });

  it('partitionLayersByPage is the single source of truth shared by countPageObjects and removePageObjects', () => {
    const doc = newBlankDoc(sid, { label: 'Shared', width: 400, height: 400 });
    const p2 = addPageAction(sid, doc.id, { x: 420, y: 0, width: 400, height: 400 })!;
    const v = newVectorLayer('V');
    v.shapes = [
      makeRect('s1', 20, 20, 80, 80, '#f00'),
      makeRect('s2', p2.x + 20, 20, 80, 80, '#0f0'),
    ];
    mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [...d.layers, v] }));
    const cur = getDoc(sid, doc.id)!;
    const pages = pagesOf(cur);
    const byPage = partitionLayersByPage(cur.layers, pages);

    expect(byPage.get(pages[0].id)).toHaveLength(1);
    expect(byPage.get(p2.id)).toHaveLength(1);
    expect(countPageObjects(cur, pages[0].id)).toBe(1);
    expect(countPageObjects(cur, p2.id)).toBe(1);

    const stripped = removePageObjects(cur, pages[0].id);
    expect(countPageObjects(stripped, pages[0].id)).toBe(0);
    expect(countPageObjects(stripped, p2.id)).toBe(1);
  });

  it('applyTemplateToPage({ addExtraPages: false }) does not copy raster blobs from pages 2..N into IDB', async () => {
    const tplDoc = newBlankDoc(sid, { label: 'MultiRasterTpl', width: 300, height: 300 });
    const tplP2 = addPageAction(sid, tplDoc.id, { x: 320, y: 0, width: 300, height: 300 })!;

    const r1 = newRasterLayer('R1', { x: 0, y: 0, width: 300, height: 300 }, { width: 10, height: 10 });
    const r2 = newRasterLayer('R2', { x: tplP2.x, y: 0, width: 300, height: 300 }, { width: 10, height: 10 });
    r1.rev = 1;
    r2.rev = 1;
    await blobDb.set(`raster:${r1.id}`, new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' }));
    await blobDb.set(`raster:${r2.id}`, new Blob([new Uint8Array([5, 6, 7, 8])], { type: 'image/png' }));
    mutateDoc(sid, tplDoc.id, (d) => ({ ...d, layers: [r1, r2], activeLayerId: r2.id }));

    const saved = await saveDocAsTemplate(sid, tplDoc.id, 'MultiRasterTpl');
    const target = newBlankDoc(sid, { label: 'Target', width: 300, height: 300 });

    const setSpy = vi.spyOn(blobDb, 'set');
    await applyTemplateToPage(sid, target.id, pagesOf(target)[0].id, saved.id, { addExtraPages: false });

    const rasterWrites = setSpy.mock.calls.filter(([k]) => typeof k === 'string' && k.startsWith('raster:'));
    expect(rasterWrites).toHaveLength(1);
    const after = getDoc(sid, target.id)!;
    expect(pagesOf(after)).toHaveLength(1);
    expect(after.layers).toHaveLength(1);
    expect(after.layers[0].name).toBe('R1');
    setSpy.mockRestore();
  });

  it('designer.page.apply_template exposes replace and addExtraPages options for ADR 0030 parity', async () => {
    const tplDoc = newBlankDoc(sid, { label: 'TwoPageTpl', width: 300, height: 300 });
    const tplP2 = addPageAction(sid, tplDoc.id, { x: 320, y: 0, width: 300, height: 300 })!;
    const v = newVectorLayer('TplShapes');
    v.shapes = [makeRect('tp1', 10, 10, 50, 50, '#111'), makeRect('tp2', tplP2.x + 10, 10, 50, 50, '#222')];
    mutateDoc(sid, tplDoc.id, (d) => ({ ...d, layers: [v] }));
    const saved = await saveDocAsTemplate(sid, tplDoc.id, 'TwoPageTpl');

    const target = newBlankDoc(sid, { label: 'Target', width: 300, height: 300 });
    const existing = newVectorLayer('KeepMe');
    existing.shapes = [makeRect('keep', 100, 100, 40, 40, '#999')];
    mutateDoc(sid, target.id, (d) => ({ ...d, layers: [existing] }));

    const spec = command('designer.page.apply_template')!;
    const page = await invoke(spec, {
      subjectId: saved.id,
      replace: false,
      addExtraPages: false,
    }, { session: sid, doc: target.id });
    expect(page).toBeTruthy();

    const after = getDoc(sid, target.id)!;
    expect(pagesOf(after)).toHaveLength(1);
    const allShapes = after.layers.filter((l): l is VectorLayer => l.type === 'vector').flatMap((l) => l.shapes);
    expect(allShapes).toHaveLength(2);
  });

  it('eraser on empty Page 2 shows Page 2 toast even when Page 1 has an active locked raster layer', () => {
    const doc = newBlankDoc(sid, { label: 'EraseToast', width: 400, height: 400 });
    const p2 = addPageAction(sid, doc.id, { x: 420, y: 0, width: 400, height: 400 })!;
    const lockedR1 = newRasterLayer('Locked P1', { x: 0, y: 0, width: 400, height: 400 }, { width: 10, height: 10 });
    lockedR1.locked = true;
    mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [lockedR1], activeLayerId: lockedR1.id }));
    const current = getDoc(sid, doc.id)!;

    useStore.setState({ ui: { ...useStore.getState().ui, toasts: [] } });
    const state = {
      sessionId: sid,
      doc: current,
      blocked: '"Locked P1" is locked.',
      drag: { current: null },
      brush: useStore.getState().ui.brush,
      tool: 'eraser',
    } as never;

    // Clicking Page 2 must tell the user Page 2 has no raster layer (not Page 1's lock error)
    eraser.down({ state, current, act: lockedR1, p: { x: p2.x + 50, y: 50 }, e: { clientX: 0, clientY: 0 } as never } as never);
    expect(useStore.getState().ui.toasts.at(-1)).toMatchObject({ text: 'No raster layer to erase on Page 2.', level: 'info' });

    // Clicking Page 1 (actually covered by the locked raster layer) still reports the lock error
    eraser.down({ state, current, act: lockedR1, p: { x: 50, y: 50 }, e: { clientX: 0, clientY: 0 } as never } as never);
    expect(useStore.getState().ui.toasts.at(-1)).toMatchObject({ text: '"Locked P1" is locked.', level: 'error' });
  });

  it('persistUi persists and sanitizes textColorCustom', () => {
    const ui = { ...useStore.getState().ui, textColorCustom: true };
    expect(pickUi(ui).textColorCustom).toBe(true);
    expect(sanitizeUi({ textColorCustom: true }).textColorCustom).toBe(true);
    expect(sanitizeUi({ textColorCustom: 'yes' as unknown as boolean }).textColorCustom).toBeUndefined();
  });
});
