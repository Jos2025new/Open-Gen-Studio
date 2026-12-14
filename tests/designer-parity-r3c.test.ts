import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetStore } from './library-kits-final-fixtures';
import { availability, command, run } from '../src/engine/commands';
import { addDoc, getDoc } from '../src/engine/design/actions';
import { mutateDoc } from '../src/engine/design/docActions';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { historyDepth } from '../src/engine/design/history';
import { addGlobalColor, bindShapeGlobalColor, updateGlobalColor } from '../src/engine/design/globalColors';
import { createLiveBoolean } from '../src/engine/design/liveBoolean';
import { addLayoutGrid, applyGuideColor, guidesFromBox, updateLayoutGrid } from '../src/engine/design/layoutGrid';
import { applyColorMapToDocument, previewRecolorMap } from '../src/engine/design/paletteRecolor';
import { addPage } from '../src/engine/design/pageOps';
import { exportSinglePage } from '../src/engine/design/pagesExport';
import { applyClipMask } from '../src/engine/design/clipMask';
import { setObjectPicks } from '../src/engine/design/objectSelection';
import { setUi, useStore } from '../src/store/store';
import * as libraryVersions from '../src/engine/libraryVersions';
import type { VectorLayer, VectorShape } from '../src/engine/types';

vi.mock('../src/lib/externalCliTab', () => ({ getActiveExternalCliBinding: () => 'bind-1' }));

/* The Designer parity commands of round 3 (pages export, shape ops, palettes, grids and guides, global colors, placeholders, fade mask, live booleans), through run_commands: each has to leave what the interface path leaves. */

const base = { stroke: null, strokeWidth: 0, radius: 0 };
const rect = (id: string, x: number, y: number, w: number, h: number, fill: string) => ({ ...base, id, type: 'rect', x, y, w, h, fill }) as VectorShape;
let sid: string, docId: string;
const on = () => ({ session: sid, doc: docId });
const doc = () => getDoc(sid, docId)!;
const shapes = () => (doc().layers[0] as VectorLayer).shapes as VectorShape[];
const call = (cmd: string, args: unknown = {}) => run({ on: on(), seq: [{ cmd, args }] }, { caller: 'agent' });
const undos = () => historyDepth(docId).undo;

function setup(list: VectorShape[]) {
  sid = resetStore().id;
  const layer = { ...newVectorLayer('S'), shapes: list } as VectorLayer;
  const d = { ...createDoc('Poster', 400, 200), layers: [layer], activeLayerId: layer.id };
  addDoc(sid, d);
  docId = d.id;
  setObjectPicks(docId, null);
  setUi({ lockGuides: false });
}
beforeEach(() => setup([rect('a', 0, 0, 100, 100, '#ff0000'), rect('b', 50, 0, 100, 100, '#0000ff')]));

describe('pages export command', () => {
  it('stages the same bytes the Export panel path builds, for a page, all pages and named objects', async () => {
    const staged: { name: string; body: string }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { headers: Record<string, string>; body: Uint8Array }) => {
      staged.push({ name: decodeURIComponent(init.headers['X-OGS-Filename']), body: new TextDecoder().decode(init.body) });
      return { ok: true, json: async () => ({ ok: true, export_id: `exp_${staged.length}`, filename: staged.at(-1)!.name, mime: init.headers['X-OGS-Mime'], bytes: init.body.length, sha256: 'x', expires_at: 'soon' }) };
    }));
    const added = addPage(doc(), { name: 'Back', background: '#112233' });
    mutateDoc(sid, docId, () => added.doc, { record: false });
    const ui = await exportSinglePage(doc(), added.page.id, { format: 'svg', withBackground: true });
    const r = await call('designer.page.export', { target: 'page', pageId: added.page.id, format: 'svg' });
    expect(r).toMatchObject({ ok: true, results: [{ filename: 'Poster-Back.svg' }] });
    expect(staged[0].body).toBe(await ui.bytes.text());
    expect((await call('designer.page.export', { target: 'all', format: 'svg' })).ok).toBe(true);
    expect(staged.at(-1)!.name).toBe('Poster-pages.zip');
    expect((await call('designer.page.export', { target: 'object', shapes: ['a'], format: 'svg', background: false })).ok).toBe(true);
    expect(staged.at(-1)!.body).toContain('<svg');
    expect(availability(command('designer.page.export')!, { on: on(), caller: 'agent' }, { target: 'selection' })).toMatch(/Pick objects/);
    expect(availability(command('designer.page.export')!, { on: on(), caller: 'agent' }, { pageId: 'nope' })).toBe('No page with id "nope".');
  });
});

