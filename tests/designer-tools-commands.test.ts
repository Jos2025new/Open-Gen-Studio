import { beforeEach, describe, expect, it } from 'vitest';
import { resetStore } from './library-kits-final-fixtures';
import { availability, command, run } from '../src/engine/commands';
import { addDoc, getDoc, sessionDocs } from '../src/engine/design/actions';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { historyDepth } from '../src/engine/design/history';
import { useStore } from '../src/store/store';
import type { VectorLayer, VectorShape } from '../src/engine/types';

/* The new Designer function commands (shape tools, palettes, templates, documents, guides, grid) through the registry: run + available, one undo step where they edit. */

const base = { stroke: null, strokeWidth: 0, radius: 0 };
const rect = (id: string, x: number, y: number, w: number, h: number, fill: string) => ({ ...base, id, type: 'rect', x, y, w, h, fill }) as VectorShape;
let sid: string, docId: string;
const on = () => ({ session: sid, doc: docId });
const shapes = () => (getDoc(sid, docId)!.layers[0] as VectorLayer).shapes as VectorShape[];
const call = (cmd: string, args: unknown = {}, target: { session?: string; doc?: string } = on()) => run({ on: target, seq: [{ cmd, args }] }, { caller: 'agent' });
const avail = (cmd: string, args?: unknown, target: { session?: string; doc?: string } = on()) => availability(command(cmd)!, { on: target, caller: 'agent' }, args);

function setup(list: VectorShape[], w = 400, h = 200) {
  sid = resetStore().id;
  const layer = { ...newVectorLayer('S'), shapes: list } as VectorLayer;
  const doc = { ...createDoc('t', w, h), layers: [layer], activeLayerId: layer.id };
  addDoc(sid, doc);
  docId = doc.id;
}
const undos = () => historyDepth(docId).undo;

describe('shape tools as commands', () => {
  beforeEach(() => setup([rect('a', 0, 0, 100, 100, '#ff0000'), rect('b', 50, 0, 100, 100, '#0000ff')]));

  it('boolean: union joins two shapes in one undo step; unknown shapes are unavailable', async () => {
    expect(avail('designer.shape.boolean', { shapes: ['a', 'zz'], op: 'union' })).toBe('No shape "zz" in a vector layer of this document.');
    const r = await call('designer.shape.boolean', { shapes: ['a', 'b'], op: 'union' });
    expect(r.ok).toBe(true);
    expect(shapes()).toHaveLength(1);
    expect(undos()).toBe(1);
  });

  it('boolean: divide keeps the pieces, a bad op is rejected at the boundary', async () => {
    expect((await call('designer.shape.boolean', { shapes: ['a', 'b'], op: 'nope' })).ok).toBe(false);
    expect((await call('designer.shape.boolean', { shapes: ['a', 'b'], op: 'divide' })).ok).toBe(true);
    expect(shapes().length).toBeGreaterThan(2);
  });

  it('build: merges the regions under the points, or deletes them', async () => {
    expect((await call('designer.shape.build', { shapes: ['a', 'b'], points: [{ x: 500, y: 500 }], mode: 'merge' })).ok).toBe(false);
    const r = await call('designer.shape.build', { shapes: ['a', 'b'], points: [{ x: 75, y: 50 }, { x: 10, y: 50 }], mode: 'merge', color: 'bottom' });
    expect(r.ok).toBe(true);
    expect(undos()).toBe(1);
    setup([rect('a', 0, 0, 100, 100, '#ff0000'), rect('b', 50, 0, 100, 100, '#0000ff')]);
    expect((await call('designer.shape.build', { shapes: ['a', 'b'], points: [{ x: 75, y: 50 }], mode: 'delete' })).ok).toBe(true);
    expect(shapes().map((s) => s.id)).toEqual(expect.arrayContaining(['a', 'b']));
  });

  it('knife: cuts the named shapes (or the active layer) along a polyline, one undo step', async () => {
    expect(avail('designer.knife.cut_shapes', { line: [{ x: 0, y: 0 }, { x: 1, y: 1 }], shapes: ['nope'] })).toContain('nope');
    const r = await call('designer.knife.cut_shapes', { line: [{ x: 25, y: -10 }, { x: 25, y: 110 }], shapes: ['a'] });
    expect(r).toMatchObject({ ok: true, results: [{ cut: 1 }] });
    expect(shapes()).toHaveLength(3);
    expect(undos()).toBe(1);
    expect((await call('designer.knife.cut_shapes', { line: [{ x: 900, y: 0 }, { x: 900, y: 5 }] })).ok).toBe(false);
  });

  it('knife: cuts the document into two new ones and leaves the original', async () => {
    expect(avail('designer.knife.cut_document', { axis: 'x', at: 0 })).toBe('The line must cross the page to split it.');
    const r = await call('designer.knife.cut_document', { axis: 'x', at: 100 });
    expect(r.ok).toBe(true);
    expect((r.results[0] as { docs: string[] }).docs).toHaveLength(2);
    expect(sessionDocs(sid)).toHaveLength(3);
    expect(getDoc(sid, docId)!.width).toBe(400);
  });
});

