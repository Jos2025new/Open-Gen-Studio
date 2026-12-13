import { beforeEach, describe, expect, it } from 'vitest';
import { resetStore } from './library-kits-final-fixtures';
import { availability, command, run } from '../src/engine/commands';
import { addDoc, getDoc } from '../src/engine/design/actions';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { historyDepth } from '../src/engine/design/history';
import { objectPicks, setObjectPicks } from '../src/engine/design/objectSelection';
import { setUi } from '../src/store/store';
import { newRasterLayer } from '../src/engine/design/doc';
import { setObjectMeta } from '../src/engine/design/objectGroups';
import { mutateDoc } from '../src/engine/design/actions';
import type { RasterLayer, VectorLayer, VectorShape } from '../src/engine/types';

/* Lot 5, agent parity: pick, group, ungroup and restack objects, move a guide, and the picks that boolean and knife leave. Chained in one run_commands. */

const base = { stroke: null, strokeWidth: 0, radius: 0 };
const rect = (id: string, x: number, y: number, w: number, h: number, fill: string) => ({ ...base, id, type: 'rect', x, y, w, h, fill }) as VectorShape;
let sid: string, docId: string, layerId: string;
const on = () => ({ session: sid, doc: docId });
const shapes = () => (getDoc(sid, docId)!.layers[0] as VectorLayer).shapes as VectorShape[];
const seq = (...steps: { cmd: string; args?: unknown }[]) => run({ on: on(), seq: steps }, { caller: 'agent' });
const avail = (cmd: string, args?: unknown) => availability(command(cmd)!, { on: on(), caller: 'agent' }, args);

beforeEach(() => {
  sid = resetStore().id;
  const layer = { ...newVectorLayer('S'), shapes: [rect('a', 0, 0, 100, 100, '#ff0000'), rect('b', 20, 20, 100, 100, '#0000ff'), rect('c', 200, 0, 50, 50, '#00ff00')] } as VectorLayer;
  const doc = { ...createDoc('t', 400, 200), layers: [layer], activeLayerId: layer.id };
  addDoc(sid, doc);
  docId = doc.id;
  layerId = layer.id;
  setObjectPicks(docId, null);
  setUi({ lockGuides: false });
});

describe('designer.object.pick', () => {
  it('without a pick, clip says to pick first; list, pick and clip.below chain in ONE run_commands', async () => {
    expect(avail('designer.clip.below')).toContain('Pick the shapes');
    expect(avail('designer.object.copy')).toBe('Pick the shapes first (designer.object.pick).');
    const r = await seq({ cmd: 'designer.object.list' }, { cmd: 'designer.object.pick', args: { picks: [{ layerId, ids: ['b'] }] } }, { cmd: 'designer.clip.below' });
    expect(r.ok).toBe(true);
    expect(shapes().find((s) => s.id === 'b')!.clipBy).toBeTruthy();
    expect(historyDepth(docId).undo).toBe(1);
  });

  it('pick replaces, add adds, null clears; not an undo step; unknown layers and shapes are refused', async () => {
    const pick = (picks: unknown, add?: boolean) => seq({ cmd: 'designer.object.pick', args: { picks, ...(add ? { add } : {}) } });
    expect(((await pick([{ layerId, ids: ['a'] }])).results[0] as { picked: unknown }).picked).toEqual([{ layerId, ids: ['a'] }]);
    await pick([{ layerId, ids: ['c'] }], true);
    expect(objectPicks(docId)).toEqual([{ layerId, ids: ['a', 'c'] }]);
    await pick([{ layerId, ids: ['b'] }]);
    expect(objectPicks(docId)).toEqual([{ layerId, ids: ['b'] }]);
    await pick(null);
    expect(objectPicks(docId)).toEqual([]);
    expect(avail('designer.object.pick', { picks: [{ layerId, ids: ['zz'] }] })).toBe(`No object "zz" in layer "${layerId}".`);
    expect(avail('designer.object.pick', { picks: [{ layerId: 'nope', ids: ['a'] }] })).toBe('No layer "nope" in this document.');
    expect((await pick([{ layerId, ids: ['zz'] }])).ok).toBe(false);
    expect(historyDepth(docId).undo).toBe(0);
  });
});

