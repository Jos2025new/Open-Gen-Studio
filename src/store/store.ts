import { normalizeAgentTitles } from '../engine/nodes/agentNames';
import { setGpuMode } from '../engine/gpu/gpuMode';
import { finishSpaceUi } from './spaceUi';
import { MAIN_THREAD, freshAgent, migrateAgents } from '../engine/agent/threads';
import { beginWipe, hasPendingWrite, idbStorage, MAX_GESTURE_WAIT_MS, saveNow } from './persistDriver';
export { MAX_GESTURE_WAIT_MS, saveNow };
import { pickUi, type PageUiPrefs } from './persistUi';
import { DEFAULT_STROKE_STYLE, DEFAULT_TEXT_STYLE, storeHooks } from '../engine/storeBindings';
import type { BrushPreset, BrushUi } from '../engine/design/brushPresets';
import type { SelectCombine } from '../engine/design/pixelSelection';
import type { DesignTool } from '../engine/design/rules';
import type { SelectShape } from '../engine/design/selectShape';
import type { SnapByMode, SnapGridByMode } from '../engine/design/snap';
import type { RulerKind, StrokeRuler } from '../engine/design/strokeRuler';
import { sessionLoadHooks } from '../lib/sessionLoadHooks';
import { mergePersistedState, type Persisted } from './mergePersistedState';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { uid } from '../lib/id';
import { stateDb, wipeLocalDatabases } from '../lib/idb';
import { holdsWriterLock, onWriterLockGranted } from '../lib/writerLock';
import { disk } from '../lib/disk';
import { logEvent } from '../lib/log';
import { LOCAL_IMAGE_REF, LOCAL_VIDEO_REF } from '../engine/providers/demo';
import type { ShapeSpec, StrokeStyle } from '../engine/types';
import { compactApprovalTickets, type ApprovalTicket } from '../engine/money/ticket';
import type {
  Asset,
  DesignDoc,
  FeedItem,
  Generation,
  Graph,
  MediaKind,
  Session,
  Subject,
  SpendEntry,
  TextStyle,
  Workspace,
} from '../engine/types';

// ------------------
// State shape

import type { CatalogState, CatalogStatus, ComposerState, Settings, Toast } from './storeTypes';
import type { Project } from './projects';
import type { ProjectDocument } from './documents';
import { ensureChatProfiles, type ChatProfile } from './chatProfileModel';
export type { CatalogState, CatalogStatus, ComposerState, Settings, Toast };
export type { Project, ProjectDocument, ChatProfile };

