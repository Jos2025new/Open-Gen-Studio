import { beforeEach, describe, expect, it, vi } from 'vitest';
import 'fake-indexeddb/auto';
import { guard, setProblem } from '../src/lib/saveGuard';
import { failSave, resetSaveStatus, saveStatus } from '../src/store/saveStatus';
import { overwriteDiskWithThisTab } from '../src/store/saveRecovery';
import { stateDb } from '../src/lib/idb';
import { disk } from '../src/lib/disk';

describe('save conflict recovery (Use this tab / overwrite disk)', () => {
  beforeEach(() => {
    resetSaveStatus();
    Object.assign(guard, { held: false, discarding: false, pending: undefined, problem: null });
  });

  it('clears conflict hold, preserves monotonic version, and dismisses lingering conflict toast', async () => {
    // Simulate prior saves having advanced version to 5 before conflict hit
    saveStatus.setState({ version: 5, confirmed: 4 });
    guard.held = true;
    setProblem({ reason: 'conflict' });
    failSave('Another tab saved more recent changes', true);
    expect(saveStatus.getState().reason).toBe('conflict');
    expect(saveStatus.getState().conflict).toBe(true);

    const spy = vi.spyOn(stateDb, 'forceUseLocal').mockImplementation(async () => {
      guard.held = false;
      setProblem(null);
      return 'ok';
    });

    await overwriteDiskWithThisTab();

    expect(spy).toHaveBeenCalledTimes(1);
    expect(guard.held).toBe(false);
    expect(saveStatus.getState().version).toBeGreaterThan(5);
    expect(saveStatus.getState().reason).toBeNull();
    expect(saveStatus.getState().conflict).toBe(false);
    expect(saveStatus.getState().phase).toBe('saved');
    spy.mockRestore();
  });

  it('keeps conflict banner visible when forceUseLocal returns browser-only (writer lock not held)', async () => {
    guard.held = true;
    failSave('Another tab saved more recent changes', true);

    const spy = vi.spyOn(stateDb, 'forceUseLocal').mockResolvedValue('browser-only');
    const res = await overwriteDiskWithThisTab();

    expect(res).toBe('browser-only');
    expect(saveStatus.getState().reason).toBe('conflict');
    expect(saveStatus.getState().conflict).toBe(true);
    spy.mockRestore();
  });

  it('keeps conflict banner visible when disk server fails (HTTP 500 / unreachable)', async () => {
    guard.held = true;
    failSave('Another tab saved more recent changes', true);

    const spy = vi.spyOn(stateDb, 'forceUseLocal').mockResolvedValue('fail');
    const res = await overwriteDiskWithThisTab();

    expect(res).toBe('fail');
    expect(saveStatus.getState().conflict).toBe(true);
    expect(saveStatus.getState().reason).toBe('conflict');
    spy.mockRestore();
  });

  it('aborts forceUseLocal without overwriting disk when saving the safety backup copy fails', async () => {
    const diskState = JSON.stringify({
      savedAt: 5000,
      version: 1,
      state: { sessions: { s1: { id: 's1', title: 'On disk' } } },
    });
    guard.held = true;
    guard.diskAt = 4000;
    guard.pending = { rev: 2, baseAt: 4000 };
    setProblem({ reason: 'conflict' });

    const fetchStrictSpy = vi.spyOn(disk, 'fetchStateStrict').mockResolvedValue({ ok: true, text: diskState });
    const commitSpy = vi.spyOn(disk, 'setCommit');
    const idbPutSpy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });

    const res = await stateDb.forceUseLocal('ogs-app', () =>
      JSON.stringify({ savedAt: 6000, version: 1, state: { sessions: { s1: { id: 's1', title: 'Local' } } } }),
    );

    expect(res).toBe('fail');
    expect(commitSpy).not.toHaveBeenCalled();
    expect(guard.held).toBe(true);
    expect(guard.pending).toEqual({ rev: 2, baseAt: 4000 });
    expect(guard.diskAt).toBe(4000);

    fetchStrictSpy.mockRestore();
    commitSpy.mockRestore();
    idbPutSpy.mockRestore();
  });

  it('actually sends disk.setCommit (bypassing discarding guard) and advances guard.diskAt on real forceUseLocal', async () => {
    const diskState = JSON.stringify({
      savedAt: 5000,
      version: 1,
      state: { sessions: { s1: { id: 's1', title: 'On disk' } } },
    });
    guard.held = true;
    guard.diskAt = 4000;
    guard.pending = { rev: 2, baseAt: 4000 };
    setProblem({ reason: 'conflict' });

    const fetchStrictSpy = vi.spyOn(disk, 'fetchStateStrict').mockResolvedValue({ ok: true, text: diskState });
    const commitSpy = vi.spyOn(disk, 'setCommit').mockResolvedValue('ok');

    const res = await stateDb.forceUseLocal('ogs-app', () =>
      JSON.stringify({ savedAt: 6000, version: 1, state: { sessions: { s1: { id: 's1', title: 'Local winner' } } } }),
    );

    expect(res).toBe('ok');
    expect(commitSpy).toHaveBeenCalledTimes(1);
    expect(guard.held).toBe(false);
    expect(guard.discarding).toBe(false);
    expect(guard.diskAt).toBeGreaterThan(5000);
    expect(guard.problem).toBeNull();

    fetchStrictSpy.mockRestore();
    commitSpy.mockRestore();
  });
});
