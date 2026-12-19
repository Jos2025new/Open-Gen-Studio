import { describe, expect, it } from 'vitest';
import {
  applyAutoMarkdown,
  clampIndent,
  clearTextFormattingPatch,
  extractDocumentOutline,
  headingPatch,
  indentSelectedLines,
  listPrefixFor,
  normalizeHref,
  toggleChecklistAtPoint,
} from '../src/engine/design/richText';
import { createDoc, newTextLayer } from '../src/engine/design/doc';
import { buildPageLinkAnnots, buildPdfOutlines } from '../src/engine/color/pdfInteractive';
import { PdfWriter } from '../src/engine/color/pdfx4Objects';

describe('Rich Text: Auto-Markdown, Headings, Lists, Indent & Links', () => {
  it('converts heading prefixes # .. ### into semantic headingLevel + size/weight', () => {
    const h1 = applyAutoMarkdown('# Hello World');
    expect(h1.changed).toBe(true);
    expect(h1.text).toBe('Hello World');
    expect(h1.patch.headingLevel).toBe(1);
    expect(h1.patch.fontSize).toBe(48);
    expect(h1.patch.fontWeight).toBe(700);

    const h2 = applyAutoMarkdown('## Section Two');
    expect(h2.changed).toBe(true);
    expect(h2.text).toBe('Section Two');
    expect(h2.patch.headingLevel).toBe(2);
    expect(h2.patch.fontSize).toBe(36);
  });

  it('converts list prefixes (- , 1. , - [ ] , - [x] ) into listStyle', () => {
    const bullet = applyAutoMarkdown('- First item');
    expect(bullet.changed).toBe(true);
    expect(bullet.text).toBe('First item');
    expect(bullet.patch.listStyle).toBe('bullet');

    const num = applyAutoMarkdown('1. Step one');
    expect(num.changed).toBe(true);
    expect(num.text).toBe('Step one');
    expect(num.patch.listStyle).toBe('number');

    const check = applyAutoMarkdown('- [x] Done task');
    expect(check.changed).toBe(true);
    expect(check.text).toBe('☑ Done task');
    expect(check.patch.listStyle).toBe('check');

    // Multiline and shorthand [x] / [ ] followed by space on line 2
    const multiCheck = applyAutoMarkdown('Text\n[x] ');
    expect(multiCheck.changed).toBe(true);
    expect(multiCheck.text).toBe('Text\n☑ ');
    expect(multiCheck.patch.listStyle).toBeUndefined();

    const multiUncheck = applyAutoMarkdown('☐ First\n[ ] Second');
    expect(multiUncheck.changed).toBe(true);
    expect(multiUncheck.text).toBe('☐ First\n☐ Second');
  });

  it('toggles checklist item when clicking its checkbox in Edit mode', () => {
    const layer = newTextLayer('Todo', '☐ Buy milk\n☑ Ship code', { x: 100, y: 100, width: 240 }, { fontSize: 20, lineHeight: 1.2, listStyle: 'check' });
    // Click on line 0 checkbox (x ≈ 108, y ≈ 110)
    const t1 = toggleChecklistAtPoint(layer, 108, 110, 240);
    expect(t1).toBe('☑ Buy milk\n☑ Ship code');
    // Click on line 1 checkbox (x ≈ 108, y ≈ 134)
    const t2 = toggleChecklistAtPoint(layer, 108, 134, 240);
    expect(t2).toBe('☐ Buy milk\n☐ Ship code');
    // Click far to the right on text body should NOT toggle (allows dragging layer)
    expect(toggleChecklistAtPoint(layer, 220, 110, 240)).toBeNull();
  });

  it('indents and outdents only the active line without moving other lines', () => {
    const src = 'Line 1\nLine 2\nLine 3';
    // Cursor inside "Line 2" (index 10)
    const inc = indentSelectedLines(src, 10, 10, 1);
    expect(inc.text).toBe('Line 1\n\u2003Line 2\nLine 3');
    expect(inc.start).toBe(11);
    const dec = indentSelectedLines(inc.text, inc.start, inc.end, -1);
    expect(dec.text).toBe(src);
    expect(dec.start).toBe(10);
  });

  it('converts inline **bold**, *italic*, ~~strike~~ and [label](url) into TextRun[]', () => {
    const res = applyAutoMarkdown('See **bold**, *italic*, ~~old~~ and [Docs](https://example.com)');
    expect(res.changed).toBe(true);
    expect(res.text).toBe('See bold, italic, old and Docs');
    expect(res.patch.runs).toHaveLength(4);
    expect(res.patch.runs![0]).toMatchObject({ bold: true, start: 4, end: 8 });
    expect(res.patch.runs![1]).toMatchObject({ italic: true, start: 10, end: 16 });
    expect(res.patch.runs![2]).toMatchObject({ strike: true, start: 18, end: 21 });
    expect(res.patch.runs![3]).toMatchObject({ href: 'https://example.com', underline: true, start: 26, end: 30 });
  });

  it('promotes a full-text markdown link to layer.href', () => {
    const res = applyAutoMarkdown('[Visit OGS](example.org/docs)');
    expect(res.changed).toBe(true);
    expect(res.text).toBe('Visit OGS');
    expect(res.patch.href).toBe('https://example.org/docs');
    expect(res.patch.underline).toBe(true);
  });

  it('normalizes external URLs, mailto and internal #page links, rejecting unsafe schemes', () => {
    expect(normalizeHref('https://ogs.dev')).toBe('https://ogs.dev');
    expect(normalizeHref('ogs.dev/help')).toBe('https://ogs.dev/help');
    expect(normalizeHref('mailto:hi@ogs.dev')).toBe('mailto:hi@ogs.dev');
    expect(normalizeHref('#page:pg_2')).toBe('#page:pg_2');
    expect(normalizeHref('javascript:alert(1)')).toBeUndefined();
    expect(normalizeHref('   ')).toBeUndefined();
  });

  it('clamps indent, formats list prefixes and clears formatting cleanly', () => {
    expect(clampIndent(-2)).toBe(0);
    expect(clampIndent(99)).toBe(6);
    expect(listPrefixFor('bullet', 0)).toBe('• ');
    expect(listPrefixFor('number', 2)).toBe('3. ');
    expect(listPrefixFor('check', 0, 'Task')).toBe('☐ ');
    expect(listPrefixFor('check', 0, '☑ Done')).toBe('');
    expect(headingPatch(null)).toEqual({ headingLevel: undefined, fontSize: 16, fontWeight: 400 });
    expect(clearTextFormattingPatch()).toMatchObject({
      headingLevel: undefined,
      fontWeight: 400,
      italic: false,
      underline: false,
      strike: false,
      listStyle: undefined,
      indent: 0,
      href: undefined,
      runs: undefined,
    });
  });
});

