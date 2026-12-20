import { uid } from '../lib/id';
import type { Asset, Session, Subject } from '../engine/types';
import type { ProjectDocument } from './documents';
import { createSession, useStore } from './store';
import { toast } from './toasts';
import { visibleSessions } from './spaceSession';
import { isListed } from '../lib/assetFilter';

/**
 * Projects (folders grouping sessions and Library items).
 * `projectId` is declared via module augmentation (engine/types.ts is size-capped).
 * Every session, asset or saved library item belongs to at most one project at a time.
 */
declare module '../engine/types' {
  interface Session { projectId?: string }
  interface Asset { projectId?: string }
  interface Subject { projectId?: string }
}

export type ProjectIconId =
  | 'folder'
  | 'sparkles'
  | 'palette'
  | 'camera'
  | 'film'
  | 'music'
  | 'box'
  | 'pen-tool'
  | 'layers'
  | 'book-open'
  | 'lightbulb'
  | 'star'
  | 'tag'
  | 'flag'
  | 'zap'
  | 'layout-grid';

export interface Project {
  id: string;
  name: string;
  description?: string;
  /** Hex color (e.g. `#3b82f6`). Undefined uses the default neutral folder appearance. */
  color?: string;
  /** Optional icon identifier; undefined renders no extra icon badge. */
  icon?: ProjectIconId;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectColorPreset {
  id: string;
  label: string;
  value?: string;
}

export const PROJECT_COLOR_PRESETS: readonly ProjectColorPreset[] = [
  { id: 'default', label: 'Default', value: undefined },
  { id: 'blue', label: 'Blue', value: '#3b82f6' },
  { id: 'indigo', label: 'Indigo', value: '#6366f1' },
  { id: 'violet', label: 'Violet', value: '#8b5cf6' },
  { id: 'rose', label: 'Rose', value: '#ec4899' },
  { id: 'amber', label: 'Amber', value: '#f59e0b' },
  { id: 'emerald', label: 'Emerald', value: '#10b981' },
  { id: 'teal', label: 'Teal', value: '#14b8a6' },
  { id: 'slate', label: 'Slate', value: '#64748b' },
];

const HEX_COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function normalizeProjectColor(color?: string | null): string | undefined {
  if (!color) return undefined;
  const trimmed = color.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toLowerCase() : undefined;
}

const MAX_NAME = 80;
const MAX_DESC = 240;

function cleanName(raw?: string): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
}

function cleanDesc(raw?: string): string | undefined {
  const s = (raw ?? '').trim().slice(0, MAX_DESC);
  return s || undefined;
}

export function createProject(input: {
  name: string;
  description?: string;
  color?: string;
  icon?: ProjectIconId;
}): Project {
  const now = Date.now();
  const project: Project = {
    id: uid('prj'),
    name: cleanName(input.name) || 'Untitled project',
    description: cleanDesc(input.description),
    color: normalizeProjectColor(input.color),
    icon: input.icon || undefined,
    createdAt: now,
    updatedAt: now,
  };
  useStore.setState((st) => ({
    projects: { ...st.projects, [project.id]: project },
  }));
  return project;
}

export function updateProject(
  id: string,
  patch: Partial<Pick<Project, 'name' | 'description' | 'color' | 'icon'>>,
): void {
  useStore.setState((st) => {
    const cur = st.projects[id];
    if (!cur) return {};
    const next: Project = {
      ...cur,
      name: 'name' in patch ? (cleanName(patch.name) || cur.name) : cur.name,
      description: 'description' in patch ? cleanDesc(patch.description) : cur.description,
      color: 'color' in patch ? normalizeProjectColor(patch.color) : cur.color,
      icon: 'icon' in patch ? (patch.icon || undefined) : cur.icon,
      updatedAt: Date.now(),
    };
    return { projects: { ...st.projects, [id]: next } };
  });
}

/** Delete a project without deleting its sessions or library items; their `projectId` is cleared. */
export function deleteProject(id: string): void {
  useStore.setState((st) => {
    if (!st.projects[id]) return {};
    const { [id]: _removed, ...projects } = st.projects;
    const sessions = Object.fromEntries(
      Object.entries(st.sessions).map(([sid, s]) => (s.projectId === id ? [sid, { ...s, projectId: undefined }] : [sid, s])),
    );
    const assets = Object.fromEntries(
      Object.entries(st.assets).map(([aid, a]) => (a.projectId === id ? [aid, { ...a, projectId: undefined }] : [aid, a])),
    );
    const library = st.library.map((item) => (item.projectId === id ? { ...item, projectId: undefined } : item));
    const documents = Object.fromEntries(
      Object.entries(st.documents).map(([did, d]) => (d.projectId === id ? [did, { ...d, projectId: undefined }] : [did, d])),
    );
    const ui = st.ui.activeProjectId === id ? { ...st.ui, activeProjectId: null } : st.ui;
    return { projects, sessions, assets, library, documents, ui };
  });
}

