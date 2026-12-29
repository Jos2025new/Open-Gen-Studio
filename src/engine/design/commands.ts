import { z } from 'zod';
import { defineCommand } from '../commands/types';
import { useStore } from '../../store/store';
import type { Layer } from '../types';
import * as A from './actions';
import { docCommand, docOf, hasTarget, layerRef } from './commandKit';
import { approxLayerBox } from './doc';
import { EXPORT_FORMATS } from './exportSettings';
import { parseTokenAlias } from '../libraryTokens';
import { groupLayers, groupLayersByPage, liveGroups, patchGroup, ungroup } from './groups';
import { canRedo, canUndo } from './history';
import { cropCanvas, MAX_SIDE } from './canvasSize';
import { inspectDocColor } from '../color/docColor';
import { applyClipMask, clipRefusal } from './clipMask';
import { objectPicks } from './objectSelection';

/* The Designer's documents as commands (ADR 0030). Each wraps the action the interface already calls. */

const none = z.object({}).strict();
const side = z.number().int().min(1).max(MAX_SIDE);
const groupName = z.string().trim().min(1).max(80);
const hexColor = z.string().refine((v) => /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v), 'Expected a hex color (#RGB, #RRGGBB, or #RRGGBBAA).');
const layerColor = (l: Layer) =>
  l.type === 'text' ? l.color
    : l.type === 'vector' ? (l.shapes.find((s) => s.fill)?.fill ?? l.shapes.find((s) => s.stroke)?.stroke)
      : l.type === 'raster' ? l.pageFill?.color : undefined;
const brief = (l: Layer) => {
  const box = approxLayerBox(l), color = layerColor(l);
  return {
    id: l.id, name: l.name, type: l.type, visible: l.visible, locked: l.locked, opacity: l.opacity, blend: l.blend,
    ...(l.groupId ? { group: l.groupId } : {}), ...(box ? { box } : {}),
    ...(l.type === 'text' ? {
      text: l.text.length > 120 ? `${l.text.slice(0, 120)}…` : l.text,
      width: l.width,
      align: l.align,
      ...(l.headingLevel ? { headingLevel: l.headingLevel } : {}),
      ...(l.listStyle && l.listStyle !== 'none' ? { listStyle: l.listStyle } : {}),
      ...(l.indent ? { indent: l.indent } : {}),
      ...(l.href ? { href: l.href } : {}),
      ...(l.runs?.length ? { runsCount: l.runs.length } : {}),
      ...(l.justification ? { hasJustification: true } : {}),
      ...(l.paragraph ? { hasParagraph: true } : {}),
    } : {}),
    ...(color ? { color } : {}),
  };
};
const hasGroup = (ctx: Parameters<typeof hasTarget>[0], args?: { group?: string }) => {
  const t = hasTarget(ctx);
  if (t !== true || !args?.group) return t;
  return liveGroups(docOf(ctx.on)).some((g) => g.id === args.group) ? true : `No group "${args.group}" in this document.`;
};

const clipAvailable = (ctx: Parameters<typeof hasTarget>[0]) => { const t = hasTarget(ctx); return t !== true ? t : (clipRefusal(docOf(ctx.on), objectPicks(ctx.on.doc ?? '')) ?? true); };
const clipRun = (on: { session: string; doc: string }, mode: 'below' | 'top' | 'release') => {
  const why = applyClipMask(on.session, on.doc, mode);
  if (why) throw new Error(why);
  return { mode };
};

