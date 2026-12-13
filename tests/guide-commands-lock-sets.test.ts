import { beforeEach, describe, expect, it } from 'vitest';
import { resetStore } from './library-groups-fixtures';
import { run } from '../src/engine/commands';
import { addDoc, getDoc } from '../src/engine/design/actions';
import { createDoc } from '../src/engine/design/doc';
import { applyGuideSet, guideSetsOf, saveGuideSet } from '../src/engine/design/guideTemplates';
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
    expect(await applyGuideSet(sid, docId, 'Middle')).toBe(true);
    expect(guides()).toEqual({ x: [1000], y: [500] });
  });
});
