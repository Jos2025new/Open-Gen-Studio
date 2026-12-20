import { beforeEach, describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import { createSession, setComposer, useStore } from '../src/store/store';
import { deleteDocument } from '../src/store/documents';
import { createTextDocument, docById, docLine, storeDocuments } from '../src/engine/documentFiles';
import { openDocumentInDesigner, parseTextBlocks } from '../src/engine/design/importDocument';

function resetStore() {
  const s = createSession('Adversarial');
  useStore.setState({
    sessions: { [s.id]: s },
    activeSessionId: s.id,
    assets: {},
    library: [],
    projects: {},
    documents: {},
    composer: { ...useStore.getState().composer, attachments: [] },
  });
  return s.id;
}

describe('documents adversarial edge cases', () => {
  beforeEach(() => {
    resetStore();
  });

  it('rejects unsupported extensions and oversized files (> 25 MB)', async () => {
    const badFile = new File(['hello'], 'malware.exe', { type: 'application/octet-stream' });
    await expect(storeDocuments([badFile])).rejects.toThrow(/not a supported document/i);

    const bigFile = new File(['x'], 'huge.txt', { type: 'text/plain' });
    Object.defineProperty(bigFile, 'size', { value: 26 * 1024 * 1024 });
    await expect(storeDocuments([bigFile])).rejects.toThrow(/larger than 25 MB/i);
  });

  it('truncates huge documents in agent chat context lines to protect token budget', async () => {
    const giant = 'A'.repeat(20_000);
    const doc = await createTextDocument({ name: 'giant.txt', format: 'txt', text: giant });
    const line = docLine(doc);
    expect(line).toContain('[truncated]');
    expect(line.length).toBeLessThan(7000);
  });

  it('handles empty/whitespace markdown, XSS strings, and cleans composer attachments on delete', async () => {
    const sid = resetStore();
    const emptyDoc = await createTextDocument({ name: '   ', format: 'md', text: '   \n\n  ' });
    expect(emptyDoc.name).toBe('Untitled note.md');
    expect(parseTextBlocks(emptyDoc.text).length).toBe(1);

    const xssDoc = await createTextDocument({
      name: '<script>alert(1)</script>',
      format: 'md',
      text: '# <img src=x onerror=alert(1)>\n\n- Safe **text**',
    });
    setComposer({ attachments: [xssDoc.id] });
    expect(useStore.getState().composer.attachments).toContain(xssDoc.id);

    await openDocumentInDesigner(sid, xssDoc);
    const design = useStore.getState().sessions[sid].docs.at(-1)!;
    expect(design.layers.length).toBe(2);

    deleteDocument(xssDoc.id);
    expect(docById(xssDoc.id)).toBeUndefined();
    expect(useStore.getState().composer.attachments).not.toContain(xssDoc.id);
  });

  it('caps huge markdown in store excerpt (<= 8KB) and in Designer Pages (<= 20 pages)', async () => {
    const sid = resetStore();
    const hugeMd = Array.from({ length: 600 }, (_, i) => `Paragraph ${i + 1}: ${'Lorem ipsum dolor sit amet. '.repeat(4)}`).join('\n\n');
    const doc = await createTextDocument({ name: 'huge.md', format: 'md', text: hugeMd });
    expect(doc.text.length).toBeLessThanOrEqual(8192);

    await openDocumentInDesigner(sid, doc);
    const design = useStore.getState().sessions[sid].docs.at(-1)!;
    expect(design.pages!.length).toBeLessThanOrEqual(20);
  });
});
