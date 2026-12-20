import { beforeEach, describe, expect, it } from 'vitest';
import { useStore, createSession, DEFAULT_SETTINGS, loadedSession } from '../src/store/store';
import {
  assignAssetsToProject,
  assignLibraryItemsToProject,
  assignSessionsToProject,
  computeProjectSummaries,
  createProject,
  deleteProject,
  newSessionInProject,
  normalizeProjectColor,
  updateProject,
} from '../src/store/projects';
import { mergePersistedState } from '../src/store/mergePersistedState';

function resetStore() {
  const s = createSession('Base');
  useStore.setState({
    sessions: { [s.id]: s },
    activeSessionId: s.id,
    assets: {},
    library: [],
    projects: {},
    ui: { ...useStore.getState().ui, activeProjectId: null },
  });
  return s.id;
}

describe('projects store', () => {
  beforeEach(() => {
    resetStore();
  });

  it('creates, updates, and normalizes project metadata', () => {
    const empty = createProject({ name: '  Brand Refresh  ', description: 'Q3 visual identity', color: '#3B82F6', icon: 'palette' });
    expect(empty.name).toBe('Brand Refresh');
    expect(empty.description).toBe('Q3 visual identity');
    expect(empty.color).toBe('#3b82f6');
    expect(empty.icon).toBe('palette');
    expect(useStore.getState().projects[empty.id]).toEqual(empty);

    updateProject(empty.id, { name: 'Rebrand 2026', color: '', icon: undefined, description: '' });
    const updated = useStore.getState().projects[empty.id];
    expect(updated.name).toBe('Rebrand 2026');
    expect(updated.color).toBeUndefined();
    expect(updated.icon).toBeUndefined();
    expect(updated.description).toBeUndefined();

    expect(normalizeProjectColor('#abc')).toBe('#abc');
    expect(normalizeProjectColor('not-a-color')).toBeUndefined();
  });

  it('assigns sessions, assets and library items to one project at a time and moves cleanly between projects', () => {
    const baseSessionId = Object.keys(useStore.getState().sessions)[0];
    const p1 = createProject({ name: 'Alpha', color: '#3b82f6' });
    const p2 = createProject({ name: 'Beta', color: '#10b981' });

    useStore.setState({
      assets: {
        a1: {
          id: 'a1',
          name: 'Hero shot',
          kind: 'image',
          mime: 'image/png',
          width: 1024,
          height: 1024,
          sessionId: baseSessionId,
          origin: 'generated',
          stored: true,
          favorite: false,
          createdAt: 100,
        },
      },
      library: [{ id: 'sub1', name: 'Mia', kind: 'character', refAssetIds: [] }],
    });

    assignSessionsToProject([baseSessionId], p1.id);
    assignAssetsToProject(['a1'], p1.id);
    assignLibraryItemsToProject(['sub1'], p1.id);

    expect(useStore.getState().sessions[baseSessionId].projectId).toBe(p1.id);
    expect(useStore.getState().assets.a1.projectId).toBe(p1.id);
    expect(useStore.getState().library[0].projectId).toBe(p1.id);

    // Moving to p2 replaces p1 (single project ownership)
    assignSessionsToProject([baseSessionId], p2.id);
    assignAssetsToProject(['a1'], p2.id);
    assignLibraryItemsToProject(['sub1'], p2.id);

    expect(useStore.getState().sessions[baseSessionId].projectId).toBe(p2.id);
    expect(useStore.getState().assets.a1.projectId).toBe(p2.id);
    expect(useStore.getState().library[0].projectId).toBe(p2.id);

    // Removing sets projectId to undefined
    assignAssetsToProject(['a1'], null);
    expect(useStore.getState().assets.a1.projectId).toBeUndefined();
  });

  it('creates a new session linked directly to a project', () => {
    const p = createProject({ name: 'Film' });
    const sid = newSessionInProject(p.id, 'Scene 1');
    const st = useStore.getState();
    expect(st.activeSessionId).toBe(sid);
    expect(st.sessions[sid].projectId).toBe(p.id);
    expect(st.sessions[sid].title).toBe('Scene 1');
  });

  it('deletes a project without deleting its sessions or Library files', () => {
    const baseSessionId = Object.keys(useStore.getState().sessions)[0];
    const p = createProject({ name: 'Temporary' });
    useStore.setState({
      assets: {
        a1: {
          id: 'a1',
          kind: 'image',
          mime: 'image/png',
          width: 512,
          height: 512,
          sessionId: baseSessionId,
          origin: 'generated',
          stored: true,
          favorite: false,
          createdAt: 100,
          projectId: p.id,
        },
      },
      library: [{ id: 'sub1', name: 'Hero', refAssetIds: [], projectId: p.id }],
      ui: { ...useStore.getState().ui, activeProjectId: p.id },
    });
    assignSessionsToProject([baseSessionId], p.id);

    deleteProject(p.id);
    const st = useStore.getState();
    expect(st.projects[p.id]).toBeUndefined();
    expect(st.sessions[baseSessionId]).toBeDefined();
    expect(st.sessions[baseSessionId].projectId).toBeUndefined();
    expect(st.assets.a1).toBeDefined();
    expect(st.assets.a1.projectId).toBeUndefined();
    expect(st.library[0].projectId).toBeUndefined();
    expect(st.ui.activeProjectId).toBeNull();
  });

  it('computes accurate summaries and previews per project', () => {
    const baseSessionId = Object.keys(useStore.getState().sessions)[0];
    const p = createProject({ name: 'Campaign' });
    assignSessionsToProject([baseSessionId], p.id);
    useStore.setState({
      assets: {
        a1: {
          id: 'a1',
          kind: 'image',
          mime: 'image/png',
          width: 800,
          height: 800,
          sessionId: baseSessionId,
          origin: 'generated',
          stored: true,
          favorite: false,
          createdAt: 200,
          projectId: p.id,
        },
        a2: {
          id: 'a2',
          kind: 'audio',
          mime: 'audio/mpeg',
          width: 0,
          height: 0,
          sessionId: baseSessionId,
          origin: 'generated',
          stored: true,
          favorite: false,
          createdAt: 300,
          projectId: p.id,
        },
      },
      library: [{ id: 'sub1', name: 'Style', kind: 'style', refAssetIds: [], projectId: p.id }],
    });

    const st = useStore.getState();
    const summaries = computeProjectSummaries(st.projects, st.sessions, st.assets, st.library);
    const sum = summaries.get(p.id)!;
    expect(sum.sessionCount).toBe(1);
    expect(sum.assetCount).toBe(2);
    expect(sum.libraryCount).toBe(1);
    expect(sum.totalCount).toBe(4);
    expect(sum.previewAssetIds).toEqual(['a1']);
    expect(sum.kindBadges).toContain('IMG');
    expect(sum.kindBadges).toContain('AUD');
  });

  it('restores persisted projects through mergePersistedState', () => {
    const p = createProject({ name: 'Persisted' });
    const merged = mergePersistedState(
      { projects: { [p.id]: p } },
      useStore.getState(),
      DEFAULT_SETTINGS,
      loadedSession,
    );
    expect(merged.projects[p.id]).toEqual(p);
  });
});
