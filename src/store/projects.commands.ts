import { z } from 'zod';
import { defineCommand } from '../engine/commands/types';
import { assignDocumentsToProject } from './documents';
import {
  assignAssetsToProject,
  assignLibraryItemsToProject,
  assignSessionsToProject,
  computeProjectSummaries,
  createProject,
  deleteProject,
  queryProjectItems,
  updateProject,
  type ProjectIconId,
} from './projects';
import { useStore } from './store';

/* Projects as commands (ADR 0030 parity): list, inspect, create, edit, delete and organize sessions/assets/library/docs. */

const id = z.string().min(1).max(80);
const ids = z.array(id).min(1).max(200);
const name = z.string().trim().min(1).max(80);
const description = z.string().max(240);
const color = z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
const icon = z.enum([
  'folder', 'sparkles', 'palette', 'camera', 'film', 'music', 'box', 'pen-tool',
  'layers', 'book-open', 'lightbulb', 'star', 'tag', 'flag', 'zap', 'layout-grid',
]);
const hasOwn = (obj: Record<string, unknown>, key: string) => Object.hasOwn(obj, key);
const projectExists = (projectId: string | null | undefined) =>
  projectId == null ? true : hasOwn(useStore.getState().projects, projectId) ? true : `No project "${projectId}".`;

