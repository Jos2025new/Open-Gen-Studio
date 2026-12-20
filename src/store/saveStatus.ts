import { create } from 'zustand';
import { guard, guardPending, onProblem, type SaveProblem } from '../lib/saveGuard';
import type { DiskWriteResult } from '../lib/disk';

export interface SaveStatus {
  phase: 'unsaved' | 'saving' | 'saved' | 'error';
  version: number;
  confirmed: number;
  browserOnly: boolean;
  conflict: boolean;
  error: string | null;
  /** Why the disk is not taking saves ('disk': unreachable or failing). The browser copy keeps being written in every case. */
  reason: 'conflict' | 'possible-loss' | 'disk' | null;
  /** The refused save of a possible-loss: its first session (absent for a total loss), and every loss to approve. */
  rejected: { sessionId?: string; rejectedFile?: string; diskHash?: string; losses?: Array<{ sessionId: string }>; total?: boolean; records?: boolean } | null;
}
const initial: SaveStatus = { phase: 'saved', version: 0, confirmed: 0, browserOnly: false, conflict: false, error: null, reason: null, rejected: null };
export const saveStatus = create<SaveStatus>(() => ({ ...initial }));
const pixels = new Set<string>();
const saving = new Set<number>();
function refresh(): void {
  const s = saveStatus.getState();
  saveStatus.setState({ phase: s.error ? 'error' : saving.has(s.version) ? 'saving' : s.confirmed < s.version || pixels.size ? 'unsaved' : 'saved' });
}
export function markStateDirty(): number {
  const version = saveStatus.getState().version + 1;
  saveStatus.setState({ version });
  refresh();
  return version;
}
export function beginStateSave(version: number): void { saving.add(version); refresh(); }
export function confirmStateSave(version: number, browserOnly: boolean): void {
  saving.delete(version);
  const s = saveStatus.getState();
  // A successful older write cannot hide a failure of a newer one (nor a tab conflict).
  if (version >= s.version && !s.conflict) saveStatus.setState({ error: null, reason: null, rejected: null });
  // An older version reporting late (a save skipped by the commit written at page hide) does not reword a newer one's.
  saveStatus.setState({ confirmed: Math.max(s.confirmed, version), browserOnly: version >= s.confirmed ? browserOnly : s.browserOnly });
  refresh();
}
export function failSave(message: string, conflict = false, version?: number, detail?: Pick<SaveStatus, 'reason' | 'rejected'>): void {
  if (version !== undefined) saving.delete(version);
  saveStatus.setState({ error: message, conflict: saveStatus.getState().conflict || conflict, reason: detail?.reason ?? (conflict ? 'conflict' : 'disk'), rejected: detail?.rejected ?? null });
  refresh();
}
export function rasterPending(id: string): void { pixels.add(id); refresh(); }
export function rasterSaved(id: string): void {
  pixels.delete(id);
  const s = saveStatus.getState();
  if (!pixels.size && s.error === 'Layer pixels pending' && !s.conflict) saveStatus.setState({ error: null });
  refresh();
}
export function hasPendingSave(): boolean {
  const s = saveStatus.getState();
  // A refused save and unsent work (also from before a reload) count: closing the page would lose or hide them.
  return s.phase !== 'saved' || s.confirmed < s.version || pixels.size > 0 || s.reason === 'conflict' || s.reason === 'possible-loss' || guardPending();
}
/** Clears only the conflict/problem flags while preserving monotonic version, confirmed and in-flight pixel tracking. */
export function clearSaveConflict(): void {
  saveStatus.setState({ conflict: false, error: null, reason: null, rejected: null });
  refresh();
}
/** Test reset; this store is transient and is never itself persisted. */
export function resetSaveStatus(): void { pixels.clear(); saving.clear(); saveStatus.setState({ ...initial }); }

/** What each outcome of a save means for the status (the browser copy was written in every case). */
export function reportSave(version: number, result: DiskWriteResult): void {
  const p = guard.problem;
  if (result === 'rejected' && p) failSave(problemText(p), false, version, { reason: 'possible-loss', rejected: rejection(p) });
  else if (result === 'conflict') failSave('Another tab saved changes', true, version, { reason: 'conflict', rejected: null });
  else if (result === 'rejected' || result === 'fail') failSave('Disk copy pending', false, version);
  else confirmStateSave(version, result === 'browser-only');
}

const rejection = (p: SaveProblem) => ({ sessionId: p.sessionId, rejectedFile: p.rejectedFile, diskHash: p.diskHash, losses: p.losses?.map(({ sessionId }) => ({ sessionId })), total: Boolean(p.total), records: Boolean(p.records?.length) });
const problemText = (p: SaveProblem) => (p.reason === 'conflict' ? 'Another tab saved changes' : 'A save was set aside as a possible loss');

// A problem found while loading (before any save) shows up in the status at once.
onProblem((p) => failSave(problemText(p), p.reason === 'conflict', undefined, { reason: p.reason, rejected: p.reason === 'conflict' ? null : rejection(p) }));