export const commands = [
  defineCommand({
    id: 'designer.doc.list',
    title: 'List documents',
    description: 'The documents of the session, with which one is on screen (active).',
    args: none,
    effect: 'read',
    needs: ['session'],
    run: ({ on }) => {
      // check-commands: reads-active marks the document currently on screen.
      const active = A.activeDoc(on.session!)?.id;
      return A.sessionDocs(on.session!).map((d) => ({ id: d.id, name: d.name, width: d.width, height: d.height, layers: d.layers.length, active: d.id === active }));
    },
  }),
  docCommand({
    id: 'designer.doc.read',
    title: 'Read document',
    description: 'Size, active layer and layers (bottom first) of a document.',
    args: none,
    effect: 'read',
    undo: false,
    run: (on) => {
      const d = docOf(on);
      return {
        id: d.id, name: d.name, width: d.width, height: d.height, background: d.background,
        ...(d.meta ? { meta: d.meta } : {}),
        color: inspectDocColor(d),
        active_layer: d.activeLayerId ?? null,
        groups: liveGroups(d).map((g) => ({ id: g.id, name: g.name, ...(g.from ? { from: g.from } : {}) })),
        layers: d.layers.map(brief),
      };
    },
  }),
  defineCommand({
    id: 'designer.doc.new',
    title: 'New document',
    description: 'A blank document; it becomes the one on screen. Returns {doc}.',
    args: z.object({ width: side, height: side, name: z.string().min(1).max(80).optional(), background: hexColor.or(z.string().refine((v) => parseTokenAlias(v) !== null)).nullable().optional() }).strict(),
    effect: 'write',
    needs: ['session'],
    run: ({ on }, args) => {
      const doc = A.newBlankDoc(on.session!, { label: args.name ?? 'Design', width: args.width, height: args.height, ...(args.background !== undefined ? { background: args.background } : {}) });
      if (args.name) A.renameDoc(on.session!, doc.id, args.name);
      return { doc: doc.id };
    },
  }),
  defineCommand({
    id: 'designer.doc.ensure',
    title: 'Document to work on',
    description: 'The document on screen, or a new one (default 1080x1080) when there is none. Returns {doc}.',
    args: z.object({ width: side.optional(), height: side.optional() }).strict(),
    effect: 'write',
    needs: ['session'],
    debt: 'Reads the active document of the session (ensureDoc -> activeDoc).',
    run: ({ on }, args) => ({ doc: A.ensureDoc(on.session!, args.width && args.height ? { width: args.width, height: args.height } : undefined).id }),
  }),
  defineCommand({
    id: 'designer.doc.from_asset',
    title: 'Open image as document',
    description: 'A new document whose first layer is this image; the app moves to the Designer. Returns {doc}.',
    args: z.object({ asset: z.string().min(1) }).strict(),
    effect: 'write',
    needs: ['session'],
    debt: 'Changes the workspace on screen (openAssetInDesigner sets ui.workspace).',
    available: (_ctx, args) => {
      const asset = args?.asset ? useStore.getState().assets[args.asset] : undefined;
      if (args?.asset && !asset) return `No asset "${args.asset}".`;
      return asset && asset.kind !== 'image' ? 'Only an image can be opened as a document.' : true;
    },
    run: async ({ on }, args) => {
      const before = new Set(A.sessionDocs(on.session!).map((d) => d.id));
      await A.openAssetInDesigner(on.session!, args.asset);
      const made = A.sessionDocs(on.session!).find((d) => !before.has(d.id));
      if (!made) throw new Error('The image could not be opened.');
      return { doc: made.id };
    },
  }),
  docCommand({
    id: 'designer.doc.select',
    title: 'Show document',
    description: 'Puts this document on screen and loads its pixels.',
    args: none,
    effect: 'write',
    undo: false,
    run: (on) => A.selectDoc(on.session, on.doc),
  }),
  docCommand({
    id: 'designer.doc.rename',
    title: 'Rename document',
    args: z.object({ name: z.string().trim().min(1).max(80) }).strict(),
    effect: 'write',
    undo: false,
    run: (on, args) => A.renameDoc(on.session, on.doc, args.name),
  }),
  docCommand({
    id: 'designer.doc.set_meta',
    title: 'Set document metadata',
    description: 'Sets or clears structural document metadata (subtitle, author, subject, language) used by Outline and PDF export. Pass null or empty string to clear a field. One undo step.',
    args: z.object({
      subtitle: z.string().max(160).nullable().optional(),
      author: z.string().max(120).nullable().optional(),
      subject: z.string().max(240).nullable().optional(),
      language: z.string().max(24).nullable().optional(),
    }).strict(),
    effect: 'write',
    run: (on, args) => {
      A.setDocMeta(on.session, on.doc, args);
      return { meta: docOf(on).meta ?? null };
    },
  }),
  docCommand({
    id: 'designer.doc.delete',
    title: 'Move document to Trash',
    description: 'Moves the document to Trash (preserving pixels). Use designer.doc.restore to recover it.',
    args: none,
    effect: 'delete',
    undo: false,
    run: (on) => A.deleteDoc(on.session, on.doc),
  }),
  defineCommand({
    id: 'designer.doc.trash_list',
    title: 'List trashed documents',
    description: 'Lists soft-deleted documents in the session Trash (id, name, trashedAt) that can be restored.',
    needs: ['session'],
    args: none,
    effect: 'read',
    run: (ctx) => A.trashedDocs(ctx.on.session!).map((d) => ({ id: d.id, name: d.name, trashedAt: d.trashedAt })),
  }),
  defineCommand({
    id: 'designer.doc.restore',
    title: 'Restore document from Trash',
    description: 'Restores a soft-deleted document from the session Trash by id and selects it.',
    needs: ['session'],
    args: z.object({ doc: z.string().min(1).max(80) }).strict(),
    effect: 'write',
    run: (ctx, args) => {
      const restored = A.restoreTrashedDoc(ctx.on.session!, args.doc);
      if (!restored) throw new Error(`No trashed document with id "${args.doc}".`);
      return { id: restored.id, name: restored.name };
    },
  }),
  docCommand({
    id: 'designer.doc.undo',
    title: 'Undo',
    description: 'Takes back the last change of the document.',
    args: none,
    effect: 'write',
    undo: false,
    available: (ctx) => (canUndo(ctx.on.doc ?? '') ? true : 'Nothing to undo.'),
    run: (on) => A.undoDoc(on.session, on.doc),
  }),
  docCommand({
    id: 'designer.doc.redo',
    title: 'Redo',
    args: none,
    effect: 'write',
    undo: false,
    available: (ctx) => (canRedo(ctx.on.doc ?? '') ? true : 'Nothing to redo.'),
    run: (on) => A.redoDoc(on.session, on.doc),
  }),
  docCommand({
    id: 'designer.doc.export',
    title: 'Export document',
    description: 'Asks the browser to download the page in this format (default png). Only when the user asks for a file.',
    args: z.object({ format: z.enum(EXPORT_FORMATS).optional() }).strict(),
    effect: 'write',
    undo: false,
    run: (on, args) => A.exportDocFile(on.session, on.doc, args.format),
  }),
  docCommand({
    id: 'designer.doc.save_to_gallery',
    title: 'Save to Library',
    description: 'The page as a new image in the Library. Returns {asset}.',
    args: none,
    effect: 'write',
    undo: false,
    run: async (on) => {
      const asset = await A.saveDocToGallery(on.session, on.doc);
      if (!asset) throw new Error('The document could not be saved.');
      return { asset: asset.id };
    },
  }),
  docCommand({
    id: 'designer.doc.crop',
    title: 'Crop document',
    description: 'Crops the document page to (x, y, width, height) in document pixels, reversible in a single Undo step.',
    args: z.object({
      x: z.number().int().min(0),
      y: z.number().int().min(0),
      width: side,
      height: side,
    }).strict(),
    effect: 'write',
    run: (on, args) => {
      const err = cropCanvas(on.session, on.doc, { x: args.x, y: args.y, width: args.width, height: args.height });
      if (err) throw new Error(err);
      const d = docOf(on);
      return { doc: d.id, width: d.width, height: d.height };
    },
  }),
  docCommand({
    id: 'designer.group.create',
    title: 'Group layers',
    description: 'Puts these layers into a new group. Returns {group}.',
    args: z.object({ layers: z.array(layerRef).min(1).max(40), name: groupName.optional() }).strict(),
    effect: 'write',
    run: (on, args) => {
      const group = groupLayers(on.session, on.doc, args.layers, args.name, 1);
      if (!group) throw new Error('The layers could not be grouped.');
      return { group };
    },
  }),
  docCommand({
    id: 'designer.group.by_page',
    title: 'Group layers by page',
    description: 'Organizes all layers into one folder per Page (named after each page). One undo step. Returns {groups}.',
    args: none,
    effect: 'write',
    run: (on) => ({ groups: groupLayersByPage(on.session, on.doc) }),
  }),
  docCommand({
    id: 'designer.group.rename',
    title: 'Rename group',
    args: z.object({ group: layerRef, name: groupName }).strict(),
    effect: 'write',
    available: hasGroup,
    run: (on, args) => patchGroup(on.session, on.doc, args.group, { name: args.name }),
  }),
  docCommand({
    id: 'designer.group.ungroup',
    title: 'Ungroup layers',
    args: z.object({ group: layerRef }).strict(),
    effect: 'write',
    available: hasGroup,
    run: (on, args) => ungroup(on.session, on.doc, args.group),
  }),
  docCommand({
    id: 'designer.clip.below',
    title: 'Clip with object below',
    description: 'Shows the picked shapes only inside the outline of the shape directly below them (Inkscape Object > Clip).',
    args: none,
    effect: 'write',
    available: clipAvailable,
    run: (on) => clipRun(on, 'below'),
  }),
  docCommand({
    id: 'designer.clip.top',
    title: 'Clip with top object',
    description: 'The top-most picked shape becomes the clip path of the other picked shapes (Illustrator Make Clipping Mask).',
    args: none,
    effect: 'write',
    available: clipAvailable,
    run: (on) => clipRun(on, 'top'),
  }),
  docCommand({
    id: 'designer.clip.release',
    title: 'Release clipping',
    description: 'Releases the clipping of the picked shapes: they show whole again and the clip shape is a normal shape.',
    args: none,
    effect: 'write',
    available: clipAvailable,
    run: (on) => clipRun(on, 'release'),
  }),
];