describe('group, ungroup and restack', () => {
  it('group and ungroup are one undo step each, and the group stays picked', async () => {
    expect(avail('designer.object.group')).toBe('Pick the shapes first (designer.object.pick).');
    const g = await seq({ cmd: 'designer.object.pick', args: { picks: [{ layerId, ids: ['a', 'b'] }] } }, { cmd: 'designer.object.group' });
    expect(g.ok).toBe(true);
    expect(shapes().filter((s) => s.groupId)).toHaveLength(2);
    expect(historyDepth(docId).undo).toBe(1);
    const u = await seq({ cmd: 'designer.object.ungroup' });
    expect(u.ok).toBe(true);
    expect(shapes().filter((s) => s.groupId)).toHaveLength(0);
    expect(historyDepth(docId).undo).toBe(2);
  });

  it('group needs two shapes', async () => {
    setObjectPicks(docId, [{ layerId, ids: ['a'] }]);
    expect(avail('designer.object.group')).toBe('Pick two or more vector shapes first.');
  });

  it('restack moves the picked shape to the front or back in one undo step', async () => {
    const r = await seq({ cmd: 'designer.object.pick', args: { picks: [{ layerId, ids: ['a'] }] } }, { cmd: 'designer.object.restack', args: { op: 'front' } });
    expect(r.ok).toBe(true);
    expect(shapes().map((s) => s.id)).toEqual(['b', 'c', 'a']);
    expect(historyDepth(docId).undo).toBe(1);
    await seq({ cmd: 'designer.object.restack', args: { op: 'back' } });
    expect(shapes().map((s) => s.id)).toEqual(['a', 'b', 'c']);
    expect((await seq({ cmd: 'designer.object.restack', args: { op: 'back' } })).ok).toBe(false);
    expect((await seq({ cmd: 'designer.object.restack', args: { op: 'sideways' } })).ok).toBe(false);
  });
});

describe('designer.guide.move', () => {
  it('moves a guide in one undo step, refuses a missing index, and respects Lock guides', async () => {
    await seq({ cmd: 'designer.guide.add', args: { axis: 'x', at: 40 } });
    expect(avail('designer.guide.move', { axis: 'x', index: 2, to: 5 })).toBe('No x guide at index 2.');
    const r = await seq({ cmd: 'designer.guide.move', args: { axis: 'x', index: 0, to: 90 } });
    expect(r).toMatchObject({ ok: true, results: [{ index: 0, to: 90 }] });
    expect(getDoc(sid, docId)!.guides?.x).toEqual([90]);
    expect(historyDepth(docId).undo).toBe(2);
    setUi({ lockGuides: true });
    expect(avail('designer.guide.move', { axis: 'x', index: 0, to: 5 })).toContain('locked');
    expect((await seq({ cmd: 'designer.guide.move', args: { axis: 'x', index: 0, to: 5 } })).ok).toBe(false);
    expect(getDoc(sid, docId)!.guides?.x).toEqual([90]);
  });
});

describe('hidden effects are declared', () => {
  it('boolean and knife replace the global pick, and say so to the agent', async () => {
    expect(command('designer.shape.boolean')!.description).toContain('becomes the picked shapes');
    expect(command('designer.knife.cut_shapes')!.description).toContain('become the picked shapes');
    expect(command('designer.shape.build')!.description).toContain('becomes the picked shapes');
    setObjectPicks(docId, [{ layerId, ids: ['c'] }]);
    const r = await seq({ cmd: 'designer.shape.boolean', args: { shapes: ['a', 'b'], op: 'union' } });
    const picked = (r.results[0] as { picked: string[] }).picked;
    expect(objectPicks(docId)).toEqual([{ layerId, ids: picked }]);
  });
});