export const commands = [
  defineCommand({
    id: 'projects.list',
    title: 'List projects',
    description: 'Lists every project with its id, name, description, color, icon and item counts.',
    args: z.object({}).strict(),
    effect: 'read',
    run: () => {
      const st = useStore.getState();
      const summaries = computeProjectSummaries(st.projects, st.sessions, st.assets, st.library, st.documents);
      return Object.values(st.projects)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((p) => {
          const s = summaries.get(p.id);
          return {
            id: p.id,
            name: p.name,
            ...(p.description ? { description: p.description } : {}),
            ...(p.color ? { color: p.color } : {}),
            ...(p.icon ? { icon: p.icon } : {}),
            sessions: s?.sessionCount ?? 0,
            assets: s?.assetCount ?? 0,
            library: s?.libraryCount ?? 0,
            total: s?.totalCount ?? 0,
          };
        });
    },
  }),
  defineCommand({
    id: 'projects.items',
    title: 'List project items',
    description: 'Lists sessions, documents, assets and library items inside a project, with optional text search.',
    args: z.object({ id, query: z.string().max(120).optional() }).strict(),
    effect: 'read',
    available: (_ctx, args) => (args?.id ? projectExists(args.id) : true),
    run: (_ctx, args) => {
      const st = useStore.getState();
      const { projSessions, projDocs, projAssets, projLibrary } = queryProjectItems(
        args.id,
        { sessions: st.sessions, assets: st.assets, library: st.library, documents: st.documents },
        { query: args.query },
      );
      return {
        sessions: projSessions.map((s) => ({ id: s.id, title: s.title, openSpaces: s.openSpaces ?? [] })),
        documents: projDocs.map((d) => ({ id: d.id, name: d.name, format: d.format, pageCount: d.pageCount })),
        assets: projAssets.map((a) => ({ id: a.id, kind: a.kind, name: a.name ?? '' })),
        library: projLibrary.map((l) => ({ id: l.id, name: l.name, kind: l.kind })),
      };
    },
  }),
  defineCommand({
    id: 'projects.create',
    title: 'Create project',
    description: 'Creates a project folder to organize sessions, assets, library items and documents. Returns {project}.',
    args: z.object({
      name,
      description: description.optional(),
      color: color.optional(),
      icon: icon.optional(),
    }).strict(),
    effect: 'write',
    run: (_ctx, args) => {
      const p = createProject({
        name: args.name,
        description: args.description,
        color: args.color,
        icon: args.icon as ProjectIconId | undefined,
      });
      return { project: p.id, name: p.name };
    },
  }),
  defineCommand({
    id: 'projects.update',
    title: 'Update project',
    description: 'Updates a project name, description, color or icon (pass null to clear optional fields).',
    args: z.object({
      id,
      name: name.optional(),
      description: description.nullable().optional(),
      color: color.nullable().optional(),
      icon: icon.nullable().optional(),
    }).strict(),
    effect: 'write',
    available: (_ctx, args) => (args?.id ? projectExists(args.id) : true),
    run: (_ctx, args) => {
      const patch: Partial<{ name: string; description: string | undefined; color: string | undefined; icon: ProjectIconId | undefined }> = {};
      if (args.name !== undefined) patch.name = args.name;
      if (args.description !== undefined) patch.description = args.description ?? undefined;
      if (args.color !== undefined) patch.color = args.color ?? undefined;
      if (args.icon !== undefined) patch.icon = (args.icon ?? undefined) as ProjectIconId | undefined;
      updateProject(args.id, patch);
      const next = useStore.getState().projects[args.id];
      return { project: args.id, name: next?.name ?? '' };
    },
  }),
  defineCommand({
    id: 'projects.delete',
    title: 'Delete project',
    description: 'Deletes a project folder. Its sessions, assets, library items and documents are kept ungrouped.',
    args: z.object({ id }).strict(),
    effect: 'delete',
    available: (_ctx, args) => (args?.id ? projectExists(args.id) : true),
    run: (_ctx, args) => {
      deleteProject(args.id);
      return { deleted: args.id };
    },
  }),
  defineCommand({
    id: 'projects.assign_sessions',
    title: 'Move sessions to project',
    description: 'Assigns 1 to 200 visible sessions to a project (or pass projectId: null to remove them from their project).',
    args: z.object({ sessions: ids, projectId: id.nullable() }).strict(),
    effect: 'write',
    available: (_ctx, args) => {
      const p = projectExists(args?.projectId);
      if (p !== true) return p;
      const st = useStore.getState();
      const missing = args?.sessions?.find((sid) => !hasOwn(st.sessions, sid) || st.sessions[sid].hidden);
      return missing ? `No visible session "${missing}".` : true;
    },
    run: (_ctx, args) => {
      const unique = [...new Set(args.sessions)];
      assignSessionsToProject(unique, args.projectId);
      return { count: unique.length, projectId: args.projectId };
    },
  }),
  defineCommand({
    id: 'projects.assign_assets',
    title: 'Move assets to project',
    description: 'Assigns 1 to 200 assets to a project (or pass projectId: null to remove them from their project).',
    args: z.object({ assets: ids, projectId: id.nullable() }).strict(),
    effect: 'write',
    available: (_ctx, args) => {
      const p = projectExists(args?.projectId);
      if (p !== true) return p;
      const st = useStore.getState();
      const missing = args?.assets?.find((aid) => !hasOwn(st.assets, aid));
      return missing ? `No asset "${missing}".` : true;
    },
    run: (_ctx, args) => {
      const unique = [...new Set(args.assets)];
      assignAssetsToProject(unique, args.projectId);
      return { count: unique.length, projectId: args.projectId };
    },
  }),
  defineCommand({
    id: 'projects.assign_library',
    title: 'Move library items to project',
    description: 'Assigns 1 to 200 library items to a project (or pass projectId: null to remove them from their project).',
    args: z.object({ items: ids, projectId: id.nullable() }).strict(),
    effect: 'write',
    available: (_ctx, args) => {
      const p = projectExists(args?.projectId);
      if (p !== true) return p;
      const known = new Set(useStore.getState().library.map((x) => x.id));
      const missing = args?.items?.find((lid) => !known.has(lid));
      return missing ? `No library item "${missing}".` : true;
    },
    run: (_ctx, args) => {
      const unique = [...new Set(args.items)];
      assignLibraryItemsToProject(unique, args.projectId);
      return { count: unique.length, projectId: args.projectId };
    },
  }),
  defineCommand({
    id: 'projects.assign_documents',
    title: 'Move documents to project',
    description: 'Assigns 1 to 200 project documents to a project (or pass projectId: null to remove them from their project).',
    args: z.object({ documents: ids, projectId: id.nullable() }).strict(),
    effect: 'write',
    available: (_ctx, args) => {
      const p = projectExists(args?.projectId);
      if (p !== true) return p;
      const st = useStore.getState();
      const missing = args?.documents?.find((did) => !hasOwn(st.documents, did));
      return missing ? `No document "${missing}".` : true;
    },
    run: (_ctx, args) => {
      const unique = [...new Set(args.documents)];
      assignDocumentsToProject(unique, args.projectId);
      return { count: unique.length, projectId: args.projectId };
    },
  }),
];
