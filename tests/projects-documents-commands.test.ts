import { beforeEach, describe, expect, it, vi } from 'vitest';

const blobStore = new Map<string, Blob>();
vi.hoisted(() => Object.assign(globalThis, { window: { setTimeout, clearTimeout, addEventListener: () => undefined }, document: { addEventListener: () => undefined, visibilityState: 'visible' } }));
vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  blobDb: {
    get: async (k: string) => blobStore.get(k),
    set: async (k: string, v: Blob) => { blobStore.set(k, v); },
    del: async (k: string) => { blobStore.delete(k); },
  },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { collected, run } from '../src/engine/commands';
import { findCommandsTool, runCommandsTool } from '../src/engine/agent/commandCalls';
import { addDocuments, docBlobKey } from '../src/store/documents';
import { commands as documentCommands } from '../src/store/documents.commands';
import { commands as projectCommands } from '../src/store/projects.commands';
import { createSession, useStore } from '../src/store/store';

let sid = '';

beforeEach(() => {
  blobStore.clear();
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
  it('registers projects.commands.ts and documents.commands.ts automatically and exposes them as available', () => {
    const files = collected.loaded.map((l) => l.file);
    expect(files).toContain('/src/store/projects.commands.ts');
    expect(files).toContain('/src/store/documents.commands.ts');
    expect(projectCommands.length).toBe(9);
    expect(documentCommands.length).toBe(4);
    const docsArea = findCommandsTool(sid, { area: 'documents' }).text;
    expect(docsArea).not.toContain('[not now:');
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
        { cmd: 'sessions.new', args: { projectId: '$1.project', title: 'Node Pipeline', space: 'node' } },
        { cmd: 'projects.assign_documents', args: { documents: ['doc-1', 'doc-1'], projectId: '$1.project' } },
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

  it('prevents the agent from switching the active session via sessions.new', async () => {
    const res = await run({ cmd: 'sessions.new', args: { title: 'Hijack', switch: true } }, { caller: 'agent' });
    expect(res).toMatchObject({ ok: false, error: { code: 'unavailable' } });
    expect(useStore.getState().activeSessionId).toBe(sid);
  });

  it('reads full blobDb text and persists blobDb + UTF-8 byte size on documents.update, while rejecting binary text edits', async () => {
    const longText = 'A'.repeat(12000);
    blobStore.set(docBlobKey('docf_2'), new Blob([longText], { type: 'text/plain' }));
    addDocuments([
      {
        id: 'docf_2',
        name: 'Notes.txt',
        format: 'txt',
        mime: 'text/plain',
        size: 12000,
        text: 'A'.repeat(8192),
        pageCount: 1,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'docf_pdf',
        name: 'Spec.pdf',
        format: 'pdf',
        mime: 'application/pdf',
        size: 500,
        text: 'Extracted',
        pageCount: 2,
        createdAt: 1,
        updatedAt: 1,
      },
    ]);

    const read = await run({ cmd: 'documents.read', args: { id: 'docf_2', maxChars: 15000 } }, { caller: 'agent' });
    expect(read.ok).toBe(true);
    expect((read.results[0] as { text: string; truncated: boolean }).text.length).toBe(12000);
    expect((read.results[0] as { truncated: boolean }).truncated).toBe(false);

    const upd = await run({ cmd: 'documents.update', args: { id: 'docf_2', name: 'Renamed.txt', text: 'Hola 🌍' } }, { caller: 'agent' });
    expect(upd.ok).toBe(true);
    expect(useStore.getState().documents['docf_2'].name).toBe('Renamed.txt');
    expect(useStore.getState().documents['docf_2'].size).toBe(new TextEncoder().encode('Hola 🌍').byteLength);
    expect(await blobStore.get(docBlobKey('docf_2'))?.text()).toBe('Hola 🌍');

    const badBinary = await run({ cmd: 'documents.update', args: { id: 'docf_pdf', text: 'corrupt' } }, { caller: 'agent' });
    expect(badBinary).toMatchObject({ ok: false, error: { code: 'unavailable' } });

    const del = await run({ cmd: 'documents.delete', args: { id: 'docf_2' } }, { caller: 'cli', approver: () => true });
    expect(del.ok).toBe(true);
    expect(useStore.getState().documents['docf_2']).toBeUndefined();
  });

  it('rejects prototype keys and hidden sessions cleanly', async () => {
    const hidden = { ...createSession('Hidden'), hidden: true };
    useStore.setState((st) => ({ sessions: { ...st.sessions, [hidden.id]: hidden } }));
    expect(await run({ cmd: 'projects.update', args: { id: 'toString', name: 'X' } }, { caller: 'agent' }))
      .toMatchObject({ ok: false, error: { code: 'unavailable' } });
    expect(await run({ cmd: 'documents.read', args: { id: 'toString' } }, { caller: 'agent' }))
      .toMatchObject({ ok: false, error: { code: 'unavailable' } });
    expect(await run({ cmd: 'projects.assign_sessions', args: { sessions: [hidden.id], projectId: null } }, { caller: 'agent' }))
      .toMatchObject({ ok: false, error: { code: 'unavailable' } });
  });
});