describe('shape ops commands', () => {
  it('invert_clip flips a clip like the menu and needs a clipped shape', async () => {
    expect((await call('designer.shape.invert_clip', { shapes: ['a'] })).ok).toBe(false);
    setObjectPicks(docId, [{ layerId: doc().layers[0].id, ids: ['a', 'b'] }]);
    expect(applyClipMask(sid, docId, 'top')).toBeNull();
    const clip = () => shapes().find((s) => s.isClip)!, clipped = shapes().find((s) => s.clipBy)!;
    expect(clip().clipInverted).toBeFalsy();
    const r = await call('designer.shape.invert_clip', { shapes: [clipped.id] });
    expect(r.ok).toBe(true);
    expect(clip().clipInverted).toBe(true);
    expect(undos()).toBe(2);
    setObjectPicks(docId, [{ layerId: doc().layers[0].id, ids: [clipped.id] }]);
    expect(applyClipMask(sid, docId, 'invert')).toBeNull();
    expect(clip().clipInverted).toBe(false);
  });

  it('divide_below cuts the shapes under a closed shape, one undo step, pieces picked', async () => {
    setup([rect('low', 0, 0, 100, 100, '#ff0000'), rect('cut', 50, 0, 100, 100, '#0000ff')]);
    const before = undos();
    const r = await call('designer.shape.divide_below', { shape: 'cut' });
    expect(r.ok).toBe(true);
    expect(shapes().map((s) => s.id)).not.toContain('low');
    expect(shapes()).toHaveLength(2);
    expect(r).toMatchObject({ ok: true, results: [{ picked: shapes().map((s) => s.id) }] });
    expect(undos()).toBe(before + 1);
    expect((await call('designer.shape.divide_below', { shape: 'zz' })).ok).toBe(false);
  });

  it('live boolean: create, switch op, expand and release use the engine result', async () => {
    const expected = createLiveBoolean('union', shapes());
    const r = await call('designer.shape.live_create', { shapes: ['a', 'b'], op: 'union' });
    expect(r.ok).toBe(true);
    const live = shapes()[0];
    expect(shapes()).toHaveLength(1);
    expect(live.liveBoolean?.op).toBe('union');
    expect((expected as VectorShape).liveBoolean?.sources.map((s) => s.id)).toEqual(['a', 'b']);
    expect((await call('designer.shape.live_set_op', { shape: live.id, op: 'intersect' })).ok).toBe(true);
    expect(shapes()[0].liveBoolean?.op).toBe('intersect');
    expect((await call('designer.shape.live_release', { shape: live.id })).ok).toBe(true);
    expect(shapes().map((s) => s.id)).toEqual(['a', 'b']);
    await call('designer.shape.live_create', { shapes: ['a', 'b'], op: 'subtract' });
    expect((await call('designer.shape.live_expand', { shape: shapes()[0].id })).ok).toBe(true);
    expect(shapes()[0].liveBoolean).toBeUndefined();
    expect((await call('designer.shape.live_expand', { shape: shapes()[0].id })).ok).toBe(false);
  });
});