function touchProjects(projects: Record<string, Project>, ids: Array<string | null | undefined>): Record<string, Project> {
  const now = Date.now();
  let changed = false;
  const next = { ...projects };
  for (const id of ids) {
    if (id && next[id]) {
      next[id] = { ...next[id], updatedAt: now };
      changed = true;
    }
  }
  return changed ? next : projects;
}

function notify(text: string): void {
  if (typeof window !== 'undefined') toast(text, 'success');
}

export function assignSessionsToProject(sessionIds: string[], projectId: string | null): void {
  if (!sessionIds.length) return;
  const picked = new Set(sessionIds);
  const st = useStore.getState();
  const target = projectId ? st.projects[projectId] : null;
  if (projectId && !target) return;
  const touched = new Set<string | null | undefined>([projectId]);
  const sessions = Object.fromEntries(
    Object.entries(st.sessions).map(([id, s]) => {
      if (!picked.has(id) || s.hidden) return [id, s];
      touched.add(s.projectId);
      return [id, { ...s, projectId: projectId ?? undefined }];
    }),
  );
  useStore.setState({
    sessions,
    projects: touchProjects(st.projects, [...touched]),
  });
  const count = sessionIds.length;
  notify(
    target
      ? `${count === 1 ? 'Session' : `${count} sessions`} moved to “${target.name}”.`
      : `${count === 1 ? 'Session' : `${count} sessions`} removed from project.`,
  );
}

export function assignAssetsToProject(assetIds: string[], projectId: string | null): void {
  if (!assetIds.length) return;
  const picked = new Set(assetIds);
  const st = useStore.getState();
  const target = projectId ? st.projects[projectId] : null;
  if (projectId && !target) return;
  const touched = new Set<string | null | undefined>([projectId]);
  const assets = Object.fromEntries(
    Object.entries(st.assets).map(([id, a]) => {
      if (!picked.has(id)) return [id, a];
      touched.add(a.projectId);
      return [id, { ...a, projectId: projectId ?? undefined }];
    }),
  );
  useStore.setState({
    assets,
    projects: touchProjects(st.projects, [...touched]),
  });
  const count = assetIds.length;
  notify(
    target
      ? `${count === 1 ? 'File' : `${count} files`} moved to “${target.name}”.`
      : `${count === 1 ? 'File' : `${count} files`} removed from project.`,
  );
}

export function assignLibraryItemsToProject(subjectIds: string[], projectId: string | null): void {
  if (!subjectIds.length) return;
  const picked = new Set(subjectIds);
  const st = useStore.getState();
  const target = projectId ? st.projects[projectId] : null;
  if (projectId && !target) return;
  const touched = new Set<string | null | undefined>([projectId]);
  const library = st.library.map((item) => {
    if (!picked.has(item.id)) return item;
    touched.add(item.projectId);
    return { ...item, projectId: projectId ?? undefined };
  });
  useStore.setState({
    library,
    projects: touchProjects(st.projects, [...touched]),
  });
  const count = subjectIds.length;
  notify(
    target
      ? `${count === 1 ? 'Item' : `${count} items`} moved to “${target.name}”.`
      : `${count === 1 ? 'Item' : `${count} items`} removed from project.`,
  );
}

/** Create a brand-new session already linked to a project (if it exists) and activate it. */
export function newSessionInProject(projectId: string, title?: string): string {
  const validProjectId = useStore.getState().projects[projectId] ? projectId : undefined;
  const s = { ...createSession(title), ...(validProjectId ? { projectId: validProjectId } : {}) };
  useStore.setState((st) => ({
    sessions: { ...st.sessions, [s.id]: s },
    activeSessionId: s.id,
    projects: validProjectId ? touchProjects(st.projects, [validProjectId]) : st.projects,
    composer: { ...st.composer, videoLastFrame: null, videoCameraMove: null },
  }));
  return s.id;
}

export interface ProjectSummary {
  sessionCount: number;
  assetCount: number;
  libraryCount: number;
  totalCount: number;
  /** Up to 3 visual preview asset IDs (images/videos) to peek out of the folder card. */
  previewAssetIds: string[];
  /** Distinct file/item tags (e.g. IMG, VID, AUD, 3D, SES) for compact badges when no thumbnails exist. */
  kindBadges: string[];
}

/** Compute counts and visual previews for every project in one pass. */
export const EMPTY_PROJECT_SUMMARY: ProjectSummary = {
  sessionCount: 0,
  assetCount: 0,
  libraryCount: 0,
  totalCount: 0,
  previewAssetIds: [],
  kindBadges: [],
};

