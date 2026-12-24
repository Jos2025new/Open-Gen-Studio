import type { DiskWriteResult } from '../lib/disk';
import { downloadBlob } from '../lib/media';
import { stateDb } from '../lib/idb';
import { guard } from '../lib/saveGuard';
import { holdsWriterLock } from '../lib/writerLock';
import { persistState } from './persistJson';
import { beginStateSave, clearSaveConflict, failSave, markStateDirty, reportSave, resetSaveStatus, saveStatus } from './saveStatus';
import { dismissToast, useStore } from './store';

/** What the app would save right now (the store's `partialize`), without the API keys. */
export function currentCopy(): Record<string, unknown> {
  const state = useStore.persist.getOptions().partialize!(useStore.getState()) as unknown as { settings: Record<string, unknown> };
  const { keys: _keys, ...settings } = state.settings;
  return { ...state, settings };
}

/** "Download copy": the state in memory as a JSON file, so nothing the screen shows can be lost. */
export function downloadCopy(): void {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  downloadBlob(new Blob([JSON.stringify(currentCopy())], { type: 'application/json' }), `open-gen-studio-copy-${stamp}.json`);
}

let keeping = false;
/**
 * "Keep this version": sends the in-memory version of the refused session with `keep` (bound to the disk text and the
 * exact text sent, by hash). One use at a time; the server refuses a second use because the disk has moved on.
 */
export async function keepThisVersion(): Promise<void> {
  if (!saveStatus.getState().rejected || keeping || !holdsWriterLock()) return;
  keeping = true;
  const version = markStateDirty();
  beginStateSave(version);
  try {
    const opts = useStore.persist.getOptions();
    reportSave(version, await stateDb.set(opts.name!, persistState({ state: opts.partialize!(useStore.getState()), version: opts.version }), { keep: true }));
  } catch (err) {
    console.error('Could not keep this version', err);
    failSave('Could not save to browser storage', false, version);
  } finally { keeping = false; }
}

let overwriting = false;
/**
 * "Use this tab (overwrite disk)": discards the conflict with another tab, re-syncs with disk's current baseAt,
 * and saves this tab's version so normal autosaving resumes immediately.
 */
export async function overwriteDiskWithThisTab(): Promise<DiskWriteResult> {
  if (overwriting || !holdsWriterLock()) return 'browser-only';
  overwriting = true;
  const prevStatus = saveStatus.getState();
  const prevReason = prevStatus.reason === 'possible-loss' ? 'possible-loss' : 'conflict';
  const prevRejected = prevStatus.reason === 'possible-loss' ? prevStatus.rejected : null;
  const version = markStateDirty();
  beginStateSave(version);
  try {
    const opts = useStore.persist.getOptions();
    const result = await stateDb.forceUseLocal(opts.name!, () =>
      persistState({ state: opts.partialize!(useStore.getState()), version: opts.version }),
    );
    if (result === 'ok') {
      // Clear stale conflict flag only when the disk commit actually succeeded.
      clearSaveConflict();
      for (const t of useStore.getState().ui.toasts) {
        if (t.text.includes('Another tab saved newer work')) dismissToast(t.id);
      }
    }
    if (result === 'fail') {
      // Keep the current guard banner visible instead of downgrading reason to 'disk' or overwriting possible-loss.
      failSave('Could not reach the disk server to overwrite.', prevReason === 'conflict', version, { reason: prevReason, rejected: prevRejected });
    } else if (result === 'rejected') {
      if (guard.problem) reportSave(version, result);
      else failSave('The disk server rejected the overwrite.', prevReason === 'conflict', version, { reason: prevReason, rejected: prevRejected });
    } else if (result === 'browser-only') {
      failSave('This tab does not hold the disk writer lock.', prevReason === 'conflict', version, { reason: prevReason, rejected: prevRejected });
    } else {
      reportSave(version, result);
    }
    return result;
  } catch (err) {
    console.error('Could not overwrite disk with this tab version', err);
    failSave('Could not overwrite disk version.', prevReason === 'conflict', version, { reason: prevReason, rejected: prevRejected });
    return 'fail';
  } finally {
    overwriting = false;
  }
}

/** Replaceable in tests: reloading is the last step of a revert. */
export const page = { reload: () => window.location.reload() };

/**
 * "Revert to the disk version": this tab's state is kept under a `:conflict-<at>` copy, the disk's becomes the active one and
 * the page reloads. The caller asks for confirmation first (RevertConfirm in SaveGuardBanner).
 */
export async function revertToDisk(): Promise<void> {
  if (!holdsWriterLock()) return; // the reload below drops the lock and this tab takes it again on load
  const opts = useStore.persist.getOptions();
  // The conflict copy is the memory state, so edits the debounce has not written yet are kept too.
  await stateDb.revertToDisk(opts.name!, persistState({ state: opts.partialize!(useStore.getState()), version: opts.version }).text());
  resetSaveStatus(); // the reload must not ask to confirm leaving: the memory state is given up on purpose
  page.reload();
}
