// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createDoc, newTextLayer } from '../src/engine/design/doc';
import { addDoc, getDoc, setDocMeta, undoDoc } from '../src/engine/design/actions';
import { addPageAction, setPagePropsAction } from '../src/engine/design/pageOps';
import { pageNumbersOf, pagesOf, sanitizePages } from '../src/engine/design/pages';
import { extractDocumentOutline, extractDocumentOutlineTree } from '../src/engine/design/richText';
import { buildPdfOutlines } from '../src/engine/color/pdfInteractive';
import { PdfWriter } from '../src/engine/color/pdfx4Objects';
import { run } from '../src/engine/commands/run';
import '../src/engine/commands/index';
import { useStore } from '../src/store/store';
import { EmbeddedFileMenu } from '../src/components/studio/EmbeddedFileMenu';
import { OutlinePanel } from '../src/components/designer/OutlinePanel';
import { PagePropsForm } from '../src/components/designer/PagePropsForm';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;

function mount(node: React.ReactNode): HTMLDivElement {
  if (!host) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  act(() => { root!.render(node); });
  return host;
}

function unmount() {
  if (root) { act(() => { root!.unmount(); }); root = null; }
  if (host) { host.remove(); host = null; }
}

function freshSession(): string {
  const sid = useStore.getState().activeSessionId;
  useStore.setState((s) => ({
    sessions: {
      ...s.sessions,
      [sid]: { ...s.sessions[sid], docs: [], activeDocId: null },
    },
  }));
  return sid;
}

