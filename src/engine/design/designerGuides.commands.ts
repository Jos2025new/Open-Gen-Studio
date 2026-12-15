import { z } from 'zod';
import { defineCommand } from '../commands/types';
import { setUi, useStore } from '../../store/store';
import { docCommand, docOf, hasTarget } from './commandKit';
import { clearGuides, guideCount, guidesAroundPage, guidesLocked as locked, GUIDES_LOCKED, placeGuide, removeGuide } from './guides';
import { applyGuideSet, guideSetById, guideSetIdByName, guideSetsOf, guidesOfSet, removeGuideSet, saveGuideSet } from './guideTemplates';
import { paintModeOf } from './paintMode';
import { clampGrid, GRID_MAX, GRID_MIN, snapOptsFor } from './snap';

/*
 * Ruler guides, guide sets and the page grid as commands (ADR 0030 parity), same engine functions as the Guides & rulers card
 * (guides.ts, snap.ts). Guide edits are one undo step; guide sets are Library templates (guideTemplates.ts); the grid lives in the UI settings, not in the document history.
 * Auto-discovered by commands/index.ts.
 */

const axis = z.enum(['x', 'y']);
const setName = z.string().trim().min(1).max(60);
const none = z.object({}).strict();
const DEFAULT_GRID = 50;

/** Lock guides (Guides & rulers card) also stops the commands that remove or replace guides. */
const LOCKED = `${GUIDES_LOCKED}: turn off Lock guides (Guides & rulers) first.`;
const mustUnlock = () => { if (locked()) throw new Error(LOCKED); };

/** A guide set named by `id` (the Library entry id, see list_sets) or, when only one set has it, by `name`. */
const setRef = z.object({ id: z.string().min(1).max(80).optional(), name: setName.optional() }).strict();
/** The entry id of the set the args name, or the reason it cannot be found. */
function setIdOf(args?: { id?: string; name?: string }): { id: string } | string {
  if (args?.id) return guideSetById(args.id) ? { id: args.id } : `No guide set with id "${args.id}".`;
  if (args?.name) return guideSetIdByName(args.name);
  return 'Give the id of the guide set (see designer.guide.list_sets), or its name.';
}
/** For `available`: the reason when the named set is not there (nothing named yet: true, `run` asks for it). */
const setThere = (args?: { id?: string; name?: string }): true | string => { if (!args?.id && !args?.name) return true; const r = setIdOf(args); return typeof r === 'string' ? r : true; };
const mustSet = (args: { id?: string; name?: string }): string => { const r = setIdOf(args); if (typeof r === 'string') throw new Error(r); return r.id; };

