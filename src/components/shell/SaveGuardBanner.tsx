import { useState } from 'react';
import { Button } from '../ui/primitives';
import { saveStatus } from '../../store/saveStatus';
import { useStore } from '../../store/store';
import { downloadCopy, keepThisVersion, overwriteDiskWithThisTab, revertToDisk } from '../../store/saveRecovery';

/**
 * Stays on screen (it is not a toast) while the disk is not taking this tab's saves. The browser copy keeps being
 * written meanwhile; these buttons are the ways out.
 */
export function SaveGuardBanner() {
  const reason = saveStatus((s) => s.reason);
  const rejected = saveStatus((s) => s.rejected);
  const title = useStore((s) => (rejected?.sessionId ? s.sessions[rejected.sessionId]?.title : undefined));
  const [confirmMode, setConfirmMode] = useState<'revert' | 'overwrite' | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  if (reason !== 'conflict' && reason !== 'possible-loss') return null;
  const loss = reason === 'possible-loss';
  const many = (rejected?.losses?.length ?? 0) > 1 || rejected?.total;
  const sessions = rejected?.sessionId && !many ? `"${title ?? rejected.sessionId}"` : rejected?.records && !rejected.losses?.length && !rejected.sessionId && !rejected.total ? '' : 'your sessions';
  const what = [sessions, rejected?.records ? 'your Library' : ''].filter(Boolean).join(' and ');
  const removed = [rejected?.total ? 'sessions' : '', rejected?.records ? 'Library items' : ''].filter(Boolean).join(' and ');

  const runOverwrite = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const res = await overwriteDiskWithThisTab();
      if (res === 'fail' || res === 'browser-only') setFailed(true);
      else setConfirmMode(null);
    } finally {
      setBusy(false);
    }
  };

  const runRevert = async () => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await revertToDisk();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="save-guard" role="alert">
      <p className="save-guard-text">
        {loss ? `Changes to ${what} are not being saved to disk` : 'Another tab saved more recent changes'}
        <span className="muted"> · {loss ? 'The server kept this version aside as a possible loss.' : 'This tab keeps its own copy in the browser and sends nothing to disk.'}</span>
      </p>
      {confirmMode === 'revert' ? (
        <div className="confirm save-guard-confirm">
          <p>Replace this tab's version with the one on disk? Your version is kept in the browser as a conflict copy.</p>
          {failed && <p className="spend-warn">The disk version could not be loaded (disk server unreachable). You can use this tab's version to keep working.</p>}
          <div className="spend-actions">
            <Button variant="ghost" disabled={busy} onClick={() => { setConfirmMode(null); setFailed(false); }}>Cancel</Button>
            {failed && <Button variant="secondary" disabled={busy} onClick={() => void runOverwrite()}>Use this tab instead</Button>}
            <Button variant="danger" disabled={busy} onClick={() => void runRevert()}>
              {busy ? 'Reverting…' : 'Revert to disk version'}
            </Button>
          </div>
        </div>
      ) : confirmMode === 'overwrite' ? (
        <div className="confirm save-guard-confirm">
          <p>Keep this tab's version and overwrite the disk copy? Newer changes saved in the other tab will be discarded.</p>
          {failed && <p className="spend-warn">Could not reach the disk server to overwrite. Your copy is still safe in this browser.</p>}
          <div className="spend-actions">
            <Button variant="ghost" disabled={busy} onClick={() => { setConfirmMode(null); setFailed(false); }}>Cancel</Button>
            <Button variant="primary" disabled={busy} onClick={() => void runOverwrite()}>
              {busy ? 'Saving…' : 'Overwrite & continue'}
            </Button>
          </div>
        </div>
      ) : (
        <div className="save-guard-actions">
          <Button size="sm" onClick={downloadCopy}>Download copy</Button>
          {loss && rejected ? (
            <Button size="sm" onClick={() => void keepThisVersion()}>{removed ? `Keep this version (${removed} removed)` : 'Keep this version'}</Button>
          ) : (
            <Button size="sm" variant="primary" onClick={() => setConfirmMode('overwrite')}>Use this tab</Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => { setFailed(false); setConfirmMode('revert'); }}>Revert to disk version</Button>
        </div>
      )}
    </div>
  );
}
