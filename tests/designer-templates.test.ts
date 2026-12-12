import { beforeEach, describe, expect, it } from 'vitest';
import { resetStore } from './library-kits-final-fixtures';
import { getDoc, newBlankDoc, sessionDocs } from '../src/engine/design/actions';
import { applyGuideSet, guideSetsOf, placeGuide, removeGuideSet, saveGuideSet } from '../src/engine/design/guides';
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

  it('guide sets save by name, apply to another document and delete', () => {
    const a = newBlankDoc(sid, { label: 'A', width: 100, height: 100 }), b = newBlankDoc(sid, { label: 'B', width: 100, height: 100 });
    expect(saveGuideSet(getDoc(sid, a.id)!, 'Empty')).toBe(false);
    placeGuide(sid, a.id, 'x', 10); placeGuide(sid, a.id, 'y', 20);
    expect(saveGuideSet(getDoc(sid, a.id)!, 'Thirds')).toBe(true);
    expect(applyGuideSet(sid, b.id, 'Thirds')).toBe(true);
    expect(getDoc(sid, b.id)!.guides).toEqual({ x: [10], y: [20] });
    removeGuideSet('Thirds');
    expect(guideSetsOf()).toEqual([]);
  });
});
