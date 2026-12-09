import { useMemo, useRef, useState } from 'react';
import { ArrowUpDown, Check, FolderClock, MoreHorizontal, Pin, Search, X } from '../ui/icons';
import { selectSession, setUi, useStore } from '../../store/store';
import { visibleSessions } from '../../store/spaceSession';
import { setSessionsArchived } from '../../store/sessionArchive';
import { usePref } from '../ui/hooks';
import { MenuItem } from '../ui/primitives';
import { Popover, usePopover } from '../ui/Popover';
import { useSessionMatcher } from './SessionsPanel';

type SidebarSort = 'recent' | 'oldest' | 'name';

const MAX_INLINE_SESSIONS = 24;

export function SidebarSessions({ onNavigate }: { onNavigate?: () => void }) {
  const sessions = useStore((s) => s.sessions);
  const activeId = useStore((s) => s.activeSessionId);
  const home = useStore((s) => !!s.ui.home);
  const [sort, setSort] = usePref<SidebarSort>('ogs:sidebar-sessions-sort', 'recent');
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [q, setQ] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const menuPop = usePopover();
  const matches = useSessionMatcher(q);

  const list = useMemo(() => {
    const arr = visibleSessions(sessions).filter(
      (s) => !s.archived && !s.userHidden && (!pinnedOnly || s.pinned) && matches(s),
    );
    arr.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (sort === 'name') return a.title.localeCompare(b.title);
      if (sort === 'oldest') return a.updatedAt - b.updatedAt;
      return b.updatedAt - a.updatedAt;
    });
    return arr;
  }, [sessions, pinnedOnly, matches, sort]);

  const shown = list.slice(0, MAX_INLINE_SESSIONS);
  const openAll = () => {
    setUi((u) => ({ panel: u.panel === 'sessions' ? null : 'sessions' }));
    onNavigate?.();
  };

  const toggleSearch = () => {
    if (searchOpen) {
      setQ('');
      setSearchOpen(false);
    } else {
      setSearchOpen(true);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  };

  return (
    <section className="nav-section nav-sessions" aria-label="Sessions">
      <div className="nav-head nav-sessions-head">
        <button type="button" className="nav-head-title" onClick={openAll} title="Open all sessions">
          <span>Sessions</span>
          {list.length > 0 && <span className="nav-count num">{list.length}</span>}
        </button>
        <div className="nav-head-actions">
          <button
            type="button"
            className={`nav-head-btn${searchOpen || q ? ' is-active' : ''}`}
            aria-label="Search sessions"
            aria-pressed={searchOpen}
            data-tip="Search sessions"
            data-tip-side="right"
            onClick={toggleSearch}
          >
            <Search size={13} />
          </button>
          <button
            ref={menuPop.ref}
            type="button"
            className={`nav-head-btn${menuPop.open || pinnedOnly || sort !== 'recent' ? ' is-active' : ''}`}
            aria-label="Session options"
            aria-haspopup="menu"
            aria-expanded={menuPop.open}
            data-tip="Sort & options"
            data-tip-side="right"
            onClick={menuPop.toggle}
          >
            <MoreHorizontal size={13} />
          </button>
          <Popover
            open={menuPop.open}
            anchor={menuPop.ref}
            onClose={menuPop.close}
            placement="right-start"
            width={212}
            label="Session options"
          >
            <div className="menu" role="menu">
              <div className="pc-menu-label" role="presentation">Sort</div>
              <MenuItem
                icon={ArrowUpDown}
                label="Newest first"
                right={sort === 'recent' ? <Check size={13} /> : undefined}
                onClick={() => { setSort('recent'); menuPop.close(); }}
              />
              <MenuItem
                icon={ArrowUpDown}
                label="Oldest first"
                right={sort === 'oldest' ? <Check size={13} /> : undefined}
                onClick={() => { setSort('oldest'); menuPop.close(); }}
              />
              <MenuItem
                icon={ArrowUpDown}
                label="Name (A–Z)"
                right={sort === 'name' ? <Check size={13} /> : undefined}
                onClick={() => { setSort('name'); menuPop.close(); }}
              />
              <hr className="pc-menu-sep" />
              <MenuItem
                icon={Pin}
                label="Pinned only"
                right={pinnedOnly ? <Check size={13} /> : undefined}
                onClick={() => { setPinnedOnly(!pinnedOnly); menuPop.close(); }}
              />
              <MenuItem
                icon={FolderClock}
                label="All sessions"
                onClick={() => { menuPop.close(); setUi({ panel: 'sessions' }); }}
              />
            </div>
          </Popover>
        </div>
      </div>

      {searchOpen && (
        <div className="nav-sessions-search">
          <input
            ref={inputRef}
            type="search"
            value={q}
            placeholder="Filter sessions…"
            aria-label="Filter sessions"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                setQ('');
                setSearchOpen(false);
              }
            }}
          />
          {q && (
            <button type="button" className="nav-search-clear" aria-label="Clear filter" onClick={() => setQ('')}>
              <X size={12} />
            </button>
          )}
        </div>
      )}

      <div className="nav-list nav-sessions-list" role="list">
        {shown.map((s) => {
          const isCurrent = !home && s.id === activeId;
          return (
            <button
              key={s.id}
              type="button"
              role="listitem"
              className={`nav-item is-row nav-session-item${isCurrent ? ' is-active' : ''}`}
              aria-current={isCurrent ? 'page' : undefined}
              title={s.title}
              onClick={() => {
                if (s.archived) setSessionsArchived([s.id], false);
                selectSession(s.id);
                setUi({ panel: null, home: false, space: undefined });
                onNavigate?.();
              }}
            >
              {s.pinned ? <Pin size={12} className="nav-session-pin" aria-hidden="true" /> : null}
              <span className="nav-item-label">{s.title || 'Untitled session'}</span>
            </button>
          );
        })}
        {!shown.length && <div className="nav-sessions-empty">{q ? 'No matching sessions.' : 'No sessions yet.'}</div>}
        <button type="button" className="nav-item is-row nav-more" onClick={openAll}>
          <FolderClock size={14} strokeWidth={1.7} />
          <span className="nav-item-label">All sessions</span>
        </button>
      </div>
    </section>
  );
}
