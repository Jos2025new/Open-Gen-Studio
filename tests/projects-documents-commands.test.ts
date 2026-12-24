import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => Object.assign(globalThis, { window: { setTimeout, clearTimeout, addEventListener: () => undefined }, document: { addEventListener: () => undefined, visibilityState: 'visible' } }));
vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  blobDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { collected, run } from '../src/engine/commands';
import { runCommandsTool } from '../src/engine/agent/commandCalls';
import { addDocuments } from '../src/store/documents';
import { createSession, useStore } from '../src/store/store';

let sid = '';

beforeEach(() => {
  const fresh = createSession('Base');
  sid = fresh.id;
  useStore.setState({
    sessions: { [sid]: fresh },
    activeSessionId: sid,
    projects: {},
    documents: {},
    assets: {},
    library: [],
  });
});

describe('projects & documents commands', () => {
  it('registers projects.commands.ts and documents.commands.ts automatically', () => {
    const files = collected.loaded.map((l) => l.file);
    expect(files).toContain('/src/store/projects.commands.ts');
    expect(files).toContain('/src/store/documents.commands.ts');
  });

  it('lets the agent create a project, spawn a background node session inside it, and organize items', async () => {
    addDocuments([{
      id: 'doc-1',
      name: 'Brief.md',
      format: 'md',
      mime: 'text/markdown',
      size: 18,
      text: '# Brand guidelines',
      pageCount: 1,
      createdAt: 1,
      updatedAt: 1,
    }]);

    const res = await runCommandsTool(sid, {
      seq: [
        { cmd: 'projects.create', args: { name: 'Campaign Q4', color: '#3b82f6', icon: 'palette' } },
        { cmd: 'projects.new_session', args: { projectId: '$1.project', title: 'Node Pipeline', space: 'node' } },
        { cmd: 'projects.assign_documents', args: { documents: ['doc-1'], projectId: '$1.project' } },
        { cmd: 'projects.items', args: { id: '$1.project' } },
      ],
    });
    expect(res.done).toBe(true);
    expect(res.text).toMatch(/^Done, 4 steps\./);

    const st = useStore.getState();
    expect(st.activeSessionId).toBe(sid);
    const [project] = Object.values(st.projects);
    expect(project.name).toBe('Campaign Q4');
    const createdSession = Object.values(st.sessions).find((s) => s.title === 'Node Pipeline');
    expect(createdSession?.projectId).toBe(project.id);
    expect(createdSession?.openSpaces).toEqual(['node']);
    expect(st.documents['doc-1'].projectId).toBe(project.id);
  });

  it('supports documents.list, documents.read, documents.update and documents.delete', async () => {
    addDocuments([{
      id: 'doc-2',
      name: 'Notes.txt',
      format: 'txt',
      mime: 'text/plain',
      size: 20,
      text: 'Hello world document',
      pageCount: 1,
      createdAt: 1,
      updatedAt: 1,
    }]);

    const listed = await run({ cmd: 'documents.list', args: { format: 'txt' } }, { caller: 'agent' });
    expect(listed.ok).toBe(true);
    expect(listed.results[0]).toHaveLength(1);

    const read = await run({ cmd: 'documents.read', args: { id: 'doc-2', maxChars: 100 } }, { caller: 'agent' });
    expect(read.ok).toBe(true);
    expect(read.results[0]).toMatchObject({ id: 'doc-2', text: 'Hello world document', truncated: false });

    const upd = await run({ cmd: 'documents.update', args: { id: 'doc-2', name: 'Renamed.txt' } }, { caller: 'agent' });
    expect(upd.ok).toBe(true);
    expect(useStore.getState().documents['doc-2'].name).toBe('Renamed.txt');

    const del = await run({ cmd: 'documents.delete', args: { id: 'doc-2' } }, { caller: 'cli', approver: () => true });
    expect(del.ok).toBe(true);
    expect(useStore.getState().documents['doc-2']).toBeUndefined();
  });

  it('rejects unknown project or document ids cleanly', async () => {
    const r1 = await run({ cmd: 'projects.update', args: { id: 'nope', name: 'X' } }, { caller: 'agent' });
    expect(r1).toMatchObject({ ok: false, error: { code: 'unavailable' } });
    const r2 = await run({ cmd: 'documents.read', args: { id: 'nope' } }, { caller: 'agent' });
    expect(r2).toMatchObject({ ok: false, error: { code: 'unavailable' } });
  });
});
