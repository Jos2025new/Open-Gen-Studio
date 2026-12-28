import { z } from 'zod';
import { defineCommand, type Availability, type CommandContext } from '../commands/types';
import { docCommand, docOf } from '../design/commandKit';
import { stageRawExportArtifact } from '../design/exportArtifacts';
import { openPdfDocInDesigner } from '../design/importDocument';
import { docById, getDocumentBlob, replacePdfBytes, storePdfBytes } from '../documentFiles';
import { getActiveExternalCliBinding } from '../../lib/externalCliTab';
import { detectPdfSections, extractPdfText, inspectPdf, verifyPdfTextParity } from './pdfInspect';
import {
  buildTocPdf,
  getPdfPageCount,
  mergePdfs,
  organizePdfPages,
  parsePageRanges,
  splitPdf,
  stampPdfPages,
  updatePdfMetadata,
  type PdfOrganizeOp,
} from './pdfOps';
import { exportDocToSearchablePdf } from './pdfSelectableExport';

/*
 * PDF Studio commands (ADR 0030 parity):
 * Lossless PDF inspection, text extraction, section detection, split, merge, organize/rotate,
 * metadata editing, vector stamping, TOC generation, text-parity verification, editable Designer
 * import, and searchable multi-page PDF export. Auto-discovered by commands/index.ts.
 */

const docIdArg = z.string().trim().min(1).max(80);
const shortStr = z.string().trim().min(1).max(200);
const projectIdArg = z.string().trim().min(1).max(80).optional();
const MAX_SPLIT_SECTIONS = 100;

function pdfAvailable(_ctx: CommandContext, args?: { documentId?: string }): Availability {
  if (!args?.documentId) return true;
  const doc = docById(args.documentId);
  if (!doc) return `No document with id "${args.documentId}".`;
  if (doc.format !== 'pdf') return `Document "${doc.name}" is ${doc.format.toUpperCase()}, not PDF.`;
  return true;
}

function requirePdfDoc(documentId: string): NonNullable<ReturnType<typeof docById>> {
  const doc = docById(documentId);
  if (!doc) throw new Error(`No document with id "${documentId}".`);
  if (doc.format !== 'pdf') throw new Error(`Document "${doc.name}" is not a PDF.`);
  return doc;
}

async function requirePdfBytes(documentId: string): Promise<{ doc: NonNullable<ReturnType<typeof docById>>; bytes: Uint8Array }> {
  const doc = requirePdfDoc(documentId);
  const blob = await getDocumentBlob(doc.id);
  if (!blob) throw new Error(`PDF bytes for "${doc.name}" are not available locally.`);
  return { doc, bytes: new Uint8Array(await blob.arrayBuffer()) };
}

async function savePdfOutput(
  doc: NonNullable<ReturnType<typeof docById>>,
  bytes: Uint8Array,
  opts: { replaceInPlace?: boolean; filename?: string; suffix: string; projectId?: string },
) {
  if (opts.replaceInPlace) {
    const updated = await replacePdfBytes(doc.id, bytes);
    if (!updated) throw new Error(`Could not update "${doc.name}" in place.`);
    return { documentId: updated.id, name: updated.name, bytes: bytes.byteLength, replaced: true };
  }
  const outName = opts.filename ?? `${doc.name.replace(/\.pdf$/i, '')}_${opts.suffix}.pdf`;
  const stored = await storePdfBytes({ name: outName, bytes, projectId: opts.projectId ?? doc.projectId });
  return { documentId: stored.id, name: stored.name, bytes: bytes.byteLength, replaced: false };
}

