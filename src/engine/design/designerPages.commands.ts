import { z } from 'zod';
import { docCommand, docOf, hasTarget } from './commandKit';
import { activePageOf, findPage, pagesOf } from './pages';
import {
  addPageAction, deletePageAction, duplicatePageAction, fitPageAction,
  movePageAction, renamePageAction, resizePageAction, selectPageAction, setPageBackgroundAction,
} from './pageOps';

/*
 * Infinite-canvas pages (Inkscape pages / Illustrator artboards) as commands (ADR 0030 parity).
 * Auto-discovered by commands/index.ts.
 */

const none = z.object({}).strict();
const pageIdArg = z.string().min(1).max(80);
const pageNameArg = z.string().trim().min(1).max(80);

function pageThere(doc: ReturnType<typeof docOf>, pageId?: string): true | string {
  if (!pageId) return true;
  return pagesOf(doc).some((p) => p.id === pageId) ? true : `No page with id "${pageId}".`;
}

export const commands = [
  docCommand({
    id: 'designer.page.list',
    title: 'List pages',
    description: 'Lists all pages on the infinite canvas of the document (id, name, x, y, width, height, background) and the activePageId.',
    args: none,
    effect: 'read',
    undo: false,
    run: (on) => {
      const doc = docOf(on);
      return { activePageId: activePageOf(doc).id, pages: pagesOf(doc) };
    },
  }),
  docCommand({
    id: 'designer.page.add',
    title: 'Add page',
    description: 'Adds a new page (default: same size as the last page, 20 px to its right). One undo step. Returns the created page.',
    args: z.object({
      name: pageNameArg.optional(),
      x: z.number().finite().optional(),
      y: z.number().finite().optional(),
      width: z.number().finite().positive().optional(),
      height: z.number().finite().positive().optional(),
      background: z.string().nullable().optional(),
    }).strict(),
    effect: 'write',
    run: (on, args) => {
      const page = addPageAction(on.session, on.doc, args);
      if (!page) throw new Error('Could not add page.');
      return page;
    },
  }),
  docCommand({
    id: 'designer.page.duplicate',
    title: 'Duplicate page',
    description: 'Duplicates a page (default: active page) 20 px to the right of the last page, optionally duplicating objects fully inside it. One undo step.',
    args: z.object({
      pageId: pageIdArg.optional(),
      withObjects: z.boolean().optional(),
    }).strict(),
    effect: 'write',
    available: (ctx, args) => {
      const t = hasTarget(ctx);
      return t !== true ? t : pageThere(docOf(ctx.on), args?.pageId);
    },
    run: (on, args) => {
      const page = duplicatePageAction(on.session, on.doc, args.pageId, args.withObjects ?? false);
      if (!page) throw new Error('Could not duplicate page.');
      return page;
    },
  }),
  docCommand({
    id: 'designer.page.delete',
    title: 'Delete page',
    description: 'Deletes a page (keeps at least 1 page). Objects on the canvas remain untouched. One undo step.',
    args: z.object({ pageId: pageIdArg.optional() }).strict(),
    effect: 'write',
    available: (ctx, args) => {
      const t = hasTarget(ctx);
      if (t !== true) return t;
      const doc = docOf(ctx.on);
      if (pagesOf(doc).length <= 1) return 'Cannot delete the only page.';
      return pageThere(doc, args?.pageId);
    },
    run: (on, args) => {
      const doc = docOf(on);
      if (pagesOf(doc).length <= 1) throw new Error('Cannot delete the only page.');
      const targetId = args.pageId ?? activePageOf(doc).id;
      deletePageAction(on.session, on.doc, targetId);
      return { deleted: targetId, remaining: pagesOf(docOf(on)).length };
    },
  }),
  docCommand({
    id: 'designer.page.rename',
    title: 'Rename page',
    description: 'Renames a page by id (default: active page). One undo step.',
    args: z.object({ pageId: pageIdArg.optional(), name: pageNameArg }).strict(),
    effect: 'write',
    available: (ctx, args) => {
      const t = hasTarget(ctx);
      return t !== true ? t : pageThere(docOf(ctx.on), args?.pageId);
    },
    run: (on, args) => {
      const id = args.pageId ?? activePageOf(docOf(on)).id;
      renamePageAction(on.session, on.doc, id, args.name);
      return findPage(docOf(on), id);
    },
  }),
  docCommand({
    id: 'designer.page.move',
    title: 'Move page',
    description: 'Moves a page to world coordinates (x, y), optionally moving objects fully inside it. One undo step.',
    args: z.object({
      pageId: pageIdArg.optional(),
      x: z.number().finite(),
      y: z.number().finite(),
      moveObjects: z.boolean().optional(),
    }).strict(),
    effect: 'write',
    available: (ctx, args) => {
      const t = hasTarget(ctx);
      return t !== true ? t : pageThere(docOf(ctx.on), args?.pageId);
    },
    run: (on, args) => {
      const id = args.pageId ?? activePageOf(docOf(on)).id;
      movePageAction(on.session, on.doc, id, args.x, args.y, args.moveObjects ?? false);
      return findPage(docOf(on), id);
    },
  }),
  docCommand({
    id: 'designer.page.resize',
    title: 'Resize page',
    description: 'Resizes a page to (width, height) and optional origin (x, y). One undo step.',
    args: z.object({
      pageId: pageIdArg.optional(),
      width: z.number().finite().positive(),
      height: z.number().finite().positive(),
      x: z.number().finite().optional(),
      y: z.number().finite().optional(),
    }).strict(),
    effect: 'write',
    available: (ctx, args) => {
      const t = hasTarget(ctx);
      return t !== true ? t : pageThere(docOf(ctx.on), args?.pageId);
    },
    run: (on, args) => {
      const id = args.pageId ?? activePageOf(docOf(on)).id;
      resizePageAction(on.session, on.doc, id, args.width, args.height, args.x, args.y);
      return findPage(docOf(on), id);
    },
  }),
  docCommand({
    id: 'designer.page.fit',
    title: 'Fit page to content',
    description: 'Resizes and repositions a page to tightly fit the visible canvas content with an optional margin in px. One undo step.',
    args: z.object({
      pageId: pageIdArg.optional(),
      margin: z.number().finite().min(0).optional(),
    }).strict(),
    effect: 'write',
    available: (ctx, args) => {
      const t = hasTarget(ctx);
      return t !== true ? t : pageThere(docOf(ctx.on), args?.pageId);
    },
    run: (on, args) => {
      const id = args.pageId ?? activePageOf(docOf(on)).id;
      fitPageAction(on.session, on.doc, id, null, args.margin ?? 0);
      return findPage(docOf(on), id);
    },
  }),
  docCommand({
    id: 'designer.page.set_background',
    title: 'Set page background',
    description: 'Sets the fill color of a page (CSS hex/color string) or null for a transparent page. One undo step.',
    args: z.object({
      pageId: pageIdArg.optional(),
      background: z.string().nullable(),
    }).strict(),
    effect: 'write',
    available: (ctx, args) => {
      const t = hasTarget(ctx);
      return t !== true ? t : pageThere(docOf(ctx.on), args?.pageId);
    },
    run: (on, args) => {
      const id = args.pageId ?? activePageOf(docOf(on)).id;
      setPageBackgroundAction(on.session, on.doc, id, args.background);
      return findPage(docOf(on), id);
    },
  }),
  docCommand({
    id: 'designer.page.select',
    title: 'Select page',
    description: 'Sets the active page by id (used for rulers, new raster layers, and default page commands).',
    args: z.object({ pageId: pageIdArg }).strict(),
    effect: 'write',
    undo: false,
    available: (ctx, args) => {
      const t = hasTarget(ctx);
      return t !== true ? t : pageThere(docOf(ctx.on), args?.pageId);
    },
    run: (on, args) => {
      const doc = docOf(on);
      if (!pagesOf(doc).some((p) => p.id === args.pageId)) throw new Error(`No page with id "${args.pageId}".`);
      selectPageAction(on.session, on.doc, args.pageId);
      return findPage(docOf(on), args.pageId);
    },
  }),
];
