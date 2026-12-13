import { beforeEach, describe, expect, it } from 'vitest';
import { resetStore } from './library-groups-fixtures';
import { addDoc } from '../src/engine/design/actions';
import { createDoc } from '../src/engine/design/doc';
import { saveGuideSet } from '../src/engine/design/guideTemplates';
import { installBrandStarts } from '../src/engine/design/tokenBind';
import { saveDocAsTemplate } from '../src/engine/libraryTemplate';
import { createItem, saveItem } from '../src/engine/libraryVersions';
import type { Subject } from '../src/engine/types';
import { useStore } from '../src/store/store';

/* Copying a Library entry keeps its palette / template flag, written and read back (the state reloaded from what is persisted). */
let sid: string;
beforeEach(() => { sid = resetStore().id; useStore.setState((st) => ({ composer: { ...st.composer, kitId: undefined } })); });

const reload = () => {
  const saved = JSON.parse(JSON.stringify({ library: useStore.getState().library })) as { library: Subject[] };
  useStore.setState({ library: saved.library });
};
const entry = (id: string) => useStore.getState().library.find((s) => s.id === id)!;
const copyOf = (id: string) => saveItem({ subjectId: id, mode: 'copy', space: 'library', by: 'user' });

describe('Library copy keeps palette and template', () => {
  it('a document template: flagged when saved, and its copy is a template after a reload', async () => {
    const doc = createDoc('Poster', 200, 100);
    addDoc(sid, doc);
    const t = await saveDocAsTemplate(sid, doc.id, 'Poster start');
    expect(t.template).toBe(true);
    const copy = await copyOf(t.id);
    reload();
    expect(entry(copy.id).template).toBe(true);
    expect(entry(copy.id).copiedFrom).toBe(t.id);
  });

  it('a guide template: its copy stays a guide template after a reload', async () => {
    expect(await saveGuideSet(sid, { width: 1000, height: 1000, guides: { x: [500], y: [] } }, 'Half')).toBe(true);
    const t = useStore.getState().library.find((s) => s.name === 'Half')!;
    expect(t.template).toBe('guides');
    const copy = await copyOf(t.id);
    reload();
    expect(entry(copy.id).template).toBe('guides');
  });

  it('a palette: its copy is still a palette after a reload and is not picked as the brand', async () => {
    const { subject } = await createItem({ name: 'Sunset', kind: 'design-system', space: 'designer', by: 'user', tokens: { c1: { type: 'color', value: '#ff8800' } }, draft: false, open: false, palette: true });
    const stop = installBrandStarts();
    try {
      const copy = await copyOf(subject.id);
      expect(useStore.getState().composer.kitId).toBeUndefined();
      reload();
      expect(entry(copy.id).palette).toBe(true);
    } finally { stop(); }
  });
});