export const commands = [
  defineCommand({
    id: 'designer.pdf.inspect',
    title: 'Inspect PDF',
    description: 'Inspects a PDF document: returns pageCount, byteLength, metadata, outline bookmarks, and per-page dimensions/rotation/text stats.',
    args: z.object({
      documentId: docIdArg,
      startPage: z.number().int().min(1).optional(),
      endPage: z.number().int().min(1).optional(),
      includeTextStats: z.boolean().optional(),
    }).strict(),
    effect: 'read',
    needs: [],
    available: pdfAvailable,
    run: async (_ctx, args) => {
      const { doc, bytes } = await requirePdfBytes(args.documentId);
      const report = await inspectPdf(bytes, {
        startPage: args.startPage,
        endPage: args.endPage,
        includeTextStats: args.includeTextStats,
      });
      return { documentId: doc.id, name: doc.name, ...report };
    },
  }),

  defineCommand({
    id: 'designer.pdf.extract_text',
    title: 'Extract PDF text',
    description: 'Extracts reading-order text per page (separated by form-feed \\f in fullText). Supports page range specs like "1-5, 8".',
    args: z.object({
      documentId: docIdArg,
      pages: z.string().trim().min(1).max(200).optional(),
      includeFullText: z.boolean().optional(),
    }).strict(),
    effect: 'read',
    needs: [],
    available: pdfAvailable,
    run: async (_ctx, args) => {
      const { doc, bytes } = await requirePdfBytes(args.documentId);
      let pageNumbers: number[] | undefined;
      if (args.pages) {
        const total = await getPdfPageCount(bytes);
        pageNumbers = parsePageRanges(args.pages, total);
      }
      const res = await extractPdfText(bytes, { pageNumbers });
      return {
        documentId: doc.id,
        name: doc.name,
        pageCount: res.pageCount,
        pages: res.pages,
        ...(args.includeFullText !== false ? { fullText: res.fullText } : {}),
      };
    },
  }),

  defineCommand({
    id: 'designer.pdf.detect_sections',
    title: 'Detect PDF sections',
    description: 'Deterministically detects document sections/tabs via PDF bookmarks (/Outlines) or low-text divider pages (e.g. Google Docs tab covers <= maxDividerChars). Verifies complete page coverage.',
    args: z.object({
      documentId: docIdArg,
      maxDividerChars: z.number().int().min(10).max(500).optional(),
      preferOutline: z.boolean().optional(),
    }).strict(),
    effect: 'read',
    needs: [],
    available: pdfAvailable,
    run: async (_ctx, args) => {
      const { doc, bytes } = await requirePdfBytes(args.documentId);
      const result = await detectPdfSections(bytes, {
        maxDividerChars: args.maxDividerChars,
        preferOutline: args.preferOutline,
      });
      return { documentId: doc.id, name: doc.name, ...result };
    },
  }),

  defineCommand({
    id: 'designer.pdf.split',
    title: 'Split PDF (lossless)',
    description: 'Losslessly splits a PDF into multiple compact ProjectDocuments (reusing shared fonts/objects) by explicit ranges or autoSections=true. Sets title metadata on each output.',
    args: z.object({
      documentId: docIdArg,
      autoSections: z.boolean().optional(),
      maxDividerChars: z.number().int().min(10).max(500).optional(),
      ranges: z.array(z.object({
        startPage: z.number().int().min(1),
        endPage: z.number().int().min(1),
        title: shortStr.optional(),
        filename: shortStr.optional(),
      }).strict()).min(1).max(100).optional(),
      author: shortStr.optional(),
      projectId: projectIdArg,
    }).strict(),
    effect: 'write',
    needs: [],
    available: pdfAvailable,
    run: async (_ctx, args) => {
      const { doc, bytes } = await requirePdfBytes(args.documentId);
      let ranges = args.ranges;
      if (!ranges?.length) {
        if (!args.autoSections) throw new Error('Provide `ranges` or set `autoSections: true`.');
        const detected = await detectPdfSections(bytes, { maxDividerChars: args.maxDividerChars });
        if (detected.sections.length > MAX_SPLIT_SECTIONS) {
          throw new Error(`Auto-detected ${detected.sections.length} sections (max ${MAX_SPLIT_SECTIONS}). Specify explicit ranges instead.`);
        }
        ranges = detected.sections.map((s) => ({
          startPage: s.startPage,
          endPage: s.endPage,
          title: s.title,
        }));
      }
      const outputs = await splitPdf(bytes, ranges, {
        baseName: doc.name.replace(/\.pdf$/i, ''),
        author: args.author,
      });
      const created = [];
      for (const out of outputs) {
        const stored = await storePdfBytes({
          name: out.filename,
          bytes: out.bytes,
          projectId: args.projectId ?? doc.projectId,
        });
        created.push({
          documentId: stored.id,
          name: stored.name,
          title: out.title,
          startPage: out.startPage,
          endPage: out.endPage,
          pageCount: out.pageCount,
          bytes: out.bytes.byteLength,
        });
      }
      return { sourceDocumentId: doc.id, createdCount: created.length, documents: created };
    },
  }),

  defineCommand({
    id: 'designer.pdf.merge',
    title: 'Merge PDFs (lossless)',
    description: 'Losslessly merges two or more PDF ProjectDocuments into one compact PDF ProjectDocument.',
    args: z.object({
      documentIds: z.array(docIdArg).min(2).max(50),
      filename: shortStr,
      title: shortStr.optional(),
      author: shortStr.optional(),
      projectId: projectIdArg,
    }).strict(),
    effect: 'write',
    needs: [],
    run: async (_ctx, args) => {
      const inputs: Array<{ bytes: Uint8Array; name: string }> = [];
      let inheritedProjectId: string | undefined;
      for (const id of args.documentIds) {
        const { doc, bytes } = await requirePdfBytes(id);
        inputs.push({ bytes, name: doc.name });
        if (!inheritedProjectId && doc.projectId) inheritedProjectId = doc.projectId;
      }
      const merged = await mergePdfs(inputs, {
        metadata: {
          title: args.title ?? args.filename.replace(/\.pdf$/i, ''),
          ...(args.author ? { author: args.author } : {}),
        },
      });
      const stored = await storePdfBytes({
        name: args.filename,
        bytes: merged.bytes,
        projectId: args.projectId ?? inheritedProjectId,
      });
      return {
        documentId: stored.id,
        name: stored.name,
        pageCount: merged.pageCount,
        bytes: merged.bytes.byteLength,
      };
    },
  }),

  defineCommand({
    id: 'designer.pdf.organize',
    title: 'Organize PDF pages (reorder, extract, rotate, delete)',
    description: 'Losslessly reorders, extracts, duplicates, rotates (0/90/180/270 deg), or removes pages from a PDF. Use `pages` spec (e.g. "1-3, 5") or explicit `operations`.',
    args: z.object({
      documentId: docIdArg,
      pages: z.string().trim().min(1).max(300).optional(),
      operations: z.array(z.object({
        pageNumber: z.number().int().min(1),
        rotate: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional(),
      }).strict()).min(1).max(500).optional(),
      filename: shortStr.optional(),
      replaceInPlace: z.boolean().optional(),
      projectId: projectIdArg,
    }).strict(),
    effect: 'write',
    needs: [],
    available: pdfAvailable,
    run: async (_ctx, args) => {
      const { doc, bytes } = await requirePdfBytes(args.documentId);
      let ops: PdfOrganizeOp[];
      if (args.operations?.length) {
        ops = args.operations;
      } else if (args.pages) {
        const total = await getPdfPageCount(bytes);
        ops = parsePageRanges(args.pages, total).map((pageNumber) => ({ pageNumber }));
      } else {
        throw new Error('Provide either `pages` or `operations`.');
      }
      const res = await organizePdfPages(bytes, ops);
      const saved = await savePdfOutput(doc, res.bytes, {
        replaceInPlace: args.replaceInPlace,
        filename: args.filename,
        suffix: 'edited',
        projectId: args.projectId,
      });
      return { ...saved, pageCount: res.pageCount };
    },
  }),

  defineCommand({
    id: 'designer.pdf.set_metadata',
    title: 'Set PDF metadata',
    description: 'Updates standard PDF metadata (title, author, subject, keywords, creator, producer) losslessly.',
    args: z.object({
      documentId: docIdArg,
      title: z.string().max(200).optional(),
      author: z.string().max(200).optional(),
      subject: z.string().max(300).optional(),
      keywords: z.array(z.string().max(60)).max(30).optional(),
      creator: z.string().max(120).optional(),
      producer: z.string().max(120).optional(),
    }).strict(),
    effect: 'write',
    needs: [],
    available: pdfAvailable,
    run: async (_ctx, args) => {
      const { doc, bytes } = await requirePdfBytes(args.documentId);
      const updatedBytes = await updatePdfMetadata(bytes, {
        title: args.title,
        author: args.author,
        subject: args.subject,
        keywords: args.keywords,
        creator: args.creator,
        producer: args.producer,
      });
      const updated = await replacePdfBytes(doc.id, updatedBytes);
      if (!updated) throw new Error(`Could not update metadata for "${doc.name}" in place.`);
      return { documentId: updated.id, name: updated.name, bytes: updatedBytes.byteLength };
    },
  }),

  defineCommand({
    id: 'designer.pdf.stamp',
    title: 'Stamp PDF (watermark, page numbers, header/footer)',
    description: 'Adds vector watermark, page numbers, header, and/or footer to a PDF without rasterizing existing pages.',
    args: z.object({
      documentId: docIdArg,
      watermarkText: z.string().max(120).optional(),
      watermarkOpacity: z.number().min(0.04).max(0.85).optional(),
      watermarkFontSize: z.number().min(12).max(120).optional(),
      watermarkColor: z.string().max(20).optional(),
      headerText: z.string().max(200).optional(),
      footerText: z.string().max(200).optional(),
      pageNumbers: z.object({
        position: z.enum(['bottom-center', 'bottom-right', 'top-right']).optional(),
        format: z.string().max(60).optional(),
        startAt: z.number().int().min(1).optional(),
        skipPages: z.array(z.number().int().min(1)).max(50).optional(),
        fontSize: z.number().min(7).max(24).optional(),
      }).strict().optional(),
      filename: shortStr.optional(),
      replaceInPlace: z.boolean().optional(),
      projectId: projectIdArg,
    }).strict(),
    effect: 'write',
    needs: [],
    available: pdfAvailable,
    run: async (_ctx, args) => {
      const { doc, bytes } = await requirePdfBytes(args.documentId);
      const stamped = await stampPdfPages(bytes, {
        watermarkText: args.watermarkText,
        watermarkOpacity: args.watermarkOpacity,
        watermarkFontSize: args.watermarkFontSize,
        watermarkColor: args.watermarkColor,
        headerText: args.headerText,
        footerText: args.footerText,
        pageNumbers: args.pageNumbers,
      });
      return savePdfOutput(doc, stamped, {
        replaceInPlace: args.replaceInPlace,
        filename: args.filename,
        suffix: 'stamped',
        projectId: args.projectId,
      });
    },
  }),

  defineCommand({
    id: 'designer.pdf.build_toc',
    title: 'Build PDF Table of Contents',
    description: 'Generates a clean vector Table of Contents / Index PDF with automatic line wrapping and dot leaders.',
    args: z.object({
      title: shortStr.optional(),
      subtitle: z.string().max(240).optional(),
      filename: shortStr.optional(),
      pageSize: z.enum(['a4', 'letter']).optional(),
      author: shortStr.optional(),
      projectId: projectIdArg,
      entries: z.array(z.object({
        title: shortStr,
        pageNumber: z.number().int().min(1).optional(),
        pageCount: z.number().int().min(1).optional(),
        subtitle: z.string().max(240).optional(),
      }).strict()).min(1).max(300),
    }).strict(),
    effect: 'write',
    needs: [],
    run: async (_ctx, args) => {
      const toc = await buildTocPdf(args.entries, {
        title: args.title,
        subtitle: args.subtitle,
        pageSize: args.pageSize,
        author: args.author,
      });
      const stored = await storePdfBytes({
        name: args.filename ?? '00_Index.pdf',
        bytes: toc.bytes,
        projectId: args.projectId,
      });
      return { documentId: stored.id, name: stored.name, pageCount: toc.pageCount, bytes: toc.bytes.byteLength };
    },
  }),

  defineCommand({
    id: 'designer.pdf.verify',
    title: 'Verify PDF text parity',
    description: 'Compares extracted text page-by-page between an original PDF and a derived PDF to guarantee zero text loss.',
    args: z.object({
      originalDocumentId: docIdArg,
      derivedDocumentId: docIdArg,
      sourcePages: z.string().trim().min(1).max(200).optional(),
    }).strict(),
    effect: 'read',
    needs: [],
    run: async (_ctx, args) => {
      const orig = await requirePdfBytes(args.originalDocumentId);
      const derived = await requirePdfBytes(args.derivedDocumentId);
      let pages: number[] | undefined;
      if (args.sourcePages) {
        const total = await getPdfPageCount(orig.bytes);
        pages = parsePageRanges(args.sourcePages, total);
      }
      const report = await verifyPdfTextParity(orig.bytes, derived.bytes, { sourcePages: pages });
      return {
        originalDocumentId: orig.doc.id,
        derivedDocumentId: derived.doc.id,
        ...report,
      };
    },
  }),

  defineCommand({
    id: 'designer.pdf.open_in_designer',
    title: 'Open PDF in Designer (editable pages)',
    description: 'Opens a PDF ProjectDocument in Designer with each PDF page as a native Designer Page and editable TextLayers (mode: editable | hybrid | raster).',
    args: z.object({
      documentId: docIdArg,
      mode: z.enum(['editable', 'hybrid', 'raster']).optional(),
      startPage: z.number().int().min(1).optional(),
      endPage: z.number().int().min(1).optional(),
    }).strict(),
    effect: 'write',
    needs: ['session'],
    available: pdfAvailable,
    run: async (ctx, args) => {
      const doc = requirePdfDoc(args.documentId);
      const sessionId = ctx.on.session!;
      const res = await openPdfDocInDesigner(sessionId, doc, {
        mode: args.mode ?? 'editable',
        startPage: args.startPage,
        endPage: args.endPage,
        switchWorkspace: ctx.caller === 'ui',
      });
      if (!res) throw new Error(`Could not open PDF "${doc.name}" in Designer.`);
      return res;
    },
  }),

  docCommand({
    id: 'designer.pdf.export_searchable',
    title: 'Export searchable PDF',
    description: 'Exports the Designer document (active page or all pages) to an industry-standard PDF 1.7 with real selectable/searchable text, vector shapes, and embedded raster images. Saves as a ProjectDocument and optionally stages on the sandbox bridge.',
    args: z.object({
      allPages: z.boolean().optional(),
      pageId: z.string().trim().min(1).max(80).optional(),
      filename: shortStr.optional(),
      author: shortStr.optional(),
      subject: shortStr.optional(),
      saveToLibrary: z.boolean().optional(),
      projectId: projectIdArg,
    }).strict(),
    effect: 'write',
    undo: false,
    run: async (on, args) => {
      const doc = docOf(on);
      const res = await exportDocToSearchablePdf(doc, {
        allPages: args.allPages !== false,
        pageId: args.pageId,
        author: args.author,
        subject: args.subject,
      });
      const filename = args.filename
        ? (args.filename.toLowerCase().endsWith('.pdf') ? args.filename : `${args.filename}.pdf`)
        : res.filename;

      let documentId: string | undefined;
      if (args.saveToLibrary !== false) {
        const stored = await storePdfBytes({ name: filename, bytes: res.bytes, projectId: args.projectId });
        documentId = stored.id;
      }

      const binding = getActiveExternalCliBinding();
      if (binding) {
        const staged = await stageRawExportArtifact(res.bytes, filename, 'application/pdf', 'pdf', []);
        return {
          documentId,
          export_id: staged.export_id,
          filename: staged.filename,
          pageCount: res.pageCount,
          textLayersExported: res.textLayersExported,
          bytes: staged.bytes,
          sha256: staged.sha256,
        };
      }

      return {
        documentId,
        filename,
        pageCount: res.pageCount,
        textLayersExported: res.textLayersExported,
        bytes: res.bytes.byteLength,
      };
    },
  }),
];