export interface UiState extends PageUiPrefs {
  workspace: Workspace;
  /** The Home view is showing instead of the workspace; any destination clears it. */
  home?: boolean;
  /** A Space (Panel + Board) shown over the workspace in place of Home; the workspace stays mounted. */
  space?: 'create' | 'tools';
  /** Transient return target captured when Home covers a Space or Omnicanvas so BackToWorkspace restores it. */
  homeReturn?: { space?: 'create' | 'tools'; omni?: boolean };
  /** The omnicanvas (a node canvas of the session's parts) shows over the workspace; not remembered across reloads. Any other destination clears it. */
  omni?: boolean;
  /** The operation selected in the Tools space. */
  toolOp?: import('../engine/types').OpId;
  /** An asset the Tools space starts with as its input (set by "Go" from the board). */
  toolAsset?: string;
  toolSeed?: import('./spaceUi').ToolSeed;
  textView?: string | null;
  /** Which Home section shows; set from outside to open Home on it (the Library icon of a Space). Default 'home'. */
  homeTab?: 'home' | 'projects' | 'sessions' | 'gallery';
  /** Active project shown inside the Projects view; null/undefined shows the Projects grid. */
  activeProjectId?: string | null;
  /** Unsent text in the Home prompt, per session (keyed by session id); kept across tabs and reloads, pruned of deleted sessions. */
  homeDrafts?: Record<string, string>;
  panel: 'gallery' | 'sessions' | 'spending' | null;
  panelExpanded: boolean;
  /** A category (a kind) Library opens on once; set from outside (Brand with no entries). */
  libraryCategory?: string;
  /** Currently active category inside the open Library panel (for sidebar active state). */
  activeLibraryCategory?: string;
  /** One-shot Brand Kit / Design System page to open directly in Library (KitPage). */
  libraryKitId?: string;
  /** `back`: the view to return to on close (a reference opened from inside the viewer). */
  lightbox: { assetIds: string[]; index: number; back?: { assetIds: string[]; index: number } } | null;
  /** Viewer details panel: closed by default, remembered for the current app session. */
  lightboxInfo?: boolean;
  /** Sketch editor: paint a node's image, or a mask for Edit region / Remove object. */
  sketch: { assetId: string; nodeId?: string; mode?: 'paint' | 'mask' } | null;
  toasts: Toast[];
  tool: DesignTool;
  /** Brush and eraser; the tip fields (hardness, pressure, texture, blend, Keep Opacity) are design/brushEngine.ts. */
  brush: BrushUi;
  /** Brush presets the user saved. */
  brushPresets?: BrushPreset[];
  /** Designer colors: recent and saved. */
  swatches?: { recent: string[]; saved: string[] };
  /** Color popover: the swatch sections the user left open (document, brand, a palette id). A UI preference only. */
  colorSections?: string[];
  /** Select shape. */
  selectShape?: SelectShape;
  /** Toolbox: last variant per family. */
  lastVariant?: Record<string, string>;
  /** Knife gap px; Fix overlaps mode. */
  cutGap?: number; /** Knife «Cut the document» (not saved: persistUi.ts lists what is). */ knifeDocument?: boolean; fixMode?: 'fill' | 'cut';
  /** Magic wand, like the bucket: color tolerance, grow, soft edge; how it combines; what it samples. */
  wand?: { threshold: number; expand: number; smooth: number; mode: SelectCombine; sample: 'layer' | 'all' };
  rulers?: boolean; showGuides?: boolean; lockGuides?: boolean;
  /** Page grid (Guides & rulers card): drawn when showGrid; spacing in page px. Snapping to it lives in snapByMode.grid. */
  showGrid?: boolean; gridSize?: number;
  /** The Snap to grid switch, saved so it survives a reload (snapByMode itself is not saved; mergePersistedState restores it). */
  snapGrid?: SnapGridByMode;
  /** Stroke ruler (SAI 2): the guide the brush follows, and the kind the Ruler tool places next (strokeRuler.ts). */
  strokeRuler?: StrokeRuler | null;
  strokeRulerKind?: RulerKind;
  /** Shape edit: Rx and Ry move together, as with Ctrl (ShapeKnots). */
  shapeLockRadii?: boolean;
  /** The help line above the Designer canvas (ToolHelp.tsx); on unless turned off. */
  toolHelp?: boolean;
  /** Designer bottom bar: toolbox or prompt box. */
  designerDock?: 'tools' | 'prompt'; promptHidden?: boolean;
  /** Ephemeral Designer canvas overlays: Before/After develop compare and interactive Live Crop. */
  designerBeforeAfter?: boolean;
  designerCropActive?: boolean;
  /** Infinite canvas page view toggles: clip rendering to page bounds, hide page outlines (both saved, see persistUi). */
  clipViewToPages?: boolean;
  hidePages?: boolean;
  stageBg?: string | null;
  /** Drag/resize pages on stage: a mode like an open transform, so it is not saved (a reload never opens into it). */
  editingPages?: boolean;
  /** Gradient tool (the main color is the brush color). */
  gradient?: { shape: 'linear' | 'radial'; mode: 'two' | 'fade'; color2: string; reverse?: boolean; opacity: number };
  /** Style of new Lineart strokes (editable afterwards per layer). */
  lineart: StrokeStyle;
  lineartMode?: 'draw' | 'edit';
  lineartInfluence?: number;
  /** Edit tool snapping, saved per mode: Drawing (off by default) and Design (on by default). Unset = that mode's default. */
  snapByMode?: SnapByMode;
  /** Edit tool: Ctrl-click picks more objects of the active layer (default) or more layers. */
  selectMode?: 'objects' | 'layers';
  /** Drawing on a layer with editable strokes: the choice the user saved (ADR 0016); 'ask' shows the prompt. */
  drawingChoice?: 'ask' | 'flatten' | 'design' | 'newLayer';
  /** Clicks act on the topmost layer under the pointer (Photoshop Auto-select); off by default. */
  autoSelect?: boolean;
  shape: { fill: string | null; stroke: string | null; strokeWidth: number; radius: number; sides?: number; bend?: number; primParams?: { inner?: number; round?: number; a0?: number; a1?: number } } & Pick<ShapeSpec, 'fillToken' | 'strokeToken' | 'radiusToken' | 'fillOpacity' | 'strokeOpacity' | 'rx' | 'ry' | 'join' | 'cap' | 'miter' | 'dash' | 'dashOffset' | 'paintOrder'>;
  text: TextStyle;
  /** True once the user explicitly chooses a text color (prevents auto-contrast from overriding their intentional choice). */
  textColorCustom?: boolean;
  threadOpen: boolean;
  settingsOpen: boolean;
  focusComposer: number;
}

