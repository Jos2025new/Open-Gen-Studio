import { beforeEach, describe, expect, it } from 'vitest';
import { resetStore, mkAsset } from './library-kits-final-fixtures';
import { addTextLayer, addVectorLayer, getDoc, newBlankDoc } from '../src/engine/design/actions';
import { applyPaletteToDocument, documentColors, moveColor, paletteToGpl, savePalette, updatePalette, userPalettes } from '../src/engine/design/palettes';
import { newestImages } from '../src/engine/design/newestImages';
import { sanitizeUi } from '../src/store/persistUi';
import { useStore } from '../src/store/store';
import type { ShapeSpec } from '../src/engine/shapeSpec';
import type { VectorLayer } from '../src/engine/types';

const rect = (id: string, fill: string | null, stroke: string | null = null): ShapeSpec => ({ id, type: 'rect', x: 0, y: 0, w: 10, h: 10, fill, stroke, strokeWidth: 1, radius: 0 } as ShapeSpec);

/* Lote 4 (designer surface): document colors, apply to the picked objects, edit a saved palette, newest images with «More…». */
describe('palette surface', () => {
  let sid: string;
  beforeEach(() => { sid = resetStore().id; });

  it('document colors: vector, stroke and text colors, each once, most used first', () => {
    const doc = newBlankDoc(sid, { label: 'P', width: 100, height: 100 });
    addVectorLayer(sid, doc.id, [rect('a', '#FF0000', '#000000'), rect('b', '#ff0000'), rect('c', '#f00')]);
    addTextLayer(sid, doc.id, 'Hi', { x: 0, y: 0, width: 0 }, { color: '#00ff00' });
    const colors = documentColors(getDoc(sid, doc.id));
    expect(colors[0]).toBe('#ff0000');
    expect(colors.filter((c) => c === '#ff0000')).toHaveLength(1);
    expect(colors).toEqual(expect.arrayContaining(['#000000', '#00ff00']));
    expect(documentColors(undefined)).toEqual([]);
  });

  it('apply to selection recolors only the picked shapes, in one step', () => {
    const doc = newBlankDoc(sid, { label: 'P', width: 100, height: 100 });
    const lid = addVectorLayer(sid, doc.id, [rect('a', '#fe1010'), rect('b', '#fe1010')])!;
    const b = (getDoc(sid, doc.id)!.layers.find((l) => l.id === lid) as VectorLayer).shapes[1].id!;
    expect(applyPaletteToDocument(sid, doc.id, ['#ff0000', '#0000ff'], undefined, [{ layerId: lid, ids: [b] }])).toBe(1);
    const v = getDoc(sid, doc.id)!.layers.find((l) => l.id === lid) as VectorLayer;
    expect(v.shapes.map((s) => s.fill)).toEqual(['#fe1010', '#ff0000']);
    expect(applyPaletteToDocument(sid, doc.id, ['#ff0000'], undefined, [])).toBe(0);   // nothing picked: nothing changes
  });

  it('editing a saved palette overwrites its name and colors (tokens c1..cn) and reads back', async () => {
    const p = (await savePalette('Duo', ['#111111', '#222222', '#333333']))!;
    const ver = useStore.getState().library.find((s) => s.id === p.id)!.versionId;
    const edited = moveColor([...p.colors.filter((c) => c !== '#222222'), '#abcdef'], 2, 0);
    expect(edited).toEqual(['#abcdef', '#111111', '#333333']);
    expect(await updatePalette(p.id, 'Trio', edited)).toEqual({ id: p.id, name: 'Trio', colors: edited });
    const entry = useStore.getState().library.find((s) => s.id === p.id)!;
    expect(entry.name).toBe('Trio');
    expect(entry.tokens).toEqual({ c1: { type: 'color', value: '#abcdef' }, c2: { type: 'color', value: '#111111' }, c3: { type: 'color', value: '#333333' } });
    expect(entry.versionId).not.toBe(ver);
    expect(userPalettes().find((x) => x.id === p.id)?.colors).toEqual(edited);
    expect(await updatePalette('builtin:basic', 'X', ['#000000'])).toBeNull();
    expect(moveColor([1, 2], 0, 5)).toEqual([1, 2]);
    expect(paletteToGpl({ id: 'x', name: 'A', colors: ['#ff0000'] })).toContain('255   0   0\t#ff0000');
  });

  it('newest images: by createdAt descending, the session first, the rest counted for «More…»', () => {
    const a = (id: string, s: string, at: number) => ({ ...mkAsset(id, s), createdAt: at });
    const assets = { x: a('x', 'other', 30), y: a('y', 'mine', 10), z: a('z', 'other', 20), w: a('w', 'mine', 40) };
    expect(newestImages(assets, 3).list.map((x) => x.id)).toEqual(['w', 'x', 'z']);
    expect(newestImages(assets, 3).more).toBe(1);
    expect(newestImages(assets, 2, 'mine').list.map((x) => x.id)).toEqual(['w', 'y']);
    expect(newestImages(assets, Infinity).more).toBe(0);
  });

  it('a saved «active palette» in the UI settings is dropped on load; open sections survive', () => {
    const ui = sanitizeUi({ palettes: { active: 'builtin:neon' }, colorSections: ['document', 3, 'builtin:mono'] } as never) as Record<string, unknown>;
    expect('palettes' in ui).toBe(false);
    expect(ui.colorSections).toEqual(['document', 'builtin:mono']);
  });
});
