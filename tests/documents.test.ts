import { beforeEach, describe, expect, it, vi } from 'vitest';
import 'fake-indexeddb/auto';
import { zipSync, strToU8 } from 'fflate';
import { createSession, useStore } from '../src/store/store';
import { createProject, deleteProject, computeProjectSummaries } from '../src/store/projects';
import { assignDocumentsToProject, deleteDocument } from '../src/store/documents';
import {
  createTextDocument,
  detectDocumentFormat,
  docById,
  docLine,
  isDocumentFile,
  saveTextDocumentContent,
  storeDocuments,
} from '../src/engine/documentFiles';
import { openDocumentInDesigner, parseTextBlocks } from '../src/engine/design/importDocument';
import { attachmentLines } from '../src/engine/agent/attachments';

function resetStore() {
  const s = createSession('Doc Session');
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

describe('documents (.md, .txt, .docx, .pdf, .svg)', () => {
  beforeEach(async () => {
    // Persist rehydrates when the writer lock is granted; resetting earlier lets that restore wipe the project mid-test.
    await vi.waitFor(() => expect(useStore.getState().hydrated).toBe(true));
    resetStore();
  });

  it('detects supported document formats accurately', () => {
    expect(detectDocumentFormat({ name: 'brief.md' })).toBe('md');
    expect(detectDocumentFormat({ name: 'notes.txt' })).toBe('txt');
    expect(detectDocumentFormat({ name: 'spec.docx' })).toBe('docx');
    expect(detectDocumentFormat({ name: 'deck.pdf' })).toBe('pdf');
    expect(detectDocumentFormat({ name: 'logo.svg' })).toBe('svg');
    expect(detectDocumentFormat({ name: 'archive.zip' })).toBeNull();
    expect(isDocumentFile({ name: 'brief.md' })).toBe(true);
    expect(isDocumentFile({ name: 'deck.pdf' })).toBe(true);
    expect(isDocumentFile({ name: 'logo.svg' })).toBe(false); // SVG keeps its image/vector pipeline in chat
  });

  it('creates, edits, assigns, summarizes and preserves documents when a project is deleted', async () => {
    const p = createProject({ name: 'Docs Project', color: '#3b82f6' });
    const doc = await createTextDocument({
      name: 'Brand Brief',
      format: 'md',
      text: '# Brand Brief\n\n- Primary tone: calm\n- Accent: blue',
      projectId: p.id,
    });
    expect(doc.name).toBe('Brand Brief.md');
    expect(docById(doc.id)?.projectId).toBe(p.id);

    await saveTextDocumentContent(doc.id, '# Updated Brief\n\nReady for launch.');
    expect(docById(doc.id)?.text).toContain('Updated Brief');

    const st = useStore.getState();
    const sum = computeProjectSummaries(st.projects, st.sessions, st.assets, st.library, st.documents).get(p.id)!;
    expect(sum.totalCount).toBe(1);
    expect(sum.kindBadges).toContain('MD');

    deleteProject(p.id);
    expect(docById(doc.id)).toBeDefined();
    expect(docById(doc.id)?.projectId).toBeUndefined();

    const p2 = createProject({ name: 'Next' });
    assignDocumentsToProject([doc.id], p2.id);
    expect(docById(doc.id)?.projectId).toBe(p2.id);

    deleteDocument(doc.id);
    expect(docById(doc.id)).toBeUndefined();
  });

  it('exposes attached documents in agent chat context lines', async () => {
    const sid = resetStore();
    const doc = await createTextDocument({
      name: 'copy.txt',
      format: 'txt',
      text: 'Launch headline: Design at the speed of thought.',
    });
    expect(docLine(doc)).toContain('Launch headline');
    const lines = attachmentLines([doc.id], useStore.getState().sessions[sid]);
    expect(lines.some((l) => l.includes('documents attached by the user') && l.includes('copy.txt'))).toBe(true);
  });

  it('opens a multi-page Markdown document in Designer as native Pages with rich text layers', async () => {
    const sid = resetStore();
    const longMd = [
      '# Campaign Strategy',
      '## Goals',
      '- Ship clean visuals',
      '1. Keep pages structured',
      ...Array.from({ length: 35 }, (_, i) => `Paragraph ${i + 1}: ${'Lorem ipsum dolor sit amet consectetur adipiscing elit. '.repeat(3)}`),
    ].join('\n\n');

    const blocks = parseTextBlocks(longMd);
    expect(blocks[0].style.headingLevel).toBe(1);
    expect(blocks[1].style.headingLevel).toBe(2);
    expect(blocks[2].style.listStyle).toBe('bullet');
    expect(blocks[3].style.listStyle).toBe('number');

    const doc = await createTextDocument({ name: 'Strategy', format: 'md', text: longMd });
    await openDocumentInDesigner(sid, doc);

    const st = useStore.getState();
    const design = st.sessions[sid].docs.at(-1)!;
    expect(design).toBeDefined();
    expect(design.name).toBe('Strategy');
    expect((design.pages?.length ?? 0)).toBeGreaterThan(1);
    expect(design.layers.length).toBe(blocks.length);
    expect(st.ui.workspace).toBe('designer');
  });

  it('opens a DOCX larger than 8 KB in Designer without truncating text past the store excerpt', async () => {
    const sid = resetStore();
    const tailMarker = 'TAIL_MARKER_BEYOND_8KB_VERIFIED';
    const bodyText = `${'Paragraph content for long DOCX specification. '.repeat(220)}${tailMarker}`;
    const docxBytes = zipSync({
      '[Content_Types].xml': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      ),
      '_rels/.rels': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      ),
      'word/document.xml': strToU8(
        `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${bodyText}</w:t></w:r></w:p></w:body></w:document>`,
      ),
    });
    const file = new File([docxBytes.slice()], 'long-spec.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });

    const [doc] = await storeDocuments([file]);
    expect(doc.text.length).toBe(8192);
    expect(doc.text).not.toContain(tailMarker);

    await openDocumentInDesigner(sid, doc);
    const design = useStore.getState().sessions[sid].docs.at(-1)!;
    const allLayerText = design.layers.map((l) => (l.type === 'text' ? l.text : '')).join('\n');
    expect(allLayerText).toContain(tailMarker);
  });
});
