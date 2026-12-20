import { beforeEach, describe, expect, it } from 'vitest';
import { createSession, DEFAULT_SETTINGS, loadedSession, useStore } from '../src/store/store';
import { mergePersistedState } from '../src/store/mergePersistedState';
import {
  assignAssetsToProject,
  assignLibraryItemsToProject,
  assignSessionsToProject,
  computeProjectSummaries,
  createProject,
  deleteProject,
  normalizeProjectColor,
  updateProject,
} from '../src/store/projects';

function resetStore() {
  const s = createSession('Main');
  const hiddenSpace = { ...createSession('Space container'), hidden: true };
  useStore.setState({
    sessions: { [s.id]: s, [hiddenSpace.id]: hiddenSpace },
    activeSessionId: s.id,
    assets: {},
    library: [],
    projects: {},
    ui: { ...useStore.getState().ui, activeProjectId: null },
  });
  return { mainId: s.id, hiddenId: hiddenSpace.id };
}

describe('projects adversarial edge cases', () => {
  beforeEach(() => {
    resetStore();
  });

  it('sanitizes whitespace, overly long names/descriptions, and rejects malicious or invalid colors', () => {
    const p = createProject({
      name: '   \n\t   ',
      description: 'x'.repeat(500),
      color: 'javascript:alert(1)',
    });
    expect(p.name).toBe('Untitled project');
    expect(p.description?.length).toBe(240);
    expect(p.color).toBeUndefined();

    const p2 = createProject({
      name: `  🎨 ${'A'.repeat(200)}  `,
      color: '  #FF00AA  ',
    });
    expect(p2.name.length).toBeLessThanOrEqual(80);
    expect(p2.color).toBe('#ff00aa');

    // Invalid colors never slip through
    for (const bad of ['', 'red', 'rgb(0,0,0)', '#12345', '#gggggg', 'url(x)', 'expression(1)']) {
      expect(normalizeProjectColor(bad)).toBeUndefined();
    }

    // Attempting to blank out name on update keeps existing valid name
    updateProject(p2.id, { name: '   ' });
    expect(useStore.getState().projects[p2.id].name).toBe(p2.name);
  });

  it('ignores unknown project IDs, double deletes, and hidden Space container sessions', () => {
    const { mainId, hiddenId } = resetStore();
    const p = createProject({ name: 'Real' });

    // Unknown project id must not assign dangling references
    assignSessionsToProject([mainId], 'prj_nonexistent');
    expect(useStore.getState().sessions[mainId].projectId).toBeUndefined();

    // Hidden space container sessions must never be assigned to a project
    assignSessionsToProject([hiddenId], p.id);
    expect(useStore.getState().sessions[hiddenId].projectId).toBeUndefined();

    // Update / delete on nonexistent project is a safe no-op
    updateProject('prj_missing', { name: 'Ghost' });
    deleteProject('prj_missing');
    deleteProject(p.id);
    deleteProject(p.id); // idempotent second delete
    expect(useStore.getState().projects[p.id]).toBeUndefined();
  });

  it('handles rapid ping-pong moves (A -> B -> null -> A) without losing data or creating duplicates', () => {
    const { mainId } = resetStore();
    const a = createProject({ name: 'A', color: '#3b82f6' });
    const b = createProject({ name: 'B', color: '#ec4899' });

    useStore.setState({
      assets: {
        ast1: {
          id: 'ast1',
          name: '<img src=x onerror=alert(1)>',
          kind: 'image',
          mime: 'image/png',
          width: 512,
          height: 512,
          sessionId: mainId,
          origin: 'generated',
          stored: true,
          favorite: true,
          createdAt: 100,
        },
      },
      library: [{ id: 'sub1', name: 'Hero', kind: 'character', refAssetIds: ['ast1'] }],
    });

    assignAssetsToProject(['ast1'], a.id);
    assignAssetsToProject(['ast1'], b.id);
    assignAssetsToProject(['ast1'], null);
    assignAssetsToProject(['ast1'], a.id);

    const ast = useStore.getState().assets.ast1;
    expect(ast.projectId).toBe(a.id);
    expect(ast.favorite).toBe(true);
    expect(ast.name).toBe('<img src=x onerror=alert(1)>');

    assignLibraryItemsToProject(['sub1'], b.id);
    assignLibraryItemsToProject(['sub1'], a.id);
    expect(useStore.getState().library).toHaveLength(1);
    expect(useStore.getState().library[0].projectId).toBe(a.id);
  });

  it('excludes hidden/archived items and orphan projectIds from summaries cleanly', () => {
    const { mainId } = resetStore();
    const p = createProject({ name: 'Active' });
    const archivedSession = { ...createSession('Old'), archived: true, projectId: p.id };

    useStore.setState((st) => ({
      sessions: {
        ...st.sessions,
        [mainId]: { ...st.sessions[mainId], projectId: p.id },
        [archivedSession.id]: archivedSession,
      },
      assets: {
        hiddenAst: {
          id: 'hiddenAst',
          kind: 'image',
          mime: 'image/png',
          width: 256,
          height: 256,
          sessionId: mainId,
          origin: 'generated',
          stored: true,
          favorite: false,
          userHidden: true,
          projectId: p.id,
          createdAt: 100,
        },
        orphanAst: {
          id: 'orphanAst',
          kind: 'image',
          mime: 'image/png',
          width: 256,
          height: 256,
          sessionId: 'ses_other',
          origin: 'generated',
          stored: true,
          favorite: false,
          projectId: 'prj_deleted_long_ago',
          createdAt: 200,
        },
      },
      library: [{ id: 'hiddenSub', name: 'Hidden', refAssetIds: [], userHidden: true, projectId: p.id }],
    }));

    const st = useStore.getState();
    const sum = computeProjectSummaries(st.projects, st.sessions, st.assets, st.library).get(p.id)!;
    expect(sum.sessionCount).toBe(1);
    expect(sum.assetCount).toBe(0);
    expect(sum.libraryCount).toBe(0);
    expect(sum.totalCount).toBe(1);
    expect(sum.previewAssetIds).toEqual([]);
  });

  it('migrates legacy persisted state that has no projects field', () => {
    const merged = mergePersistedState({}, useStore.getState(), DEFAULT_SETTINGS, loadedSession);
    expect(merged.projects).toEqual({});
  });
});