describe('palettes as commands', () => {
  beforeEach(() => setup([rect('a', 0, 0, 100, 100, '#ff0000'), rect('b', 50, 0, 100, 100, '#0000ff')]));

  it('lists, saves and removes a palette; built-in ones stay; there is no active palette', async () => {
    const list = (await call('designer.palette.list', {}, {})).results[0] as { palettes: { id: string; builtin: boolean }[]; active: string };
    expect(list.palettes.some((p) => p.builtin)).toBe(true);
    const builtin = list.palettes.find((p) => p.builtin)!.id;
    expect(avail('designer.palette.remove', { palette_id: builtin }, {})).toBe('Built-in palettes cannot be removed.');
    const saved = (await call('designer.palette.save', { name: 'Duo', colors: ['#ff8800', '#003366'] }, {})).results[0] as { id: string };
    const after = (await call('designer.palette.list', {}, {})).results[0] as { palettes: { id: string }[]; active?: string };
    expect(after.palettes.some((p) => p.id === saved.id)).toBe(true);
    expect(after.active).toBeUndefined();
    const upd = (await call('designer.palette.update', { palette_id: saved.id, name: 'Trio', colors: ['#003366', '#ff8800', '#003366', '#ffffff'] }, {})).results[0] as { name: string; colors: string[] };
    expect(upd).toMatchObject({ name: 'Trio', colors: ['#003366', '#ff8800', '#ffffff'] });   // reordered, duplicate dropped
    expect(avail('designer.palette.update', { palette_id: 'builtin:basic' }, {})).toBe('Built-in palettes cannot be edited.');
    const gpl = (await call('designer.palette.export', { palette_id: saved.id }, {})).results[0] as { filename: string; gpl: string };
    expect(gpl.filename).toBe('Trio.gpl');
    expect(gpl.gpl).toContain('Name: Trio');
    expect((await call('designer.palette.remove', { palette_id: saved.id }, {})).ok).toBe(true);
    expect(((await call('designer.palette.list', {}, {})).results[0] as { palettes: { id: string }[] }).palettes.some((p) => p.id === saved.id)).toBe(false);
  });

  it('extracts colours from the document and applies a palette in one undo step', async () => {
    const got = (await call('designer.palette.extract', { count: 4 })).results[0] as { colors: string[] };
    expect(got.colors.length).toBeGreaterThan(0);
    expect(avail('designer.palette.apply', { palette_id: 'zz' })).toBe('No palette "zz".');
    const r = await call('designer.palette.apply', { colors: ['#00ff00'] });
    expect(r.ok).toBe(true);
    expect(shapes().every((s) => (s as { fill: string }).fill === '#00ff00')).toBe(true);
    expect(undos()).toBe(1);
  });

  it('asset commands say when the image is not there', async () => {
    expect(avail('designer.palette.extract_asset', { asset: 'nope' }, {})).toBe('No asset "nope".');
    expect(avail('designer.palette.apply_asset', { asset: 'nope', colors: ['#fff'] }, {})).toBe('No asset "nope".');
  });
});