describe('Doc/page semantic properties, Outline hierarchy, PDF bookmarks/meta & embedded rename', () => {
  afterEach(() => {
    unmount();
  });

  it('sets and undoes doc metadata and page semantic properties via actions and agent commands', async () => {
    const sid = freshSession();
    const doc = createDoc('Annual Report', 800, 600);
    addDoc(sid, doc);
    const p2 = addPageAction(sid, doc.id, { name: 'Intro', role: 'section' })!;
    expect(p2.role).toBe('section');

    const metaRes = await run({
      cmd: 'designer.doc.set_meta',
      args: { subtitle: 'Q4 Summary', author: 'Studio Team', subject: 'Financials', language: 'es' },
      on: { session: sid, doc: doc.id },
    }, { caller: 'agent' });
    expect(metaRes.ok).toBe(true);
    expect(getDoc(sid, doc.id)?.meta).toEqual({
      subtitle: 'Q4 Summary',
      author: 'Studio Team',
      subject: 'Financials',
      language: 'es',
    });

    const p1Res = await run({
      cmd: 'designer.page.set_props',
      args: { pageId: 'page-1', name: 'Cover Page', role: 'cover', excludeFromNumbering: true, excludeFromOutline: false },
      on: { session: sid, doc: doc.id },
    }, { caller: 'agent' });
    expect(p1Res.ok).toBe(true);

    const pages = pagesOf(getDoc(sid, doc.id)!);
    expect(pages[0]).toMatchObject({ id: 'page-1', name: 'Cover Page', role: 'cover', excludeFromNumbering: true });
    expect(pageNumbersOf(pages).get('page-1')).toBeNull();
    expect(pageNumbersOf(pages).get(p2.id)).toBe(1);

    // Undo restores previous page 1 state
    undoDoc(sid, doc.id);
    expect(pagesOf(getDoc(sid, doc.id)!)[0].role).toBeUndefined();

    // Clearing doc meta fields with null removes doc.meta cleanly
    setDocMeta(sid, doc.id, { subtitle: null, author: null, subject: null, language: null });
    expect(getDoc(sid, doc.id)?.meta).toBeUndefined();
  });

  it('excludes pages marked excludeFromOutline from Outline tree, flat headings, and PDF bookmarks', () => {
    const sid = freshSession();
    const doc = createDoc('Book', 800, 600);
    addDoc(sid, doc);
    const p2 = addPageAction(sid, doc.id, { name: 'Chapter 1', role: 'body' })!;
    setPagePropsAction(sid, doc.id, 'page-1', { name: 'Cover', role: 'cover', excludeFromOutline: true, excludeFromNumbering: true });

    const cur = getDoc(sid, doc.id)!;
    const hCover = newTextLayer('CoverH', 'Cover Heading', { x: 40, y: 40, width: 300 }, { headingLevel: 1 });
    const hCh1 = newTextLayer('Ch1H', 'Getting Started', { x: p2.x + 40, y: 80, width: 300 }, { headingLevel: 1 });
    const updated = { ...cur, layers: [hCover, hCh1] };

    expect(extractDocumentOutline(updated).map((e) => e.title)).toEqual(['Getting Started']);
    const tree = extractDocumentOutlineTree(updated);
    expect(tree).toHaveLength(1);
    expect(tree[0]).toMatchObject({ pageId: p2.id, pageName: 'Chapter 1', role: 'body', pageNumber: 1 });
    expect(tree[0].headings.map((h) => h.title)).toEqual(['Getting Started']);

    const writer = new PdfWriter();
    const p1Obj = writer.alloc();
    const p2Obj = writer.alloc();
    const allPages = pagesOf(updated);
    const outlinesId = buildPdfOutlines(writer, updated, [
      { page: allPages[0], pageObjId: p1Obj, marginPt: 0, scalePt: 0.75 },
      { page: allPages[1], pageObjId: p2Obj, marginPt: 0, scalePt: 0.75 },
    ]);
    expect(outlinesId).toBeTruthy();
    const xmpId = writer.addXmpMetadata('Book', '2026-12-25T00:00:00Z', { author: 'Ada', subject: 'Guide', language: 'en' });
    writer.setObj(p1Obj, '<< /Type /Page >>');
    writer.setObj(p2Obj, '<< /Type /Page >>');
    const catalogId = writer.addObj(`<< /Type /Catalog /Outlines ${outlinesId} 0 R /Metadata ${xmpId} 0 R >>`);
    const infoId = writer.addObj('<< /Title (Book) /Author (Ada) /Subject (Guide) >>');
    const pdfText = new TextDecoder('latin1').decode(writer.finish(catalogId, infoId, '0'.repeat(64)));

    expect(pdfText).toContain('/Title (Chapter 1)');
    expect(pdfText).toContain('/Title (Getting Started)');
    expect(pdfText).not.toContain('/Title (Cover Heading)');
    expect(pdfText).toContain('<dc:creator><rdf:Seq><rdf:li>Ada</rdf:li></rdf:Seq></dc:creator>');
    expect(pdfText).toContain('<dc:description><rdf:Alt><rdf:li xml:lang="x-default">Guide</rdf:li><rdf:li xml:lang="en">Guide</rdf:li></rdf:Alt></dc:description>');
    expect(pdfText).toContain('<dc:language><rdf:Bag><rdf:li>en</rdf:li></rdf:Bag></dc:language>');
  });

  it('sanitizes invalid page roles/booleans and prevents XMP XML attribute injection', () => {
    const doc = createDoc('Adversarial', 800, 600);
    const dirty = {
      ...doc,
      page1: { name: 'P1', role: 'invalid-role' as never, excludeFromOutline: 'yes' as never },
      pages: [
        { id: 'pg_2', name: 'P2', x: 820, y: 0, width: 800, height: 600, background: null, role: 'bogus' as never, excludeFromNumbering: 1 as never },
      ],
    };
    const cleaned = sanitizePages(dirty);
    expect(cleaned.page1?.role).toBeUndefined();
    expect(cleaned.page1?.excludeFromOutline).toBeUndefined();
    expect(cleaned.pages?.[0].role).toBeUndefined();
    expect(cleaned.pages?.[0].excludeFromNumbering).toBeUndefined();

    const writer = new PdfWriter();
    const xmpId = writer.addXmpMetadata('Title "quoted"', '2026-12-25T00:00:00Z', {
      author: 'A & "B"',
      subject: "Sub'ject",
      language: 'en" foo="bar',
    });
    const catalogId = writer.addObj(`<< /Type /Catalog /Metadata ${xmpId} 0 R >>`);
    const infoId = writer.addObj('<< /Title (T) >>');
    const text = new TextDecoder('latin1').decode(writer.finish(catalogId, infoId, '0'.repeat(64)));
    expect(text).toContain('Title &quot;quoted&quot;');
    expect(text).toContain('A &amp; &quot;B&quot;');
    expect(text).toContain('Sub&apos;ject');
    expect(text).not.toContain('foo="bar');
    expect(text).not.toContain('<dc:language>');
  });

  it('renders OutlinePanel with document metadata, page roles, and headings; edits page props via PagePropsForm', () => {
    const sid = freshSession();
    const doc = createDoc('Handbook', 800, 600);
    addDoc(sid, doc);
    setDocMeta(sid, doc.id, { subtitle: 'Field Guide', author: 'OGS' });
    setPagePropsAction(sid, doc.id, 'page-1', { name: 'Title Page', role: 'cover', excludeFromNumbering: true });
    const p2 = addPageAction(sid, doc.id, { name: 'Basics', role: 'section' })!;
    const current = getDoc(sid, doc.id)!;
    const withH = {
      ...current,
      layers: [newTextLayer('H1', 'First Steps', { x: p2.x + 40, y: 60, width: 300 }, { headingLevel: 1 })],
    };

    const el = mount(<OutlinePanel sessionId={sid} doc={withH} />);
    expect(el.textContent).toContain('Field Guide · OGS');
    expect(el.textContent).toContain('Title Page');
    expect(el.textContent).toContain('Cover');
    expect(el.textContent).toContain('Basics');
    expect(el.textContent).toContain('First Steps');

    const el2 = mount(<PagePropsForm sessionId={sid} doc={current} page={pagesOf(current)[0]} />);
    const select = el2.querySelector<HTMLSelectElement>('select[aria-label="Page role"]')!;
    expect(select.value).toBe('cover');
    act(() => {
      select.value = 'appendix';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(pagesOf(getDoc(sid, doc.id)!)[0].role).toBe('appendix');
  });

  it('allows inline renaming of the design in EmbeddedFileMenu', () => {
    const sid = freshSession();
    const doc = createDoc('Draft 1', 800, 600);
    addDoc(sid, doc);

    const el = mount(<EmbeddedFileMenu sessionId={sid} docs={[doc]} doc={doc} />);
    const btn = el.querySelector<HTMLButtonElement>('button[aria-label="Rename Draft 1"]')!;
    act(() => { btn.click(); });
    const input = el.querySelector<HTMLInputElement>('input[aria-label="Design name"]')!;
    expect(input).toBeTruthy();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      input.focus();
      setter.call(input, 'Final Poster');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => {
      input.blur();
    });

    expect(getDoc(sid, doc.id)?.name).toBe('Final Poster');
  });
});