describe('Outline extraction & Interactive PDF (/Subtype /Link and /Outlines)', () => {
  it('extracts visible headings sorted by page then top-to-bottom', () => {
    const doc = createDoc('Outline Test', 800, 600);
    doc.pages = [
      { id: 'page-1', name: 'Cover', x: 0, y: 0, width: 800, height: 600, background: '#ffffff' },
      { id: 'pg_2', name: 'Chapter 1', x: 900, y: 0, width: 800, height: 600, background: '#ffffff' },
    ];
    const h2 = newTextLayer('Sub', 'Subtitle', { x: 40, y: 200, width: 300 }, { headingLevel: 2 });
    const h1 = newTextLayer('Main', 'Title', { x: 40, y: 60, width: 300 }, { headingLevel: 1 });
    const hidden = { ...newTextLayer('Hidden', 'Secret', { x: 40, y: 10, width: 200 }, { headingLevel: 1 }), visible: false };
    const p2h = newTextLayer('Ch1', 'Introduction', { x: 940, y: 80, width: 300 }, { headingLevel: 1 });
    doc.layers = [p2h, h2, hidden, h1];

    const outline = extractDocumentOutline(doc);
    expect(outline.map((e) => [e.pageId, e.level, e.title])).toEqual([
      ['page-1', 1, 'Title'],
      ['page-1', 2, 'Subtitle'],
      ['pg_2', 1, 'Introduction'],
    ]);
  });

  it('emits PDF /Subtype /Link annotations (URI + internal #page) and /Outlines bookmarks', () => {
    const doc = createDoc('Interactive PDF', 800, 600);
    doc.pages = [
      { id: 'page-1', name: 'Page 1', x: 0, y: 0, width: 800, height: 600, background: '#ffffff' },
      { id: 'pg_2', name: 'Page 2', x: 900, y: 0, width: 800, height: 600, background: '#ffffff' },
    ];
    const title = newTextLayer('Title', 'Welcome', { x: 50, y: 50, width: 300 }, { headingLevel: 1, href: 'https://ogs.dev' });
    const jump = newTextLayer('Jump', 'Go to Page 2', { x: 50, y: 140, width: 200 }, { href: '#page:pg_2' });
    const ch2 = newTextLayer('Ch2', 'Appendix', { x: 950, y: 60, width: 300 }, { headingLevel: 2 });
    doc.layers = [title, jump, ch2];

    const writer = new PdfWriter();
    const p1Obj = writer.alloc();
    const p2Obj = writer.alloc();
    const map = new Map([['page-1', p1Obj], ['pg_2', p2Obj]]);
    const m1 = { page: doc.pages[0], pageObjId: p1Obj, marginPt: 0, scalePt: 0.75 };
    const m2 = { page: doc.pages[1], pageObjId: p2Obj, marginPt: 0, scalePt: 0.75 };

    const annots1 = buildPageLinkAnnots(writer, doc, m1, map);
    const outlinesId = buildPdfOutlines(writer, doc, [m1, m2]);

    expect(annots1).toHaveLength(2);
    expect(outlinesId).toBeTruthy();

    // Serialize into a minimal PDF and verify real PDF tokens
    writer.setObj(p1Obj, `<< /Type /Page /Annots [${annots1.map((id) => `${id} 0 R`).join(' ')}] >>`);
    writer.setObj(p2Obj, '<< /Type /Page >>');
    const catalogId = writer.addObj(`<< /Type /Catalog /Outlines ${outlinesId} 0 R >>`);
    const infoId = writer.addObj('<< /Title (Interactive PDF) >>');
    const bytes = writer.finish(catalogId, infoId, '0'.repeat(64));
    const text = new TextDecoder('latin1').decode(bytes);

    expect(text).toContain('/Subtype /Link');
    expect(text).toContain('/S /URI /URI (https://ogs.dev)');
    expect(text).toContain(`/Dest [${p2Obj} 0 R /Fit]`);
    expect(text).toContain('/Type /Outlines');
    expect(text).toContain('/Title (Welcome)');
    expect(text).toContain('/Title (Appendix)');
  });

  it('keeps mixed multiline headings/checklists clean, preserves invalid links, uses first line in outline, and UTF-16BE encodes Unicode PDF titles', () => {
    const mixed = applyAutoMarkdown('## Titulo\n- [ ] Tarea uno\nSubitem');
    expect(mixed.changed).toBe(true);
    expect(mixed.text).toBe('Titulo\n☐ Tarea uno\nSubitem');
    expect(mixed.patch.listStyle).toBeUndefined();

    const invalidLink = applyAutoMarkdown('Ver [enlace](javascript:alert(1)) aqui');
    expect(invalidLink.text).toBe('Ver [enlace](javascript:alert(1)) aqui');

    const doc = createDoc('Unicode PDF', 800, 600);
    doc.pages = [{ id: 'page-1', name: 'P1', x: 0, y: 0, width: 800, height: 600, background: '#ffffff' }];
    const heading = newTextLayer('H1', 'Diseño Español\nCuerpo debajo', { x: 40, y: 40, width: 300 }, { headingLevel: 1 });
    doc.layers = [heading];

    const outline = extractDocumentOutline(doc);
    expect(outline[0].title).toBe('Diseño Español');

    const writer = new PdfWriter();
    const p1Obj = writer.alloc();
    const m1 = { page: doc.pages[0], pageObjId: p1Obj, marginPt: 0, scalePt: 0.75 };
    const outlinesId = buildPdfOutlines(writer, doc, [m1]);
    writer.setObj(p1Obj, '<< /Type /Page >>');
    const catalogId = writer.addObj(`<< /Type /Catalog /Outlines ${outlinesId} 0 R >>`);
    const infoId = writer.addObj('<< /Title (Unicode) >>');
    const text = new TextDecoder('latin1').decode(writer.finish(catalogId, infoId, '0'.repeat(64)));
    expect(text).toContain('/Title <FEFF');
  });
});
