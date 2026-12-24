import { useState } from 'react';
import { saveNow, toast } from '../../store/store';
import { saveStatus } from '../../store/saveStatus';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { Button } from '../ui/primitives';

export function SaveIndicator() {
  const pop = usePopover();
  const [retrying, setRetrying] = useState(false);
  const [attemptNote, setAttemptNote] = useState<string | null>(null);
  const phase = saveStatus((s) => s.phase);
  const browserOnly = saveStatus((s) => s.browserOnly);
  const conflict = saveStatus((s) => s.conflict);
  const error = saveStatus((s) => s.error);
  const reason = saveStatus((s) => s.reason);

  const detail = conflict ? 'Another tab saved changes'
    : reason === 'possible-loss' ? 'Not saved to disk · see the notice'
    : phase === 'error' ? `Error saving · ${error}`
    : phase === 'saving' ? 'Saving…'
    : phase === 'unsaved' ? 'Unsaved changes'
    : browserOnly ? 'Saved in this browser' : 'Saved';

  const chip = conflict ? 'Conflict'
    : reason === 'possible-loss' ? 'Not saved'
    : phase === 'error' ? 'Save error'
    : phase === 'saving' ? 'Saving…'
    : phase === 'unsaved' ? 'Unsaved'
    : null;

  const hasIssue = Boolean(conflict || reason === 'possible-loss' || phase === 'error');
  const tip = hasIssue ? `${detail} · Click for details` : `${detail} · Save now (Ctrl+S)`;

  const issueTitle = conflict ? 'Save conflict'
    : reason === 'possible-loss' ? 'Not saved to disk'
    : 'Save failed';

  const issueBody = conflict
    ? 'Another browser tab saved newer changes to this workspace. Reload to sync the latest version.'
    : reason === 'possible-loss'
      ? 'Changes could not be written to disk yet and may only exist in this browser.'
      : error || 'The last save request did not complete.';

  const retry = async () => {
    setRetrying(true);
    setAttemptNote(null);
    try {
      await saveNow();
      const next = saveStatus.getState();
      if (next.phase === 'saved' && !next.conflict && !next.error) {
        pop.close();
        toast('Saved.', 'info');
      } else {
        setAttemptNote(next.conflict
          ? 'Still blocked by another tab. Reload to sync.'
          : `Still failing: ${next.error || 'Disk copy pending'}`);
      }
    } catch (err) {
      setAttemptNote(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setRetrying(false);
    }
  };

  return (
    <>
      <button
        ref={pop.ref}
        type="button"
        className={`topbar-menu save-indicator is-${phase}${chip ? ' has-chip' : ' is-silent'}`}
        aria-label={detail}
        aria-haspopup={hasIssue ? 'dialog' : undefined}
        aria-expanded={hasIssue ? pop.open : undefined}
        title={tip}
        onClick={() => {
          setAttemptNote(null);
          if (hasIssue) pop.toggle();
          else void saveNow().catch(() => undefined);
        }}
      >
        {chip ? (
          <>
            <span className="pool-dot" aria-hidden="true" />
            <span role="status" aria-live="polite">{chip}</span>
          </>
        ) : (
          <span className="sr-only" role="status" aria-live="polite">{detail}</span>
        )}
      </button>
      {hasIssue && (
        <Popover
          open={pop.open}
          anchor={pop.ref}
          onClose={() => { setAttemptNote(null); pop.close(); }}
          width={300}
          align="start"
          placement="bottom-start"
          label={issueTitle}
        >
          <PopoverHeader title={issueTitle} />
          <div className="save-issue-pop">
            <p className="save-issue-msg">{issueBody}</p>
            {browserOnly && <p className="save-issue-note muted">Local browser copy is kept in this tab.</p>}
            {attemptNote && <p className="save-issue-attempt" role="status">{attemptNote}</p>}
            <div className="save-issue-actions">
              {conflict && (
                <Button size="sm" variant="ghost" onClick={() => window.location.reload()}>
                  Reload
                </Button>
              )}
              <Button size="sm" variant="primary" disabled={retrying} onClick={() => void retry()}>
                {retrying ? 'Retrying…' : 'Retry save'}
              </Button>
            </div>
          </div>
        </Popover>
      )}
    </>
  );
}