export interface AppState {
  hydrated: boolean;
  settings: Settings;
  spentUsd: number;
  /** Itemized spending, newest last (capped at MAX_SPEND_LOG). */
  spendLog: SpendEntry[];
  /** Exact provider prices by request (engine/quotes.ts); null = no quote. Not persisted: prices change. */
  quotes: Record<string, number | null>;
  sessions: Record<string, Session>;
  activeSessionId: string;
  generations: Record<string, Generation>;
  /** Durable approval tickets and paid-send records (D+ money registry). */
  tickets: Record<string, ApprovalTicket>;
  assets: Record<string, Asset>;
  /** Saved characters, objects, products and styles, shared by every session (@Name). */
  library: Subject[];
  /** User-created project folders grouping sessions and Library items. */
  projects: Record<string, Project>;
  /** Imported or created documents (.md, .txt, .docx, .pdf, .svg) for Projects, Chat and Designer. */
  documents: Record<string, ProjectDocument>;
  /** Global Studio chat profiles, reusable across projects/sessions and invocable via @Name. */
  chatProfiles: Record<string, ChatProfile>;
  composer: ComposerState;
  catalog: CatalogState;
  ui: UiState;
}

// ------------------
// Defaults

export function emptyGraph(): Graph {
  return { nodes: [], edges: [] };
}

export function createSession(title = 'Untitled session'): Session {
  const now = Date.now();
  return {
    id: uid('ses'),
    title,
    titleLocked: false,
    createdAt: now,
    updatedAt: now,
    pinned: false,
    feed: [],
    graph: emptyGraph(),
    docs: [],
    activeDocId: null,
    agents: { [MAIN_THREAD]: freshAgent() },
    usage: { inputTokens: 0, outputTokens: 0, llmUsd: 0 },
  };
}

const firstSession = createSession();

/** The `ui` values a fresh app starts with (also what the Designer e2e specs reset to: cleanUi.ts). */
export const DEFAULT_UI: Pick<UiState, 'tool' | 'brush' | 'lineart' | 'shape' | 'text'> = {
  tool: 'move',
  brush: { size: 24, color: '#ffffff', opacity: 1 },
  lineart: { ...DEFAULT_STROKE_STYLE },
  shape: { fill: '#d4f25a', stroke: null, strokeWidth: 4, radius: 0 },
  text: { ...DEFAULT_TEXT_STYLE },
};

export const DEFAULT_SETTINGS: Settings = {
  keys: { openrouter: '', fal: '', nanogpt: '', atlas: '', nvidia: '', tavily: '' },
  localGateways: [],
  activeLocalGatewayId: '',
  activeHostAccountId: '',
  openrouterFreeOnly: false,
  notifications: { tabTitle: true },
  agent: { provider: 'offline', model: '', tier: 'normal', effort: 'medium' },
  guidedRounds: 2,
  budgetUsd: 25,
  budgetOn: true,
  ops: { edit: null, upscale: null, removeBg: null, video: null, videoUpscale: null, videoEdit: null, videoExtend: null, transcribe: null, editRegion: null, removeObject: null },
};

const initial: AppState = {
  hydrated: false,
  settings: DEFAULT_SETTINGS,
  spentUsd: 0,
  spendLog: [],
  quotes: {},
  sessions: { [firstSession.id]: firstSession },
  activeSessionId: firstSession.id,
  generations: {},
  tickets: {},
  assets: {},
  library: [],
  projects: {},
  documents: {},
  chatProfiles: ensureChatProfiles(),
  composer: {
    mode: 'agent',
    agentStyle: 'auto',
    skillId: null,
    workflowId: null,
    text: '',
    image: { modelRef: LOCAL_IMAGE_REF, settings: { aspect: '1:1', resolution: '1K', count: 1, advanced: {} } },
    video: { modelRef: LOCAL_VIDEO_REF, settings: { aspect: '16:9', resolution: '720p', duration: 5, count: 1, advanced: {} } },
    audio: { modelRef: '', settings: { count: 1, advanced: {} } },
    model3d: { modelRef: '', settings: { count: 1, advanced: {} } },
    attachments: [],
    videoLastFrame: null,
    videoCameraMove: null,
    editing: null,
    designerTarget: 'new',
    webResearch: false,
  },
  catalog: {
    models: {},
    schemas: {},
    status: { local: 'idle', openrouter: 'idle', fal: 'idle', nanogpt: 'idle', atlas: 'idle' },
    errors: {},
    llm: {},
    llmStatus: {},
    priceState: {},
  },
  ui: {
    workspace: 'chat',
    panel: null,
    panelExpanded: false,
    lightbox: null,
    lightboxInfo: false,
    sketch: null,
    toasts: [],
    ...DEFAULT_UI,
    threadOpen: false,
    settingsOpen: false,
    focusComposer: 0,
  },
};