describe('guides and grid as commands', () => {
  beforeEach(() => setup([]));

  it('adds, lists, removes and clears guides, each edit one undo step', async () => {
    await call('designer.guide.add', { axis: 'x', at: 40 });
    await call('designer.guide.add', { axis: 'y', at: 20.04 });
    expect(undos()).toBe(2);
    expect((await call('designer.guide.list')).results[0]).toEqual({ x: [40], y: [20] });
    expect(avail('designer.guide.remove', { axis: 'x', index: 3 })).toBe('No x guide at index 3.');
    expect((await call('designer.guide.remove', { axis: 'x', index: 0 })).ok).toBe(true);
    expect((await call('designer.guide.clear')).results[0]).toEqual({ removed: 1 });
    expect(avail('designer.guide.clear')).toBe('The document has no guides.');
    await call('designer.guide.around_page');
    expect(getDoc(sid, docId)!.guides).toEqual({ x: [0, 400], y: [0, 200] });
  });

  it('saves, lists, applies and removes a guide set; without guides it says why', async () => {
    expect(avail('designer.guide.save_set', { name: 'S' })).toBe('The document has no guides to save.');
    await call('designer.guide.around_page');
    expect((await call('designer.guide.save_set', { name: 'Edges' })).ok).toBe(true);
    expect((await call('designer.guide.list_sets', {}, {})).results[0]).toMatchObject({ sets: [{ name: 'Edges' }] });
    await call('designer.guide.clear');
    expect((await call('designer.guide.apply_set', { name: 'Edges' })).ok).toBe(true);
    expect(getDoc(sid, docId)!.guides?.x).toEqual([0, 400]);
    expect(avail('designer.guide.apply_set', { name: 'zz' })).toBe('No guide set "zz".');
    expect((await call('designer.guide.remove_set', { name: 'Edges' }, {})).ok).toBe(true);
    expect(avail('designer.guide.remove_set', { name: 'Edges' }, {})).toBe('No guide set "Edges".');
  });

  it('sets the grid: show, spacing and snap (which also turns Snap on)', async () => {
    const r = await call('designer.grid.set', { show: true, size: 25, snap: true });
    expect(r.results[0]).toEqual({ show: true, size: 25, snap: true });
    expect(useStore.getState().ui).toMatchObject({ showGrid: true, gridSize: 25 });
    expect((await call('designer.grid.set', { size: 40 })).results[0]).toEqual({ show: true, size: 40, snap: true });
    expect((await call('designer.grid.set', { snap: false })).results[0]).toMatchObject({ snap: false });
  });
});

describe('templates and documents as commands', () => {
  beforeEach(() => setup([rect('a', 0, 0, 100, 100, '#ff0000')], 120, 80));

  it('saves a template, lists it and starts a new document from it', async () => {
    expect(avail('designer.template.new_doc', { template: 'zz' }, { session: sid })).toBe('No template "zz".');
    const saved = (await call('designer.template.save', { name: 'Start' })).results[0] as { template: string };
    expect((await call('designer.template.list', {}, {})).results[0]).toEqual({ templates: [{ id: saved.template, name: 'Start' }] });
    const r = await call('designer.template.new_doc', { template: saved.template }, { session: sid });
    expect(r.ok).toBe(true);
    const copy = getDoc(sid, (r.results[0] as { doc: string }).doc)!;
    expect(copy).toMatchObject({ width: 120, height: 80, name: 'Start' });
  });

  it('duplicates the document and adds an artboard like it', async () => {
    const dup = await call('designer.doc.duplicate');
    expect(getDoc(sid, (dup.results[0] as { doc: string }).doc)).toMatchObject({ name: 't copy', width: 120, height: 80 });
    const art = await call('designer.doc.new_artboard');
    const made = getDoc(sid, (art.results[0] as { doc: string }).doc)!;
    expect(made).toMatchObject({ width: 120, height: 80 });
    expect(made.layers).toEqual([]);
    expect(avail('designer.doc.duplicate', {}, { session: sid, doc: 'nope' })).toBe('That document is not in this session.');
  });
});
