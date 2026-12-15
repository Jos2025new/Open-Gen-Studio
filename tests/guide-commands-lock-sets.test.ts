import { beforeEach, describe, expect, it } from 'vitest';
import { resetStore } from './library-groups-fixtures';
import { run } from '../src/engine/commands';
import { addDoc, getDoc } from '../src/engine/design/actions';
import { createDoc } from '../src/engine/design/doc';
import { applyGuideSet, guideSetsOf, saveGuideSet } from '../src/engine/design/guideTemplates';
import { clearGuides, removeGuide } from '../src/engine/design/guides';
import { setUi, useStore } from '../src/store/store';

/* Guide commands: Lock guides is respected; guide templates scale to the page and are named by id. */
let sid: string, docId: string;
beforeEach(() => {
  sid = resetStore().id;
  const doc = { ...createDoc('G', 2000, 1000), guides: { x: [100, 200], y: [50] } };
  addDoc(sid, doc);
  docId = doc.id;
  setUi({ lockGuides: false });
});
const cmd = (name: string, args: Record<string, unknown> = {}) => run({ cmd: name, on: { session: sid, doc: docId }, args }, { caller: 'agent' });
const guides = () => getDoc(sid, docId)!.guides;
const errorOf = (r: Awaited<ReturnType<typeof run>>) => (r.ok ? '' : r.error.message);

describe('Lock guides stops the guide commands that remove or replace guides', () => {
  it('remove, clear and apply_set fail with a clear error and change nothing', async () => {
    expect((await cmd('designer.guide.save_set', { name: 'Two' })).ok).toBe(true);
    setUi({ lockGuides: true });
    for (const [name, args] of [['designer.guide.remove', { axis: 'x', index: 0 }], ['designer.guide.clear', {}], ['designer.guide.apply_set', { name: 'Two' }]] as const) {
      const r = await cmd(name, args);
      expect(r.ok, name).toBe(false);
      expect(errorOf(r)).toMatch(/Guides are locked/);
    }
    expect(guides()).toEqual({ x: [100, 200], y: [50] });
    setUi({ lockGuides: false });
    expect((await cmd('designer.guide.remove', { axis: 'x', index: 0 })).ok).toBe(true);
    expect(guides()!.x).toEqual([200]);
    expect(useStore.getState().ui.lockGuides).toBe(false);
  });
});

describe('guide templates scale to the page', () => {
  it('saved on 1000×1000 with guides at 500, applied to 2000×1000: x 1000, y 500', async () => {
    expect(await saveGuideSet(sid, { width: 1000, height: 1000, guides: { x: [500], y: [500] } }, 'Middle')).toBe(true);
    const id = guideSetsOf().find((s) => s.name === 'Middle')!.id;
    expect(await applyGuideSet(sid, docId, id)).toBe(true);
    expect(guides()).toEqual({ x: [1000], y: [500] });
  });
});

describe('guide templates are named by id', () => {
  it('list_sets gives ids; apply/remove take the id, or a name only when one set has it', async () => {
    expect((await cmd('designer.guide.save_set', { name: 'Grid' })).ok).toBe(true);
    // Saving the same name again (one match) versions that entry instead of adding one.
    expect((await cmd('designer.guide.save_set', { name: 'Grid' })).ok).toBe(true);
    expect(guideSetsOf()).toHaveLength(1);
    // A second set with the same name (an entry renamed or copied in the Library).
    const first = guideSetsOf()[0];
    await saveGuideSet(sid, { width: 1000, height: 1000, guides: { x: [10], y: [] } }, 'Other');
    const second = guideSetsOf().find((s) => s.name === 'Other')!;
    useStore.setState((st) => ({ library: st.library.map((s) => (s.id === second.id ? { ...s, name: 'Grid' } : s)) }));
    const list = await cmd('designer.guide.list_sets');
    expect(list.ok && (list.results[0] as { sets: Array<{ id: string; name: string }> }).sets.map((s) => s.id).sort()).toEqual([first.id, second.id].sort());
    // With two matches, a name is refused and asks for the id; saving under that name makes a new set, it does not pick one.
    expect(errorOf(await cmd('designer.guide.apply_set', { name: 'Grid' }))).toMatch(/give its id/);
    expect(errorOf(await cmd('designer.guide.remove_set', { name: 'Grid' }))).toMatch(/give its id/);
    await saveGuideSet(sid, getDoc(sid, docId)!, 'Grid');
    expect(guideSetsOf().filter((s) => s.name === 'Grid')).toHaveLength(3);
    // By id it works.
    expect((await cmd('designer.guide.apply_set', { id: second.id })).ok).toBe(true);
    expect(guides()).toEqual({ x: [20], y: [] });
    expect((await cmd('designer.guide.remove_set', { id: second.id })).ok).toBe(true);
    expect(guideSetsOf().some((s) => s.id === second.id)).toBe(false);
    expect(errorOf(await cmd('designer.guide.apply_set', { id: 'nope' }))).toMatch(/No guide set with id/);
  });
});

describe('Lock guides in the shared engine functions every UI path uses', () => {
  it('clearGuides, removeGuide and applyGuideSet change nothing while locked', async () => {
    expect(await saveGuideSet(sid, { width: 1000, height: 1000, guides: { x: [500], y: [] } }, 'Half')).toBe(true);
    const id = guideSetsOf()[0].id;
    setUi({ lockGuides: true });
    clearGuides(sid, docId);
    removeGuide(sid, docId, 'x', 0);
    expect(await applyGuideSet(sid, docId, id)).toBe(false);
    expect(guides()).toEqual({ x: [100, 200], y: [50] });
    setUi({ lockGuides: false });
    clearGuides(sid, docId);
    expect(guides()).toBeUndefined();
  });
});