export const useStore = create<AppState>()(
  persist(() => initial, {
    name: 'ogs-app',
    version: 1,
    storage: idbStorage,
    skipHydration: true, // hydrates when this tab holds the writer lock
    partialize: (s): Persisted => ({
      settings: s.settings,
      spentUsd: s.spentUsd,
      spendLog: s.spendLog,
      sessions: s.sessions,
      activeSessionId: s.activeSessionId,
      generations: s.generations,
      tickets: compactApprovalTickets(s.tickets, s.generations, s.sessions),
      assets: s.assets,
      library: s.library,
      projects: s.projects,
      documents: s.documents,
      chatProfiles: s.chatProfiles,
      composer: { ...s.composer, editing: undefined, webResearch: undefined } as Omit<ComposerState, 'editing'>,
      ui: pickUi(s.ui),
    }),
    merge: (persisted, current) => mergePersistedState(persisted, current, DEFAULT_SETTINGS, loadedSession),
    onRehydrateStorage: () => (state, error) => {
      if (error) console.error('State restore failed', error);
      setGpuMode(state?.settings?.gpuMode);
      useStore.setState({ hydrated: true });
    },
  }),
);

useStore.subscribe((st, prev) => {
  if (st.settings.gpuMode !== prev.settings.gpuMode) setGpuMode(st.settings.gpuMode);
});

onWriterLockGranted(() => void useStore.persist.rehydrate());

/** A loaded session: nodes migrated, threads folded from the old shapes (agent/threads.ts), agents idle. */
export function loadedSession(s: Session): Session {
  const m = migrateAgents(s);
  return { ...m, graph: normalizeAgentTitles(sessionLoadHooks.migrateGraph(m.graph)) };
}

export { legacySubjects } from './mergePersistedState';

// ------------------
// Mutators

const set = useStore.setState;
const get = useStore.getState;

export function activeSession(): Session {
  const s = get();
  return s.sessions[s.activeSessionId];
}

export function patchSession(id: string, fn: (s: Session) => Session): void {
  set((st) => {
    const cur = st.sessions[id];
    if (!cur) return {};
    return { sessions: { ...st.sessions, [id]: { ...fn(cur), updatedAt: Date.now() } } };
  });
}

export function appendFeed(sessionId: string, item: FeedItem): void {
  patchSession(sessionId, (s) => ({ ...s, feed: [...s.feed, item] }));
}

export function updateFeedItem<T extends FeedItem>(sessionId: string, itemId: string, patch: Partial<T> | ((item: T) => T)): void {
  patchSession(sessionId, (s) => ({
    ...s,
    feed: s.feed.map((f) => (f.id === itemId ? (typeof patch === 'function' ? patch(f as T) : ({ ...f, ...patch } as FeedItem)) : f)),
  }));
}

export function removeFeedItem(sessionId: string, itemId: string): void {
  patchSession(sessionId, (s) => ({ ...s, feed: s.feed.filter((f) => f.id !== itemId) }));
}

/** Drop or trim active deletion notices whose nodes are already back on the canvas (e.g. after Ctrl+Z or re-open). */
export function reconcileDeletionNotices(sessionId: string): void {
  const s = get().sessions[sessionId];
  if (!s) return;
  const live = new Set(s.graph.nodes.map((n) => n.id));
  let changed = false;
  const feed: FeedItem[] = [];
  for (const item of s.feed) {
    if (item.type !== 'notice' || !item.undoNodes || item.undone || !item.undoNodes.nodes.length) {
      feed.push(item);
      continue;
    }
    const remaining = item.undoNodes.nodes.filter((n) => !live.has(n.id));
    if (remaining.length === item.undoNodes.nodes.length) {
      feed.push(item);
      continue;
    }
    changed = true;
    if (!remaining.length) continue;
    const keepIds = new Set(remaining.map((n) => n.id));
    feed.push({
      ...item,
      text: `Deleted nodes: ${remaining.map((n) => n.data.title).join(', ')}. Results remain in the Library.`,
      undoNodes: { nodes: remaining, edges: item.undoNodes.edges.filter((e) => keepIds.has(e.source) || keepIds.has(e.target)) },
    });
  }
  if (changed) patchSession(sessionId, (cur) => ({ ...cur, feed }));
}

