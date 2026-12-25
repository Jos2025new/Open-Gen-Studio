import { z } from 'zod';
import { defineCommand } from '../engine/commands/types';
import { readFullDocumentText, saveTextDocumentContent } from '../engine/documentFiles';
import { assignDocumentsToProject, deleteDocument, updateDocument } from './documents';
import { useStore } from './store';

/* Project documents as commands (ADR 0030 parity): list, read, update, move to project and delete. */

const id = z.string().min(1).max(80);
const format = z.enum(['md', 'txt', 'docx', 'pdf', 'svg']);
const hasOwn = (obj: Record<string, unknown>, key: string) => Object.hasOwn(obj, key);
const docExists = (docId: string | undefined) =>
  !docId ? true : hasOwn(useStore.getState().documents, docId) ? true : `No document "${docId}".`;

export const commands = [
  defineCommand({
    id: 'documents.list',
    title: 'List documents',
    description: 'Lists uploaded/project documents (md, txt, docx, pdf, svg), optionally filtered by projectId or format.',
    args: z.object({ projectId: id.optional(), format: format.optional() }).strict(),
    effect: 'read',
    run: (_ctx, args) => {
      const st = useStore.getState();
      return Object.values(st.documents)
        .filter((d) => (!args.projectId || d.projectId === args.projectId))
        .filter((d) => (!args.format || d.format === args.format))
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((d) => ({
          id: d.id,
          name: d.name,
          format: d.format,
          size: d.size,
          pageCount: d.pageCount,
          ...(d.projectId ? { projectId: d.projectId } : {}),
        }));
    },
  }),
  defineCommand({
    id: 'documents.read',
    title: 'Read document text',
    description: 'Returns a document metadata and full extracted text (from blobDb when available, truncated to maxChars, default 8000).',
    args: z.object({ id, maxChars: z.number().int().min(100).max(50000).optional() }).strict(),
    effect: 'read',
    available: (_ctx, args) => docExists(args?.id),
    run: async (_ctx, args) => {
      const doc = useStore.getState().documents[args.id]!;
      const fullText = await readFullDocumentText(doc);
      const limit = args.maxChars ?? 8000;
      const truncated = fullText.length > limit;
      return {
        id: doc.id,
        name: doc.name,
        format: doc.format,
        pageCount: doc.pageCount,
        ...(doc.projectId ? { projectId: doc.projectId } : {}),
        text: truncated ? fullText.slice(0, limit) : fullText,
        truncated,
      };
    },
  }),
  defineCommand({
    id: 'documents.update',
    title: 'Update document',
    description: 'Renames a document, edits text of a .md/.txt document (persisting its blob), or moves it to a project (projectId: null removes it).',
    args: z.object({
      id,
      name: z.string().trim().min(1).max(160).optional(),
      text: z.string().max(200000).optional(),
      projectId: id.nullable().optional(),
    }).strict(),
    effect: 'write',
    available: (_ctx, args) => {
      const ok = docExists(args?.id);
      if (ok !== true) return ok;
      if (args?.id && args.text !== undefined) {
        const doc = useStore.getState().documents[args.id];
        if (doc && doc.format !== 'md' && doc.format !== 'txt') {
          return `Only .md and .txt documents support text editing (this is .${doc.format}).`;
        }
      }
      if (args?.projectId && !hasOwn(useStore.getState().projects, args.projectId)) return `No project "${args.projectId}".`;
      return true;
    },
    run: async (_ctx, args) => {
      if (args.text !== undefined) await saveTextDocumentContent(args.id, args.text);
      if (args.name !== undefined) updateDocument(args.id, { name: args.name });
      if (args.projectId !== undefined) assignDocumentsToProject([args.id], args.projectId);
      const next = useStore.getState().documents[args.id]!;
      return { id: next.id, name: next.name, ...(next.projectId ? { projectId: next.projectId } : {}) };
    },
  }),
  defineCommand({
    id: 'documents.delete',
    title: 'Delete document',
    description: 'Deletes a project document and detaches it from the composer.',
    args: z.object({ id }).strict(),
    effect: 'delete',
    available: (_ctx, args) => docExists(args?.id),
    run: (_ctx, args) => {
      deleteDocument(args.id);
      return { deleted: args.id };
    },
  }),
];
