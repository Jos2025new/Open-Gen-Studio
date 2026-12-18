import { useMemo, useState } from 'react';
import { Archive, ArchiveRestore, Check, CheckSquare, ChevronDown, Pin, Plus, Search, Trash } from '../ui/icons';
import { newSession, selectSession, setUi, useStore } from '../../store/store';
import { setSessionsArchived } from '../../store/sessionArchive';
import { formatRelative } from '../../lib/format';
import { Popover, usePopover } from '../ui/Popover';
import { Button, IconButton } from '../ui/primitives';
import { DeleteSessionsConfirm, useSessionMatcher } from './SessionsPanel';
import { visibleSessions } from '../../store/spaceSession';
import './SessionSwitcher.css';

/** Reusable session picker body shared by the TopBar SessionSwitcher popover and the mobile Studio sessions hub. */
export function SessionSwitcherBody({
  activeId,
  onAfterPick,
  onOpenAll,
  autoFocusSearch = true,
  className = '',
  manageMode = false,
}: {
  activeId: string;
  onAfterPick?: () => void;
  onOpenAll?: () => void;
  autoFocusSearch?: boolean;
  className?: string;
  manageMode?: boolean;
}) {
  const sessions = useStore((s) => s.sessions);
  const del = usePopover();
  const managePop = usePopover();
  const [q, setQ] = useState('');
  const [selecting, setSelecting] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const matches = useSessionMatcher(q);
  const allVisible = useMemo(
    () => visibleSessions(sessions).filter((s) => Boolean(s.archived) === (manageMode ? showArchived : false)),
    [sessions, manageMode, showArchived],
  );
  const list = useMemo(
    () => allVisible.filter(matches).sort((a, b) => (a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : b.updatedAt - a.updatedAt)),
    [allVisible, matches],
  );
  const picked = [...selected].filter((id) => sessions[id]);
  const stopSelecting = () => { setSelecting(false); setSelected(new Set()); };
  const go = (fn: () => void) => {
    fn();
    setQ('');
    stopSelecting();
    onAfterPick?.();
  };
  const tick = (id: string) => setSelected((cur) => {
    const next = new Set(cur);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  return (
    <div className={className}>
      <div className="switch-top">
        <span className="switch-heading">{manageMode && showArchived ? 'Archived' : 'Sessions'}</span>
        <div className="switch-top-actions">
          {manageMode ? (
            selecting ? (
              <div className="switch-manage-actions">
                <button type="button" className="switch-manage-btn" disabled={!picked.length} onClick={() => { setSessionsArchived(picked, !showArchived); stopSelecting(); }}>
                  {showArchived ? 'Restore' : 'Archive'}
                </button>
                <button ref={del.ref} type="button" className="switch-manage-btn is-danger" disabled={!picked.length} onClick={del.toggle}>
                  Delete
                </button>
                <button type="button" className="switch-manage-btn is-done" onClick={stopSelecting}>
                  Done
                </button>
              </div>
            ) : (
              <>
                <button ref={managePop.ref} type="button" className="switch-manage-btn" aria-haspopup="menu" aria-expanded={managePop.open} onClick={managePop.toggle}>
                  Manage
                </button>
                <Popover open={managePop.open} anchor={managePop.ref} onClose={managePop.close} width={200} align="end" placement="bottom-start" label="Manage sessions">
                  <div className="pc-menu" role="menu">
                    <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { managePop.close(); setSelecting(true); }}>
                      <CheckSquare size={14} /><span>Select sessions</span>
                    </button>
                    <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { managePop.close(); setShowArchived((v) => !v); stopSelecting(); }}>
                      {showArchived ? <ArchiveRestore size={14} /> : <Archive size={14} />}
                      <span>{showArchived ? 'View recent' : 'View archived'}</span>
                    </button>
                  </div>
                </Popover>
              </>
            )
          ) : (
            <>
              <IconButton icon={CheckSquare} label={selecting ? 'Stop selecting' : 'Select several'} size="sm" active={selecting} aria-pressed={selecting} onClick={() => (selecting ? stopSelecting() : setSelecting(true))} />
              <Button size="sm" variant="ghost" icon={Plus} className="switch-new-btn" onClick={() => go(() => newSession())}>New</Button>
            </>
          )}
        </div>
      </div>
      <div className="switch-search-wrap">
        <div className="ml-search">
          <Search size={14} />
          <input autoFocus={autoFocusSearch} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search sessions…" aria-label="Search sessions" />
        </div>
      </div>
      <div className="switch-list">
        {list.slice(0, 50).map((s) => {
          const on = selected.has(s.id);
          return (
            <button key={s.id} type="button" className={`switch-row ${s.id === activeId && !selecting ? 'is-selected' : ''} ${selecting ? 'is-selecting' : ''}`} aria-pressed={selecting ? on : undefined} onClick={() => (selecting ? tick(s.id) : go(() => selectSession(s.id)))}>
              {selecting ? <span className={`session-check ${on ? 'is-on' : ''}`} aria-hidden>{on ? <Check size={12} /> : null}</span> : null}
              {s.pinned ? <Pin size={12} className="pin-mark" /> : null}
              <span className="switch-title">{s.title}</span>
              <span className="switch-time faint num">{formatRelative(s.updatedAt)}</span>
              {s.id === activeId && !selecting ? <Check size={14} className="ml-check" /> : null}
            </button>
          );
        })}
        {!list.length ? <div className="ml-empty">No sessions match.</div> : null}
      </div>
      <div className="ml-foot">
        <button type="button" className="ml-foot-main" onClick={() => { setUi({ panel: 'sessions' }); setQ(''); stopSelecting(); onOpenAll?.(); }}>
          All sessions ({allVisible.length})
        </button>
        {selecting && picked.length ? <IconButton ref={del.ref} icon={Trash} label={`Delete ${picked.length} selected`} size="sm" tone="danger" active={del.open} onClick={del.toggle} /> : null}
      </div>
      <Popover open={del.open} anchor={del.ref} onClose={del.close} width={300} label="Delete sessions">
        <DeleteSessionsConfirm ids={picked} onCancel={del.close} onDone={() => { del.close(); stopSelecting(); }} />
      </Popover>
    </div>
  );
}

/**
 * Clean, touch-friendly session switcher: header with title + Select + New, full-width search below,
 * spacious session rows, and "All sessions" at the foot.
 */
export function SessionSwitcher({ activeId, title, onRename }: { activeId: string; title: string; onRename: () => void }) {
  const pop = usePopover();

  return (
    <>
      <button
        type="button"
        ref={pop.ref}
        className={`title-btn session-title-btn ${pop.open ? 'is-open' : ''}`}
        onClick={(e) => { if (e.detail < 2) pop.toggle(); }}
        onKeyDown={(e) => { if (e.key === 'F2') { e.preventDefault(); pop.close(); onRename(); } }}
        aria-label="Switch session"
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        data-tip="Switch session · double-click name to rename"
      >
        <span className="truncate" onDoubleClick={() => { pop.close(); onRename(); }}>{title}</span>
        <ChevronDown size={14} />
      </button>
      <Popover open={pop.open} anchor={pop.ref} onClose={pop.close} width={336} align="start" placement="bottom-start" label="Sessions" className="session-switcher-pop">
        <SessionSwitcherBody activeId={activeId} onAfterPick={pop.close} onOpenAll={pop.close} autoFocusSearch />
      </Popover>
    </>
  );
}
