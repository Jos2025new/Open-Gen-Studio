import { uid } from '../lib/id';
import { blobDb, DiskPendingError } from '../lib/idb';
import { downloadBlob } from '../lib/media';
import { addDocuments, docBlobKey, updateDocument, type DocumentFormat, type DocumentPageMeta, type ProjectDocument } from '../store/documents';
import { useStore } from '../store/store';

const MAX_DOC_BYTES = 25 * 1024 * 1024;
const MAX_PDF_PAGES = 30;
const MAX_STORE_TEXT_CHARS = 8192;
const AGENT_DOC_MAX_CHARS = 6000;

const FORMAT_MIME: Record<DocumentFormat, string> = {
  md: 'text/markdown',
  txt: 'text/plain',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
  svg: 'image/svg+xml',
};

function excerptForStore(raw: string): string {
  return raw.length > MAX_STORE_TEXT_CHARS ? raw.slice(0, MAX_STORE_TEXT_CHARS) : raw;
}

export const DOC_ACCEPT = '.md,.txt,.docx,.pdf,text/markdown,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const DOC_AND_SVG_ACCEPT = `${DOC_ACCEPT},.svg,image/svg+xml`;

export function detectDocumentFormat(file: { name: string; type?: string }): DocumentFormat | null {
  const name = file.name.toLowerCase();
  if (name.endsWith('.md') || name.endsWith('.markdown')) return 'md';
  if (name.endsWith('.txt')) return 'txt';
  if (name.endsWith('.docx')) return 'docx';
  if (name.endsWith('.pdf')) return 'pdf';
  if (name.endsWith('.svg')) return 'svg';
  const type = (file.type ?? '').toLowerCase();
  if (type === 'text/markdown') return 'md';
  if (type === 'text/plain') return 'txt';
  if (type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'docx';
  if (type === 'application/pdf') return 'pdf';
  if (type === 'image/svg+xml') return 'svg';
  return null;
}

/** True for document formats that are not standard raster/video/audio media (.md, .txt, .docx, .pdf). */
export function isDocumentFile(file: { name: string; type?: string }): boolean {
  const fmt = detectDocumentFormat(file);
  return fmt === 'md' || fmt === 'txt' || fmt === 'docx' || fmt === 'pdf';
}

export function docById(id: string): ProjectDocument | undefined {
  return id.startsWith('docf_') ? useStore.getState().documents[id] : undefined;
}

/** Format a document for the agent's context lines in Chat as clearly delimited untrusted user data. */
export function docLine(d: ProjectDocument): string {
  const snippet = d.text.trim().replace(/</g, '&lt;');
  const body = snippet.length > AGENT_DOC_MAX_CHARS ? `${snippet.slice(0, AGENT_DOC_MAX_CHARS)}\n…[truncated]` : snippet;
  const pages = d.pageCount > 1 ? ` pages="${d.pageCount}"` : '';
  return `<attached_document id="${d.id}" name=${JSON.stringify(d.name)} format="${d.format.toUpperCase()}"${pages}>\n${body || '(no extractable text)'}\n</attached_document>`;
}

export async function loadPdfJs() {
  // pdfjs-dist v6 uses ES2025 Promise.try; polyfill when absent (Node 22 / older WebViews).
  const P = Promise as PromiseConstructor & { try?: <T>(fn: (...a: unknown[]) => T | PromiseLike<T>, ...args: unknown[]) => Promise<T> };
  if (typeof P.try !== 'function') {
    P.try = <T>(fn: (...a: unknown[]) => T | PromiseLike<T>, ...args: unknown[]) =>
      new Promise<T>((resolve) => resolve(fn(...args)));
  }
  const pdfjs = typeof window === 'undefined'
    ? await import('pdfjs-dist/legacy/build/pdf.mjs')
    : await import('pdfjs-dist');
  if (typeof window !== 'undefined' && pdfjs.GlobalWorkerOptions && !pdfjs.GlobalWorkerOptions.workerSrc) {
    const workerMod = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjs.GlobalWorkerOptions.workerSrc = workerMod.default;
  }
  return pdfjs;
}

async function parsePdfFile(bytes: Uint8Array): Promise<{ text: string; pageCount: number; pages: DocumentPageMeta[] }> {
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({ data: bytes.slice() });
  try {
    const pdf = await task.promise;
    const total = pdf.numPages;
    const limit = Math.min(total, MAX_PDF_PAGES);
    const pages: DocumentPageMeta[] = [];
    const allText: string[] = [];

    for (let i = 1; i <= limit; i++) {
      const page = await pdf.getPage(i);
      const vp = page.getViewport({ scale: 96 / 72 });
      const content = await page.getTextContent();
      const lines = content.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      pages.push({
        index: i - 1,
        width: Math.max(100, Math.round(vp.width)),
        height: Math.max(100, Math.round(vp.height)),
      });
      if (lines) allText.push(total > 1 ? `[Page ${i}]\n${lines}` : lines);
    }
    return { text: allText.join('\n\n'), pageCount: total, pages };
  } finally {
    await task.destroy();
  }
}

async function parseDocxFile(bytes: Uint8Array): Promise<string> {
  const mammoth = await import('mammoth');
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  // Browser build reads `arrayBuffer`; Node build (Vitest) reads `buffer`.
  const NodeBuffer = (globalThis as { Buffer?: { from: (u: Uint8Array) => unknown } }).Buffer;
  const input = NodeBuffer ? { arrayBuffer: ab, buffer: NodeBuffer.from(bytes) } : { arrayBuffer: ab };
  const res = await mammoth.extractRawText(input as { arrayBuffer: ArrayBuffer });
  return res.value.trim();
}

async function persistDocBlob(id: string, blob: Blob): Promise<void> {
  try {
    await blobDb.set(docBlobKey(id), blob);
  } catch (err) {
    // IndexedDB copy is already written when DiskPendingError fires (e.g. offline/browser-only mode).
    if (!(err instanceof DiskPendingError)) throw err;
  }
}

/** Parse and store document files (.md, .txt, .docx, .pdf, .svg) in blobDb and the store. */
export async function storeDocuments(
  files: readonly File[],
  opts: { projectId?: string } = {},
): Promise<ProjectDocument[]> {
  const created: ProjectDocument[] = [];
  const writtenIds: string[] = [];
  try {
    for (const file of files) {
      const format = detectDocumentFormat(file);
      if (!format) throw new Error(`"${file.name}" is not a supported document (.md, .txt, .docx, .pdf, .svg).`);
      if (file.size > MAX_DOC_BYTES) throw new Error(`"${file.name}" is larger than 25 MB.`);

      const raw = new Uint8Array(await file.arrayBuffer());
      let fullText = '';
      let pageCount = 1;
      let pages: DocumentPageMeta[] | undefined;

      if (format === 'md' || format === 'txt' || format === 'svg') {
        fullText = new TextDecoder('utf-8').decode(raw);
      } else if (format === 'docx') {
        fullText = await parseDocxFile(raw);
      } else if (format === 'pdf') {
        const parsed = await parsePdfFile(raw);
        fullText = parsed.text;
        pageCount = parsed.pageCount;
        pages = parsed.pages;
      }

      const now = Date.now();
      const validProjectId = opts.projectId && useStore.getState().projects[opts.projectId] ? opts.projectId : undefined;
      const mime = FORMAT_MIME[format];
      const doc: ProjectDocument = {
        id: uid('docf'),
        name: file.name,
        format,
        mime,
        size: file.size,
        text: excerptForStore(fullText),
        pageCount,
        pages,
        projectId: validProjectId,
        createdAt: now,
        updatedAt: now,
      };
      await persistDocBlob(doc.id, new Blob([raw], { type: mime }));
      writtenIds.push(doc.id);
      created.push(doc);
    }
    addDocuments(created);
    return created;
  } catch (err) {
    // Clean up any blobs written earlier in this batch so partial failures never leak orphans.
    for (const id of writtenIds) void blobDb.del(docBlobKey(id)).catch(() => undefined);
    throw err;
  }
}

/** Create a brand-new .md or .txt note directly inside the app (optionally linked to a project). */
export async function createTextDocument(input: {
  name: string;
  text: string;
  format?: 'md' | 'txt';
  projectId?: string;
}): Promise<ProjectDocument> {
  const format = input.format ?? 'md';
  const base = input.name.trim() || 'Untitled note';
  const ext = `.${format}`;
  const fileName = base.toLowerCase().endsWith(ext) ? base : `${base}${ext}`;
  const bytes = new TextEncoder().encode(input.text);
  const mime = format === 'md' ? 'text/markdown' : 'text/plain';
  const now = Date.now();
  const doc: ProjectDocument = {
    id: uid('docf'),
    name: fileName,
    format,
    mime,
    size: bytes.byteLength,
    text: excerptForStore(input.text),
    pageCount: 1,
    projectId: input.projectId && useStore.getState().projects[input.projectId] ? input.projectId : undefined,
    createdAt: now,
    updatedAt: now,
  };
  await persistDocBlob(doc.id, new Blob([bytes], { type: mime }));
  addDocuments([doc]);
  return doc;
}

/** Save updated text for an editable .md or .txt document. */
export async function saveTextDocumentContent(id: string, text: string): Promise<void> {
  const doc = docById(id);
  if (!doc || (doc.format !== 'md' && doc.format !== 'txt')) return;
  const bytes = new TextEncoder().encode(text);
  await persistDocBlob(id, new Blob([bytes], { type: doc.mime }));
  // If deleted while saving, clean up the blob instead of leaving an orphan.
  if (!docById(id)) {
    void blobDb.del(docBlobKey(id)).catch(() => undefined);
    return;
  }
  updateDocument(id, { text: excerptForStore(text), size: bytes.byteLength });
}

/** Store a generated or modified PDF buffer as a ProjectDocument in blobDb and the store. */
export async function storePdfBytes(input: {
  name: string;
  bytes: Uint8Array;
  projectId?: string;
}): Promise<ProjectDocument> {
  if (input.bytes.byteLength > MAX_DOC_BYTES) {
    throw new Error(`"${input.name}" is larger than 25 MB.`);
  }
  const base = input.name.trim() || 'document.pdf';
  const fileName = base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
  const parsed = await parsePdfFile(input.bytes);
  const now = Date.now();
  const validProjectId = input.projectId && useStore.getState().projects[input.projectId] ? input.projectId : undefined;
  const copy = new Uint8Array(input.bytes.byteLength);
  copy.set(input.bytes);
  const doc: ProjectDocument = {
    id: uid('docf'),
    name: fileName,
    format: 'pdf',
    mime: 'application/pdf',
    size: copy.byteLength,
    text: excerptForStore(parsed.text),
    pageCount: parsed.pageCount,
    pages: parsed.pages,
    projectId: validProjectId,
    createdAt: now,
    updatedAt: now,
  };
  await persistDocBlob(doc.id, new Blob([copy], { type: 'application/pdf' }));
  addDocuments([doc]);
  return doc;
}

/** Overwrite the binary contents of an existing PDF ProjectDocument in place. */
export async function replacePdfBytes(id: string, bytes: Uint8Array): Promise<ProjectDocument | null> {
  const cur = docById(id);
  if (!cur || cur.format !== 'pdf') return null;
  if (bytes.byteLength > MAX_DOC_BYTES) {
    throw new Error(`"${cur.name}" is larger than 25 MB.`);
  }
  const parsed = await parsePdfFile(bytes);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  await persistDocBlob(id, new Blob([copy], { type: 'application/pdf' }));
  if (!docById(id)) {
    void blobDb.del(docBlobKey(id)).catch(() => undefined);
    return null;
  }
  useStore.setState((st) => {
    const existing = st.documents[id];
    if (!existing) return {};
    return {
      documents: {
        ...st.documents,
        [id]: {
          ...existing,
          size: copy.byteLength,
          text: excerptForStore(parsed.text),
          pageCount: parsed.pageCount,
          pages: parsed.pages,
          updatedAt: Date.now(),
        },
      },
    };
  });
  return docById(id) ?? null;
}

/** Read full text from blobDb for text/SVG/DOCX documents (falls back to the store excerpt). */
export async function readFullDocumentText(doc: ProjectDocument): Promise<string> {
  if (doc.format === 'md' || doc.format === 'txt' || doc.format === 'svg') {
    const blob = await getDocumentBlob(doc.id);
    if (blob) return blob.text();
  } else if (doc.format === 'docx') {
    const blob = await getDocumentBlob(doc.id);
    if (blob) return parseDocxFile(new Uint8Array(await blob.arrayBuffer()));
  }
  return doc.text;
}

export async function getDocumentBlob(id: string): Promise<Blob | undefined> {
  return blobDb.get(docBlobKey(id));
}

export async function downloadDocument(id: string): Promise<void> {
  const doc = docById(id);
  if (!doc) return;
  let blob = await getDocumentBlob(id);
  if (!blob && (doc.format === 'md' || doc.format === 'txt' || doc.format === 'svg') && doc.text) {
    blob = new Blob([doc.text], { type: doc.mime });
  }
  if (!blob) return;
  downloadBlob(blob, doc.name);
}