describe('pick follows the filters of a click; restack and group across layers', () => {
  let l2: string;
  const pickErr = (picks: unknown) => avail('designer.object.pick', { picks });
  const layers = () => getDoc(sid, docId)!.layers;
  const addLayer2 = () => {
    const l = { ...newVectorLayer('T'), shapes: [rect('d', 0, 0, 30, 30, '#111111'), rect('e', 40, 0, 30, 30, '#222222')] } as VectorLayer;
    mutateDoc(sid, docId, (d) => ({ ...d, layers: [...d.layers, l] }));
    l2 = l.id;
    return l;
  };

  it('refuses a locked or hidden object and a locked or hidden layer, with the reason', () => {
    setObjectMeta(sid, docId, layerId, 'c', { locked: true });
    setObjectMeta(sid, docId, layerId, 'a', { hidden: true });
    expect(pickErr([{ layerId, ids: ['c'] }])).toBe('Object "c" is hidden or locked: it cannot be picked.');
    expect(pickErr([{ layerId, ids: ['a'] }])).toContain('hidden or locked');
    expect(pickErr([{ layerId, ids: ['b'] }])).toBe(true);
    const l = addLayer2();
    mutateDoc(sid, docId, (d) => ({ ...d, layers: d.layers.map((x) => (x.id === l.id ? { ...x, visible: false } : x)) }));
    expect(pickErr([{ layerId: l2, ids: ['d'] }])).toContain('hidden');
    mutateDoc(sid, docId, (d) => ({ ...d, layers: d.layers.map((x) => (x.id === l.id ? { ...x, visible: true, locked: true } : x)) }));
    expect(pickErr([{ layerId: l2, ids: ['d'] }])).toContain('locked');
  });

  it('a group member picks its whole outermost group', async () => {
    await seq({ cmd: 'designer.object.pick', args: { picks: [{ layerId, ids: ['a', 'b'] }] } }, { cmd: 'designer.object.group' });
    const r = await seq({ cmd: 'designer.object.pick', args: { picks: [{ layerId, ids: ['a'] }] } });
    expect((r.results[0] as { picked: { ids: string[] }[] }).picked[0].ids.sort()).toEqual(['a', 'b']);
  });

  it('accepts paint strokes of a paint layer, not unknown ones', () => {
    const raster = { ...newRasterLayer('P', { x: 0, y: 0, width: 50, height: 50 }, { width: 50, height: 50 }), paintStrokes: [{ id: 'st1', segments: [[0, 0, 5, 5, 3]] }] } as unknown as RasterLayer;
    mutateDoc(sid, docId, (d) => ({ ...d, layers: [...d.layers, raster] }));
    expect(pickErr([{ layerId: raster.id, ids: ['st1'] }])).toBe(true);
    expect(pickErr([{ layerId: raster.id, ids: ['st9'] }])).toContain('No object "st9"');
  });

  it('restack in layers mode reorders layers, never a locked one; objects mode reorders shapes', async () => {
    addLayer2();
    const base0 = historyDepth(docId).undo, first = layers()[0].id;
    await seq({ cmd: 'designer.object.pick', args: { picks: [{ layerId: first, ids: ['a'] }] } });
    const r = await seq({ cmd: 'designer.object.restack', args: { op: 'front', target: 'layers' } });
    expect(r).toMatchObject({ ok: true, results: [{ target: 'layers' }] });
    expect(layers().map((l) => l.id)).toEqual([l2, first]);
    expect(historyDepth(docId).undo).toBe(base0 + 1);
    mutateDoc(sid, docId, (d) => ({ ...d, layers: d.layers.map((x) => (x.id === first ? { ...x, locked: true } : x)) }));
    setObjectPicks(docId, [{ layerId: first, ids: ['a'] }]);
    const locked = await seq({ cmd: 'designer.object.restack', args: { op: 'back', target: 'layers' } });
    expect(locked.ok).toBe(false);
    expect(layers().map((l) => l.id)).toEqual([l2, first]);
    const objs = await seq({ cmd: 'designer.object.restack', args: { op: 'front', target: 'objects' } });
    expect(objs.ok).toBe(false);
    expect((layers().find((l) => l.id === first) as VectorLayer).shapes.map((s) => s.id)).toEqual(['a', 'b', 'c']);
  });

  it('group and ungroup work across two layers', async () => {
    addLayer2();
    const base1 = historyDepth(docId).undo;
    const g = await seq({ cmd: 'designer.object.pick', args: { picks: [{ layerId, ids: ['a'] }, { layerId: l2, ids: ['d'] }] } }, { cmd: 'designer.object.group' });
    expect(g.ok).toBe(true);
    const grouped = layers().flatMap((l) => (l.type === 'vector' ? l.shapes.filter((s) => s.groupId) : []));
    expect(grouped.map((s) => s.id).sort()).toEqual(['a', 'd']);
    expect(historyDepth(docId).undo).toBe(base1 + 1);
    const u = await seq({ cmd: 'designer.object.ungroup' });
    expect(u.ok).toBe(true);
    expect(layers().flatMap((l) => (l.type === 'vector' ? l.shapes.filter((s) => s.groupId) : []))).toHaveLength(0);
  });

  it('says in the description that picks are not rolled back', () => {
    expect(command('designer.object.pick')!.description).toContain('NOT rolled back');
  });
});