export function upsertGeneration(g: Generation): void {
  set((st) => ({ generations: { ...st.generations, [g.id]: g } }));
}

export function upsertTicket(ticket: ApprovalTicket): void {
  set((st) => {
    const tickets = { ...st.tickets, [ticket.id]: ticket };
    return { tickets: compactApprovalTickets(tickets, st.generations, st.sessions, 16) };
  });
}

export function removeTicket(id: string): void {
  set((st) => {
    if (!st.tickets[id]) return {};
    const tickets = { ...st.tickets };
    delete tickets[id];
    return { tickets };
  });
}

export function patchGeneration(id: string, patch: Partial<Generation>): void {
  set((st) => {
    const cur = st.generations[id];
    if (!cur) return {};
    return { generations: { ...st.generations, [id]: { ...cur, ...patch } } };
  });
}

export function addAssets(assets: Asset[]): void {
  set((st) => {
    const next = { ...st.assets };
    for (const a of assets) next[a.id] = a;
    return { assets: next };
  });
}

export function patchAsset(id: string, patch: Partial<Asset>): void {
  set((st) => (st.assets[id] ? { assets: { ...st.assets, [id]: { ...st.assets[id], ...patch } } } : {}));
}

export function setGraph(sessionId: string, fn: (g: Graph) => Graph): void {
  patchSession(sessionId, (s) => {
    const edited = fn(s.graph);
    // An invalid cable (ADR 0031) lasts until its consumer goes, its source comes back, or it is removed or repaired
    // explicitly (edit.ts): another cable on a multi-cable port never hides it.
    const live = edited.broken?.filter((b) => edited.nodes.some((n) => n.id === b.edge.target) && !edited.nodes.some((n) => n.id === b.edge.source));
    const graph = edited.broken && live?.length !== edited.broken.length ? { ...edited, broken: live?.length ? live : undefined } : edited;
    const problem = storeHooks.graphEditProblem(sessionId, s.graph, graph);
    if (problem) { queueMicrotask(() => toast(problem, 'error')); return s; }
    storeHooks.recordGraph(sessionId, s.graph, graph);
    return { ...s, graph };
  });
}

export function setDoc(sessionId: string, docId: string, fn: (d: DesignDoc) => DesignDoc): void {
  patchSession(sessionId, (s) => ({ ...s, docs: s.docs.map((d) => (d.id === docId ? fn(storeHooks.pinPaintMode(d)) : d)) }));
}

export function setComposer(patch: Partial<ComposerState> | ((c: ComposerState) => Partial<ComposerState>)): void {
  set((st) => ({ composer: { ...st.composer, ...(typeof patch === 'function' ? patch(st.composer) : patch) } }));
}

export function setComposerMedia(kind: MediaKind, patch: Partial<ComposerState['image']>): void {
  set((st) => ({ composer: { ...st.composer, [kind]: { ...st.composer[kind], ...patch } } }));
}

export function setUi(patch: Partial<UiState> | ((u: UiState) => Partial<UiState>)): void {
  set((st) => {
    const ui = { ...st.ui, ...(typeof patch === 'function' ? patch(st.ui) : patch) };
    finishSpaceUi(ui, st.ui);
    return { ui };
  });
}

export function setSettings(patch: Partial<Settings> | ((s: Settings) => Partial<Settings>)): void {
  set((st) => ({ settings: { ...st.settings, ...(typeof patch === 'function' ? patch(st.settings) : patch) } }));
}

export function setCatalog(patch: Partial<CatalogState> | ((c: CatalogState) => Partial<CatalogState>)): void {
  set((st) => ({ catalog: { ...st.catalog, ...(typeof patch === 'function' ? patch(st.catalog) : patch) } }));
}


import { toast } from './toasts';
export { toast, dismissToast } from './toasts';

// ------------------
// Sessions