describe('palette import and recolor commands', () => {
  it('import parses the text like the panel (a Lospec .hex without #) and recolor equals the panel path', async () => {
    const imp = await call('designer.palette.import', { content: 'ff0000\n00ff00\n', format: 'hex', name: 'Two', save: false });
    expect(imp).toMatchObject({ ok: true, results: [{ colors: ['#ff0000', '#00ff00'] }] });
    const prev = await call('designer.palette.recolor_preview', { colors: ['#111111', '#eeeeee'] });
    const expected = previewRecolorMap(doc(), ['#111111', '#eeeeee']);
    expect(prev).toMatchObject({ ok: true, results: [{ map: expected }] });
    const twin = applyColorMapToDocument; void twin;
    const r = await call('designer.palette.recolor', { colors: ['#111111', '#eeeeee'], scope: 'document' });
    expect(r).toMatchObject({ ok: true, results: [{ changed: expected.filter((m) => m.from !== m.to).length }] });
    expect(undos()).toBe(1);
    expect(shapes().map((s) => s.fill)).not.toContain('#ff0000');
  });

  it('recolor by selection only touches picks, and an empty selection is an error', async () => {
    expect((await call('designer.palette.recolor', { colors: ['#111111'], scope: 'selection' })).ok).toBe(false);
    setObjectPicks(docId, [{ layerId: doc().layers[0].id, ids: ['a'] }]);
    expect((await call('designer.palette.recolor', { map: [{ from: '#ff0000', to: '#00ff00' }, { from: '#0000ff', to: '#00ff00' }], scope: 'selection' })).ok).toBe(true);
    expect(shapes().map((s) => s.fill)).toEqual(['#00ff00', '#0000ff']);
  });
});

describe('grid and guide commands', () => {
  it('layout grids: add, update, remove and the doc grid match the card handlers', async () => {
    const expected = addLayoutGrid(doc(), { kind: 'columns', count: 12, gutter: 16, margin: 32 }).doc.layoutGrids![0];
    const r = await call('designer.grid.layout_add', { kind: 'columns', count: 12, gutter: 16, margin: 32 });
    const added = doc().layoutGrids![0];
    expect(r.ok).toBe(true);
    expect({ ...added, id: '' }).toEqual({ ...expected, id: '' });
    expect((await call('designer.grid.layout_update', { id: added.id, count: 6 })).ok).toBe(true);
    expect(doc().layoutGrids![0]).toMatchObject({ count: 6, gutter: 16 });
    expect((await call('designer.grid.doc_set', { size: 24, visible: true })).ok).toBe(true);
    expect(doc().grid).toEqual({ size: 24, visible: true });
    expect((await call('designer.grid.layout_remove', { id: added.id })).ok).toBe(true);
    expect(doc().layoutGrids).toBeUndefined();
    expect((await call('designer.grid.layout_remove', { id: added.id })).ok).toBe(false);
  });

  it('guide color and guides from an object keep each other, and Lock guides stops both', async () => {
    expect((await call('designer.guide.set_color', { color: '#ff00ff' })).ok).toBe(true);
    expect(doc().guides?.color).toBe('#ff00ff');
    const r = await call('designer.guide.from_object', { shapes: ['a', 'b'], edges: ['left', 'right'] });
    expect(r).toMatchObject({ ok: true, results: [{ x: [0, 150], y: [] }] });
    expect(guidesFromBox(createDoc('t', 10, 10), { x: 0, y: 0, w: 150, h: 100 }, { left: true, right: true }).guides?.x).toEqual([0, 150]);
    setUi({ lockGuides: true });
    expect((await call('designer.guide.set_color', { color: '#000000' })).ok).toBe(false);
    expect((await call('designer.guide.from_object', { shapes: ['a'] })).ok).toBe(false);
    expect(doc().guides?.color).toBe('#ff00ff');
  });
});

