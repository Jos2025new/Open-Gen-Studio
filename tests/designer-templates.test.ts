import { beforeEach, describe, expect, it } from 'vitest';
import { resetStore } from './library-kits-final-fixtures';
import { getDoc, newBlankDoc, sessionDocs, undoDoc } from '../src/engine/design/actions';
import { placeGuide } from '../src/engine/design/guides';
import { applyGuideSet, guideSetsOf, guidesOfSet, removeGuideSet, saveGuideSet } from '../src/engine/design/guideTemplates';
import { newDocFromTemplate, saveDocAsTemplate, templatesOf } from '../src/engine/libraryTemplate';
import { useStore } from '../src/store/store';

describe('document and guide templates', () => {
  let sid: string;
  beforeEach(() => { sid = resetStore().id; });

  it('a document saved as template starts a new, unlinked copy and leaves the template alone', async () => {
    const doc = newBlankDoc(sid, { label: 'P', width: 120, height: 80 });
    placeGuide(sid, doc.id, 'x', 40);
    const saved = await saveDocAsTemplate(sid, doc.id, 'My start');
    expect(templatesOf(useStore.getState().library).map((s) => s.id)).toEqual([saved.id]);
    expect(getDoc(sid, doc.id)!.library).toBeUndefined();
    const copy = await newDocFromTemplate(sid, saved.id);
    expect(copy.id).not.toBe(doc.id);
    expect(copy).toMatchObject({ width: 120, height: 80, name: 'My start', guides: { x: [40], y: [] } });
    expect(copy.library).toBeUndefined();
    expect(sessionDocs(sid)).toHaveLength(2);
    expect(useStore.getState().library.find((s) => s.id === saved.id)!.versionId).toBe(saved.versionId);
  });

  it('a guide template is a Library entry: saved, listed, applied in one undo step, replaced by name and removed', async () => {
    const a = newBlankDoc(sid, { label: 'A', width: 100, height: 100 }), b = newBlankDoc(sid, { label: 'B', width: 100, height: 100 });
    expect(await saveGuideSet(sid, getDoc(sid, a.id)!, 'Empty')).toBe(false);
    placeGuide(sid, a.id, 'x', 10); placeGuide(sid, a.id, 'y', 20);
    const docsBefore = sessionDocs(sid).length;
    expect(await saveGuideSet(sid, getDoc(sid, a.id)!, 'Thirds')).toBe(true);
    // The temporary document of the save is gone and the active document did not change; the entry is in the Library, not a document template.
    expect(sessionDocs(sid)).toHaveLength(docsBefore);
    const lib = useStore.getState().library, entry = lib.find((s) => s.name === 'Thirds')!;
    expect(entry).toMatchObject({ kind: 'moodboard', template: 'guides', description: '1 vertical, 1 horizontal guides' });
    expect(guideSetsOf(lib).map((s) => s.id)).toEqual([entry.id]);
    expect(templatesOf(lib)).toEqual([]);
    expect(useStore.getState().ui).not.toHaveProperty('guideSets');
    expect(await guidesOfSet('Thirds')).toMatchObject({ x: [10], y: [20] });
    expect(getDoc(sid, a.id)!.library).toBeUndefined();
    expect(await applyGuideSet(sid, b.id, 'Thirds')).toBe(true);
    expect(getDoc(sid, b.id)!.guides).toEqual({ x: [10], y: [20] });
    undoDoc(sid, b.id);
    expect(getDoc(sid, b.id)!.guides).toBeUndefined();
    placeGuide(sid, a.id, 'x', 50);
    expect(await saveGuideSet(sid, getDoc(sid, a.id)!, 'Thirds')).toBe(true);
    expect(guideSetsOf()).toHaveLength(1);
    expect(await guidesOfSet('Thirds')).toMatchObject({ x: [10, 50], y: [20] });
    await removeGuideSet('Thirds');
    expect(guideSetsOf()).toEqual([]);
    expect(useStore.getState().library.some((s) => s.id === entry.id)).toBe(false);
    expect(await applyGuideSet(sid, b.id, 'Thirds')).toBe(false);
  });
});
