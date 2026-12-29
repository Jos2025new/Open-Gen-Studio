import { compactApprovalTickets } from '../engine/money/ticket';
import type { DesignDoc, Session, Subject } from '../engine/types';
import { keptDrafts } from './homeDrafts';
import { sessionLoadHooks } from '../lib/sessionLoadHooks';
import { restoreSnapGrid, sanitizeUi, type PersistedUi } from './persistUi';
import type { AppState } from './store';
import type { ComposerState, Settings } from './storeTypes';
import { ensureChatProfiles } from './chatProfileModel';

export type Persisted = Pick<AppState, 'settings' | 'spentUsd' | 'spendLog' | 'sessions' | 'activeSessionId' | 'generations' | 'tickets' | 'assets' | 'library' | 'projects' | 'documents' | 'chatProfiles'> & {
  composer: Omit<ComposerState, 'editing'>;
  ui: PersistedUi;
};

export function mergePersistedState(
  persisted: unknown,
  current: AppState,
  defaults: Settings,
  loadedSession: (session: Session) => Session,
): AppState {
  const p = (persisted ?? {}) as Partial<Persisted>;
  const restored = p.sessions && Object.keys(p.sessions).length ? p.sessions : current.sessions;
  // A reload interrupts agent calls; nodes saved at an older descriptor version are migrated.
  const sessions = Object.fromEntries(Object.entries(restored).map(([id, s]) => [id, loadedSession(withSanePages(s))]));
  const activeSessionId = p.activeSessionId && sessions[p.activeSessionId] && !sessions[p.activeSessionId].hidden ? p.activeSessionId : Object.keys(sessions).find((id) => !sessions[id].hidden) ?? Object.keys(sessions)[0];
  const assets = p.assets ?? {};
  const generations = p.generations ?? {};
  const ui = restoreSnapGrid(sanitizeUi({ ...current.ui, ...p.ui, homeDrafts: keptDrafts(p.ui?.homeDrafts, sessions) }));
  // Home and a Space never show together; a missing tool input is dropped.
  if (ui.home && ui.space) ui.home = false;
  if (ui.toolAsset && !assets[ui.toolAsset]) ui.toolAsset = undefined;
  return {
    ...current,
    settings: {
      ...defaults,
      ...p.settings,
      keys: { ...defaults.keys, ...p.settings?.keys },
      agent: { ...defaults.agent, ...p.settings?.agent },
      ops: { ...defaults.ops, ...p.settings?.ops },
      notifications: { ...defaults.notifications, ...p.settings?.notifications },
    },
    spentUsd: p.spentUsd ?? 0,
    spendLog: p.spendLog ?? [],
    sessions,
    activeSessionId,
    generations,
    tickets: compactApprovalTickets(p.tickets ?? {}, generations, sessions),
    assets,
    library: p.library ?? legacySubjects(restored),
    projects: p.projects ?? {},
    documents: p.documents ?? {},
    chatProfiles: ensureChatProfiles(p.chatProfiles),
    composer: {
      ...current.composer,
      ...p.composer,
      text: p.composer?.text && !p.composer.text.trim() ? '' : (p.composer?.text ?? current.composer.text),
      editing: null,
      webResearch: false,
    },
    ui,
  };
}

/** Before the global library, subjects lived in each session: copied once (first name wins); sessions keep theirs. */
export function legacySubjects(sessions: Record<string, Session>): Subject[] {
  const out: Subject[] = [];
  for (const s of Object.values(sessions)) {
    for (const x of s.subjects ?? []) if (!out.some((y) => y.name.toLowerCase() === x.name.toLowerCase())) out.push(x);
  }
  return out;
}

/** Pages of every document (and trashed document) checked on load; a session with nothing to fix is kept as it is. */
function withSanePages(s: Session): Session {
  // A null or garbage entry is skipped and left as it is, for the store's own guards.
  const sane = (d: DesignDoc) => (d && typeof d === 'object' ? sessionLoadHooks.sanitizeDoc(d) : d);
  const docs = Array.isArray(s.docs) ? s.docs.map(sane) : s.docs;
  const trashed = Array.isArray(s.trashedDocs) ? s.trashedDocs.map(sane) : s.trashedDocs;
  const same = (a: unknown[] | undefined, b: unknown[] | undefined) => a === b || (!!a && !!b && a.every((x, i) => x === b[i]));
  return same(docs, s.docs) && same(trashed, s.trashedDocs) ? s : { ...s, docs, trashedDocs: trashed };
}