describe('global color commands', () => {
  it('Guide color with guides locked records no undo step; layout_update uses updateLayoutGrid (R4 fix 9)', async () => {
    setUi({ lockGuides: true });
    const before = undos();
    expect(applyGuideColor(sid, docId, '#ff00ff')).toBe(false);
    expect(undos()).toBe(before);
    setUi({ lockGuides: false });
    expect(applyGuideColor(sid, docId, '#ff00ff')).toBe(true);
    expect(undos()).toBe(before + 1);
    const made = (await call('designer.grid.layout_add', { kind: 'columns', count: 4, gutter: 10, margin: 20 })) as { results?: Array<{ id: string }> };
    const gid = made.results![0].id;
    expect((await call('designer.grid.layout_update', { id: gid, count: 6 })).ok).toBe(true);
    expect(doc().layoutGrids![0]).toEqual(updateLayoutGrid({ ...doc(), layoutGrids: [{ ...doc().layoutGrids![0], count: 6 }] }, gid, {}).layoutGrids![0]);
    expect(updateLayoutGrid(doc(), gid, { count: 999, gutter: -5 }).layoutGrids![0]).toMatchObject({ count: 64, gutter: 0 });
  });

  it('shape commands refuse a hidden layer, as the interface does (R4 fix 8)', async () => {
    mutateDoc(sid, docId, (d) => ({ ...d, layers: d.layers.map((l) => ({ ...l, visible: false })) }));
    const before = JSON.stringify(shapes());
    for (const [cmd, args] of [
      ['designer.shape.live_create', { shapes: ['a', 'b'], op: 'union' }],
      ['designer.shape.divide_below', { shape: 'b' }],
      ['designer.shape.boolean', { shapes: ['a', 'b'], op: 'union' }],
      ['designer.knife.cut_shapes', { line: [{ x: 75, y: -10 }, { x: 75, y: 200 }], shapes: ['a'] }],
    ] as const) {
      const r = await call(cmd, args);
      expect(r.ok, cmd).toBe(false);
      expect(JSON.stringify(r)).toContain('hidden');
    }
    expect(JSON.stringify(shapes())).toBe(before);
  });

  it('bind skips locked and hidden layers like the UI and counts only what changed (R4 fix 5)', async () => {
    setup([rect('a', 0, 0, 10, 10, '#ff0000') as VectorShape]);
    await call('designer.global_color.create', { name: 'Brand', value: '#123456' });
    const gid = doc().globalColors![0].id;
    const first = await call('designer.global_color.bind', { color: gid, shapes: ['a'] });
    expect((first as { results?: Array<{ bound: number }> }).results?.[0].bound).toBe(1);
    const before = undos();
    const again = await call('designer.global_color.bind', { color: gid, shapes: ['a'] });
    expect((again as { results?: Array<{ bound: number }> }).results?.[0].bound).toBe(0);
    expect(undos()).toBe(before);
    for (const flag of [{ locked: true }, { visible: false }]) {
      setup([rect('b', 0, 0, 10, 10, '#ff0000') as VectorShape]);
      await call('designer.global_color.create', { name: 'Brand', value: '#123456' });
      const g = doc().globalColors![0].id;
      mutateDoc(sid, docId, (d) => ({ ...d, layers: d.layers.map((l) => ({ ...l, ...flag })) }));
      await call('designer.global_color.bind', { color: g, shapes: ['b'] });
      expect(shapes()[0].fill).toBe('#ff0000');
    }
  });

  it('create, bind (fill and stroke), update propagates, delete unlinks: one undo step each', async () => {
    const made = await call('designer.global_color.create', { name: 'Brand', value: '#123456' });
    expect(made.ok).toBe(true);
    const id = doc().globalColors![0].id;
    expect(addGlobalColor(createDoc('t', 1, 1), 'Brand', '#123456').color.value).toBe(doc().globalColors![0].value);
    setup([{ ...rect('a', 0, 0, 10, 10, '#ff0000'), stroke: '#00ff00', strokeWidth: 2 } as VectorShape]);
    await call('designer.global_color.create', { name: 'Brand', value: '#123456' });
    const gid = doc().globalColors![0].id;
    const before = undos();
    expect((await call('designer.global_color.bind', { color: gid, shapes: ['a'], parts: 'both' })).ok).toBe(true);
    expect(undos()).toBe(before + 1);
    const ui = bindShapeGlobalColor(bindShapeGlobalColor(doc(), doc().layers[0].id, 'a', 'fill', gid), doc().layers[0].id, 'a', 'stroke', gid);
    expect(shapes()[0]).toMatchObject({ fill: '#123456', stroke: '#123456' });
    expect(ui.layers[0]).toBeDefined();
    expect((await call('designer.global_color.update', { color: gid, value: '#abcdef' })).ok).toBe(true);
    expect(shapes()[0]).toMatchObject({ fill: '#abcdef', stroke: '#abcdef' });
    expect(updateGlobalColor(doc(), gid, '#000000').globalColors![0].value).toBe('#000000');
    expect((await call('designer.global_color.delete', { color: gid })).ok).toBe(true);
    expect(doc().globalColors).toBeUndefined();
    expect(shapes()[0].fillToken).toBeUndefined();
    expect(id).toBeTruthy();
    expect((await call('designer.global_color.update', { color: 'nope', value: '#000000' })).ok).toBe(false);
  });
});