export function newSession(opts?: { space?: 'chat' | 'node' | 'designer' | 'omni'; projectId?: string; title?: string; switchTo?: boolean }): string {
  const st0 = get();
  const targetSpace = opts?.space ?? st0.settings.defaultSpace ?? 'chat';
  const defaultProfileId = st0.settings.defaultProfileId;
  const validProjectId = opts?.projectId && Object.hasOwn(st0.projects, opts.projectId) ? opts.projectId : undefined;
  const s = createSession(opts?.title);
  s.openSpaces = [targetSpace];
  if (validProjectId) s.projectId = validProjectId;
  if (!validProjectId && defaultProfileId && defaultProfileId !== 'default' && st0.chatProfiles[defaultProfileId]) {
    s.profileId = defaultProfileId;
  } else if (validProjectId && !st0.projects[validProjectId]?.defaultProfileId && defaultProfileId && defaultProfileId !== 'default' && st0.chatProfiles[defaultProfileId]) {
    s.profileId = defaultProfileId;
  }
  const touchProject = (projects: typeof st0.projects) =>
    validProjectId && Object.hasOwn(projects, validProjectId)
      ? { ...projects, [validProjectId]: { ...projects[validProjectId], updatedAt: Date.now() } }
      : projects;
  if (opts?.switchTo === false) {
    set((st) => ({ sessions: { ...st.sessions, [s.id]: s }, projects: touchProject(st.projects) }));
    return s.id;
  }
  set((st) => ({
    sessions: { ...st.sessions, [s.id]: s },
    projects: touchProject(st.projects),
    activeSessionId: s.id,
    composer: { ...st.composer, videoLastFrame: null, videoCameraMove: null, webResearch: false },
    ui: {
      ...st.ui,
      home: false,
      space: undefined,
      panel: null,
      ...(targetSpace === 'omni' ? { omni: true } : { workspace: targetSpace, omni: false }),
    },
  }));
  return s.id;
}

export function selectSession(id: string): void {
  if (get().sessions[id]) {
    set((st) => ({
      activeSessionId: id,
      ...(st.composer.webResearch ? { composer: { ...st.composer, webResearch: false } } : {}),
    }));
  }
}

export function renameSession(id: string, title: string): void {
  const t = title.trim();
  if (!t) return;
  patchSession(id, (s) => ({ ...s, title: t, titleLocked: true }));
}

export function togglePinSession(id: string): void {
  patchSession(id, (s) => ({ ...s, pinned: !s.pinned }));
}

/** Titles sessions from the first request, unless the user renamed them. */
export function autoTitleSession(id: string, text: string): void {
  const s = get().sessions[id];
  if (!s || s.titleLocked || s.feed.some((f) => f.type === 'user')) return;
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return;
  const title = clean.length > 48 ? `${clean.slice(0, 47).replace(/\s\S*$/, '')}…` : clean;
  patchSession(id, (x) => ({ ...x, title: title.charAt(0).toUpperCase() + title.slice(1) }));
}

/** Delete every local database (state, media, caches) and reload. */
export async function wipeAllData(): Promise<void> {
  if (!holdsWriterLock()) return;
  beginWipe();
  await stateDb.del('ogs-app').catch(() => undefined);
  // The disk copy moves to data.bak-<date>: otherwise the next load would restore it, and nothing is lost for good.
  await disk.wipe();
  await wipeLocalDatabases();
  location.reload();
}

// Another tab saved newer work after this one loaded: this tab stops sending to the disk and says so; its browser copy stays.
disk.onStateConflict(() => {
  // The trail says when a tab saved an older state over a newer one (seen 2026-10-03, T5).
  logEvent('save-conflict', { at: new Date().toISOString(), sessions: Object.keys(get().sessions).length });
  toast('Another tab saved newer work. This tab is out of date and no longer saves: reload it to continue.', 'error', 24 * 3600_000);
});


/** Detached Designer state, exposed only on the sandbox port; no actions or credentials. */
if (typeof window !== 'undefined' && window.location?.port === '5183') {
  Object.assign(window, { __OGS_TEST__: () => {
    const state = useStore.getState(), session = state.sessions[state.activeSessionId];
    const doc = session?.docs.find((d) => d.id === session.activeDocId) ?? session?.docs[0];
    const info = storeHooks.designerTestInfo(doc?.id);
    return JSON.parse(JSON.stringify({
      hydrated: state.hydrated,
      sessionId: session?.id,
      document: doc ? { id: doc.id, width: doc.width, height: doc.height, background: doc.background,
        layers: doc.layers, groups: doc.groups ?? [], activeLayerId: doc.activeLayerId } : null,
      selection: info.selection,
      history: info.history,
      saving: { state: hasPendingWrite(), raster: info.raster },
    }));
  } });
}