/** Single source of truth for listing and filtering items inside a project (shared by ProjectDetailView & SessionsBrowse). */
export function queryProjectItems(
  projectId: string,
  data: {
    sessions: Record<string, Session>;
    assets: Record<string, Asset>;
    library: Subject[];
    documents: Record<string, ProjectDocument>;
  },
  opts: { query?: string; sort?: { by: 'date' | 'name'; asc: boolean }; fileType?: string } = {},
) {
  const needle = (opts.query ?? '').trim().toLowerCase();
  const by = opts.sort?.by ?? 'date';
  const dir = opts.sort?.asc ? 1 : -1;
  const fileType = opts.fileType ?? 'all';

  const projSessions = visibleSessions(data.sessions)
    .filter((s) => s.projectId === projectId && !s.archived && !s.userHidden)
    .filter((s) => !needle || s.title.toLowerCase().includes(needle))
    .sort((a, b) => (by === 'name' ? dir * a.title.localeCompare(b.title) : dir * (a.updatedAt - b.updatedAt)));

  const projDocs = Object.values(data.documents)
    .filter((d) => d.projectId === projectId)
    .filter((d) => !needle || d.name.toLowerCase().includes(needle) || d.format.includes(needle) || d.text.toLowerCase().includes(needle))
    .sort((a, b) => (by === 'name' ? dir * a.name.localeCompare(b.name) : dir * (a.updatedAt - b.updatedAt)));

  const projAssets = Object.values(data.assets)
    .filter((a) => a.projectId === projectId && isListed(a) && !a.userHidden && (fileType === 'all' || a.kind === fileType))
    .filter((a) => !needle || (a.name ?? a.kind).toLowerCase().includes(needle))
    .sort((a, b) => (by === 'name' ? dir * (a.name ?? a.kind).localeCompare(b.name ?? b.kind) : dir * (a.createdAt - b.createdAt)));

  const projLibrary = data.library
    .filter((item) => item.projectId === projectId && !item.userHidden)
    .filter((item) => !needle || item.name.toLowerCase().includes(needle))
    .sort((a, b) => (by === 'name' ? dir * a.name.localeCompare(b.name) : 0));

  return { projSessions, projDocs, projAssets, projLibrary };
}

export function computeProjectSummaries(
  projects: Record<string, Project>,
  sessions: Record<string, Session>,
  assets: Record<string, Asset>,
  library: Subject[],
  documents: Record<string, ProjectDocument> = {},
): Map<string, ProjectSummary> {
  const map = new Map<string, ProjectSummary>();
  const ensure = (id: string): ProjectSummary => {
    let entry = map.get(id);
    if (!entry) {
      entry = { sessionCount: 0, assetCount: 0, libraryCount: 0, totalCount: 0, previewAssetIds: [], kindBadges: [] };
      map.set(id, entry);
    }
    return entry;
  };
  for (const id of Object.keys(projects)) ensure(id);

  const badgesByProject = new Map<string, Set<string>>();
  const addBadge = (pid: string, label: string) => {
    let set = badgesByProject.get(pid);
    if (!set) {
      set = new Set();
      badgesByProject.set(pid, set);
    }
    set.add(label);
  };
  const pushPreview = (entry: ProjectSummary, assetId?: string) => {
    if (!assetId || entry.previewAssetIds.length >= 3 || entry.previewAssetIds.includes(assetId)) return;
    const a = assets[assetId];
    if (a && (a.kind === 'image' || a.kind === 'video')) entry.previewAssetIds.push(assetId);
  };

  // Linked assets (newest first)
  const sortedAssets = Object.values(assets).sort((a, b) => b.createdAt - a.createdAt);
  const latestVisualBySession = new Map<string, string>();
  for (const a of sortedAssets) {
    if (!a.userHidden && !latestVisualBySession.has(a.sessionId) && (a.kind === 'image' || a.kind === 'video')) {
      latestVisualBySession.set(a.sessionId, a.id);
    }
    if (!a.projectId || !projects[a.projectId] || a.userHidden || !isListed(a)) continue;
    const entry = ensure(a.projectId);
    entry.assetCount++;
    entry.totalCount++;
    pushPreview(entry, a.id);
    addBadge(a.projectId, a.kind === 'image' ? 'IMG' : a.kind === 'video' ? 'VID' : a.kind === 'audio' ? 'AUD' : '3D');
  }

  // Linked library items
  for (const item of library) {
    if (!item.projectId || !projects[item.projectId] || item.userHidden) continue;
    const entry = ensure(item.projectId);
    entry.libraryCount++;
    entry.totalCount++;
    pushPreview(entry, item.frontalAssetId ?? item.refAssetIds[0] ?? item.videoAssetId);
    addBadge(item.projectId, 'LIB');
  }

  // Linked documents (.md, .txt, .docx, .pdf, .svg)
  for (const doc of Object.values(documents)) {
    if (!doc.projectId || !projects[doc.projectId]) continue;
    const entry = ensure(doc.projectId);
    entry.libraryCount++;
    entry.totalCount++;
    addBadge(doc.projectId, doc.format.toUpperCase());
  }

  // Linked sessions (newest first)
  const visSessions = visibleSessions(sessions).filter((s) => !s.archived && !s.userHidden).sort((a, b) => b.updatedAt - a.updatedAt);
  for (const s of visSessions) {
    if (!s.projectId || !projects[s.projectId]) continue;
    const entry = ensure(s.projectId);
    entry.sessionCount++;
    entry.totalCount++;
    pushPreview(entry, latestVisualBySession.get(s.id));
    addBadge(s.projectId, 'SES');
  }

  for (const [pid, set] of badgesByProject) {
    const entry = map.get(pid);
    if (entry) entry.kindBadges = [...set].slice(0, 3);
  }
  return map;
}