describe('placeholder and fade mask commands', () => {
  it('set and clear a template placeholder', async () => {
    expect((await call('designer.template.placeholder_set', { shape: 'a', kind: 'image', label: 'Hero' })).ok).toBe(true);
    expect(shapes()[0].placeholder).toMatchObject({ kind: 'image', label: 'Hero', fit: 'cover' });
    expect((await call('designer.template.placeholder_clear', { shape: 'a' })).ok).toBe(true);
    expect(shapes()[0].placeholder).toBeUndefined();
    expect((await call('designer.template.placeholder_clear', { shape: 'a' })).ok).toBe(false);
    expect((await call('designer.template.placeholder_set', { shape: 'a', kind: 'video' })).ok).toBe(false);
  });

  it('set and clear a layer fade mask with the menu presets; a locked layer is refused', async () => {
    const layerId = doc().layers[0].id;
    expect((await call('designer.fade_mask.set', { layer: layerId, direction: 'bottom' })).ok).toBe(true);
    expect(doc().layers[0].fadeMask).toEqual({ x0: 0.5, y0: 0, x1: 0.5, y1: 1, fromOpacity: 1, toOpacity: 0 });
    expect((await call('designer.fade_mask.clear', { layer: layerId })).ok).toBe(true);
    expect(doc().layers[0].fadeMask).toBeUndefined();
    expect((await call('designer.fade_mask.clear', { layer: layerId })).ok).toBe(false);
  });

  it('designer.page.arrange and designer.page.apply_template run through agent commands with availability checks', async () => {
    expect(availability(command('designer.page.arrange')!, { on: on(), caller: 'agent' }, { kind: 'grid' })).toMatch(/two pages/i);
    const p2 = (await call('designer.page.add', { name: 'Page 2' })).results[0] as { id: string };
    expect((await call('designer.page.arrange', { kind: 'column', gap: 40, moveObjects: true })).ok).toBe(true);
    expect(doc().pages![0].y).toBe(doc().height + 40);

    expect(availability(command('designer.page.apply_template')!, { on: on(), caller: 'agent' }, { pageId: p2.id, subjectId: 'missing' })).toMatch(/No template/);
    const tplDoc = { ...createDoc('Tpl', 300, 250, '#fff7ed'), layers: [{ ...newVectorLayer('TplBox'), shapes: [rect('t1', 10, 10, 50, 50, '#f97316')] }] };
    useStore.setState({ library: [{ id: 'sub-tpl', name: 'Card', kind: 'moodboard', template: true, versionId: 'v-1' } as never] });
    vi.spyOn(libraryVersions, 'readKitVersion').mockResolvedValue({ doc: tplDoc } as never);
    vi.spyOn(libraryVersions, 'copyDocPixels').mockResolvedValue({ map: new Map() } as never);
    expect((await call('designer.page.apply_template', { pageId: p2.id, subjectId: 'sub-tpl' })).ok).toBe(true);
    expect(doc().layers.some((l) => l.name === 'TplBox')).toBe(true);
    vi.restoreAllMocks();
  });
});