export const commands = [
  docCommand({
    id: 'designer.guide.list',
    title: 'List guides',
    description: 'The ruler guides of the document: axis "x" are vertical lines, "y" horizontal, positions in page px. Returns {x: number[], y: number[]}.',
    args: none,
    effect: 'read',
    undo: false,
    run: (on) => { const g = docOf(on).guides; return { x: g?.x ?? [], y: g?.y ?? [] }; },
  }),
  docCommand({
    id: 'designer.guide.add',
    title: 'Add guide',
    description: 'Adds a ruler guide: axis "x" a vertical line at that page x, "y" a horizontal line at that page y. Returns {index} (its place in that axis list).',
    args: z.object({ axis, at: z.number().finite() }).strict(),
    effect: 'write',
    run: (on, args) => { placeGuide(on.session, on.doc, args.axis, args.at); return { index: (docOf(on).guides?.[args.axis].length ?? 1) - 1 }; },
  }),
  docCommand({
    id: 'designer.guide.move',
    title: 'Move guide',
    description: 'Moves one ruler guide (the position in Guide properties) by axis and index (see designer.guide.list) to page px `to`. One undo step. Refused while guides are locked. Returns {index, to}.',
    args: z.object({ axis, index: z.number().int().min(0), to: z.number().finite() }).strict(),
    effect: 'write',
    available: (ctx, args) => {
      const t = hasTarget(ctx);
      if (t !== true) return t;
      if (locked()) return LOCKED;
      return args?.axis && args.index !== undefined && args.index >= (docOf(ctx.on).guides?.[args.axis].length ?? 0) ? `No ${args.axis} guide at index ${args.index}.` : true;
    },
    run: (on, args) => {
      mustUnlock();
      if (args.index >= (docOf(on).guides?.[args.axis].length ?? 0)) throw new Error(`No ${args.axis} guide at index ${args.index}.`);
      placeGuide(on.session, on.doc, args.axis, args.to, args.index);
      return { index: args.index, to: docOf(on).guides?.[args.axis][args.index] };
    },
  }),
  docCommand({
    id: 'designer.guide.remove',
    title: 'Remove guide',
    description: 'Removes one ruler guide by axis and index (see designer.guide.list). Refused while guides are locked.',
    args: z.object({ axis, index: z.number().int().min(0) }).strict(),
    effect: 'write',
    available: (ctx, args) => {
      const t = hasTarget(ctx);
      if (t !== true) return t;
      if (locked()) return LOCKED;
      const doc = docOf(ctx.on);
      return args?.axis && args.index !== undefined && args.index >= (doc.guides?.[args.axis].length ?? 0) ? `No ${args.axis} guide at index ${args.index}.` : true;
    },
    run: (on, args) => {
      mustUnlock();
      if (args.index >= (docOf(on).guides?.[args.axis].length ?? 0)) throw new Error(`No ${args.axis} guide at index ${args.index}.`);
      removeGuide(on.session, on.doc, args.axis, args.index);
      return { removed: true };
    },
  }),
  docCommand({
    id: 'designer.guide.clear',
    title: 'Clear guides',
    description: 'Removes every ruler guide of the document. Refused while guides are locked. Returns {removed} (how many).',
    args: none,
    effect: 'write',
    available: (ctx) => { const t = hasTarget(ctx); return t !== true ? t : locked() ? LOCKED : guideCount(docOf(ctx.on)) ? true : 'The document has no guides.'; },
    run: (on) => { mustUnlock(); const n = guideCount(docOf(on)); clearGuides(on.session, on.doc); return { removed: n }; },
  }),
  docCommand({
    id: 'designer.guide.around_page',
    title: 'Guides around page',
    description: 'Adds four guides on the page edges (left, right, top, bottom), skipping ones already there.',
    args: none,
    effect: 'write',
    run: (on) => { guidesAroundPage(on.session, on.doc); return { guides: guideCount(docOf(on)) }; },
  }),
  defineCommand({
    id: 'designer.guide.list_sets',
    title: 'List guide sets',
    description: 'The saved guide sets (guide templates kept in the Library). Returns {sets: [{id, name, x, y, width, height}]} (width/height: the page size they were saved on; applying scales them to the page).',
    args: none,
    effect: 'read',
    needs: [],
    run: async () => ({ sets: await Promise.all(guideSetsOf().map(async (s) => ({ id: s.id, name: s.name, ...(await guidesOfSet(s.id) ?? { x: [], y: [] }) }))) }),
  }),
  docCommand({
    id: 'designer.guide.save_set',
    title: 'Save guide set',
    description: 'Saves the guides of the document under a name (when exactly one set has that name, it saves a new version of it; else a new set). Returns {name}.',
    args: z.object({ name: setName }).strict(),
    effect: 'write',
    undo: false,
    available: (ctx) => { const t = hasTarget(ctx); return t !== true ? t : guideCount(docOf(ctx.on)) ? true : 'The document has no guides to save.'; },
    run: async (on, args) => {
      if (!(await saveGuideSet(on.session, docOf(on), args.name))) throw new Error('The document has no guides to save.');
      return { name: args.name };
    },
  }),
  docCommand({
    id: 'designer.guide.apply_set',
    title: 'Apply guide set',
    description: 'Replaces the document guides with a saved guide set, scaled to the page. Name it by `id` (see list_sets) or by `name` when only one set has it. One undo step. Refused while guides are locked. Returns {applied} (the id).',
    args: setRef,
    effect: 'write',
    available: (ctx, args) => { const t = hasTarget(ctx); return t !== true ? t : locked() ? LOCKED : setThere(args); },
    run: async (on, args) => {
      mustUnlock();
      const id = mustSet(args);
      if (!(await applyGuideSet(on.session, on.doc, id))) throw new Error('The set could not be applied.');
      return { applied: id };
    },
  }),
  defineCommand({
    id: 'designer.guide.remove_set',
    title: 'Remove guide set',
    description: 'Deletes a saved guide set from the Library. Name it by `id` (see list_sets) or by `name` when only one set has it. Returns {removed} (the id).',
    args: setRef,
    effect: 'write',
    needs: [],
    available: (_ctx, args) => setThere(args),
    run: async (_ctx, args) => {
      const id = mustSet(args);
      await removeGuideSet(id);
      return { removed: id };
    },
  }),
  docCommand({
    id: 'designer.grid.set',
    title: 'Page grid',
    description: `Shows or hides the page grid, sets its spacing (${GRID_MIN}-${GRID_MAX} page px) and turns snapping to it on or off for the document's mode (Drawing or Design). Turning snap on also turns general Snap on. Returns {show, size, snap}.`,
    args: z.object({ show: z.boolean().optional(), size: z.number().min(GRID_MIN).max(GRID_MAX).optional(), snap: z.boolean().optional() }).strict(),
    effect: 'write',
    undo: false,
    // check-commands: reads-active reads the grid and snap UI settings it changes; the document is the explicit target.
    run: (on, args) => {
      const doc = docOf(on), ui = useStore.getState().ui, mode = paintModeOf(doc);
      const size = args.size !== undefined ? clampGrid(args.size) : ui.gridSize ?? DEFAULT_GRID;
      if (args.show !== undefined) setUi({ showGrid: args.show });
      if (args.size !== undefined) setUi({ gridSize: size });
      const snap = snapOptsFor(doc, useStore.getState().ui.snapByMode);
      // Same rule as the Guides & rulers card: snapping saves the spacing in force, and keeps following a new spacing while on.
      if (args.snap !== undefined || (args.size !== undefined && snap.grid)) {
        const next = args.snap ?? Boolean(snap.grid);
        setUi((u) => ({ snapByMode: { ...u.snapByMode, [mode]: { ...snap, grid: next ? size : 0, ...(args.snap ? { on: true } : {}) } }, snapGrid: { ...u.snapGrid, [mode]: next } }));
      }
      const now = useStore.getState().ui;
      return { show: now.showGrid ?? false, size: now.gridSize ?? DEFAULT_GRID, snap: Boolean(snapOptsFor(doc, now.snapByMode).grid) };
    },
  }),
];