export const GROUP_COMMANDS = ['designer.group.create', 'designer.group.by_page', 'designer.group.rename', 'designer.group.ungroup', 'designer.clip.below', 'designer.clip.top', 'designer.clip.release'] as const;

/**
 * Every exported action of `actions.ts`: the command that runs it, or (after "-") why it is not one. A test keeps
 * this list complete, so a new action cannot be added without deciding.
 */
export const DESIGNER_ACTIONS: Record<string, string> = {
  sessionDocs: 'designer.doc.list',
  activeDoc: 'designer.doc.list',
  getDoc: 'designer.doc.read',
  mutateDoc: '- takes a function: the plumbing under every write',
  addDoc: '- takes a whole document object; designer.doc.new and designer.doc.from_asset go through it',
  selectDoc: 'designer.doc.select',
  newBlankDoc: 'designer.doc.new',
  ensureDoc: 'designer.doc.ensure',
  renameDoc: 'designer.doc.rename',
  setDocMeta: 'designer.doc.set_meta',
  deleteDoc: 'designer.doc.delete',
  trashedDocs: 'designer.doc.trash_list',
  restoreTrashedDoc: 'designer.doc.restore',
  purgeTrashedDoc: '- Trash UI permanent delete (requires explicit user confirmation)',
  emptyDocTrash: '- Trash UI empty trash (requires explicit user confirmation)',
  assetCanvas: '- returns a canvas, not data',
  placeAsset: 'designer.layer.place_asset',
  placeAssetCanvas: '- places an already decoded canvas for a Library board',
  openAssetInDesigner: 'designer.doc.from_asset',
  addTextLayer: 'designer.layer.add_text',
  rebasePaintLayer: 'designer.layer.rebase_paint',
  addVectorLayer: 'designer.layer.add_shapes',
  addEmptyLayer: 'designer.layer.add',
  noticeSkippedLayer: '- a notice for the person drawing, with a button',
  ensurePaintLayer: 'designer.layer.ensure_paint',
  resolvePaintTarget: '- read-only target helper shared by ensurePaintLayer and StagePaintCommit',
  setActiveLayer: 'designer.layer.select',
  patchLayer: 'designer.layer.set',
  deleteLayer: 'designer.layer.delete',
  deleteLayers: 'designer.layer.delete',
  flattenLayers: 'designer.layer.flatten',
  mergeDown: 'designer.layer.merge_down',
  rasterizeLayer: 'designer.layer.rasterize',
  duplicateLayer: 'designer.layer.duplicate',
  moveLayer: 'designer.layer.move',
  reorderLayer: 'designer.layer.reorder',
  undoDoc: 'designer.doc.undo',
  redoDoc: 'designer.doc.redo',
  prunePicks: '- keeps picks consistent after a change; every write already runs it',
  layerToAsset: 'designer.layer.to_asset',
  replaceLayerPixels: 'designer.layer.replace_pixels',
  placeAboveLayer: 'designer.layer.place_above',
  exportDocFile: 'designer.doc.export',
  saveDocToGallery: 'designer.doc.save_to_gallery',
  applyLayerStep: '- runs one step of a plan; it ends in place_asset, add_text or add_shapes, which are commands',
};
