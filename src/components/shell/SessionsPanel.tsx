import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Archive, ArchiveRestore, CheckSquare, Eye, EyeOff, Folder, Grid2X2, LayoutGrid, Maximize2, Minimize2, Pin, PinOff, Plus, Trash, X } from '../ui/icons';
import { newSession, setUi, togglePinSession, useStore } from '../../store/store';
import { deleteSession } from '../../engine/actions';
import { groupByDate } from '../../lib/format';
import { Button, IconButton, Segmented } from '../ui/primitives';
import { Popover, usePopover } from '../ui/Popover';
import type { Session, Workspace } from '../../engine/types';
import { usePanelExpanded } from './panelEmbed';
import { useViewportTier } from '../../lib/breakpoints';
import { BrowseFilterContent, BrowseHeaderActions, SessionsBrowse, SessionsFloatDock, browseHeaderMeta, type BrowseFileType, type BrowsePath, type BrowseSort, type BrowseViewMode } from './SessionsBrowse';
import { useSessionMatcher } from './BrowseChrome';
import { visibleSessions } from '../../store/spaceSession';
import { setSessionsArchived } from '../../store/sessionArchive';
import { setUserHidden } from '../../store/userHidden';
import { usePref } from '../ui/hooks';
import { GridSizeSlider, GroupCheck, LayoutSegmented, PanelPopover, SearchToggle, SortSegmented, SourceSelect, ToggleRow, asItemView, type RailItem } from '../ui/PanelControls';
import { BrowserHeader, BrowserSearchBar, BrowserSelectBar } from '../ui/BrowserChrome';
import { SendToProjectList } from '../projects/SendToProjectMenu';
import { ProjectsPanel } from '../projects/ProjectsPanel';
import { setStudioHubTab, useStudioHub, useStudioHubTab, type StudioHubTab } from '../../lib/studioHub';
import { ListHeader, widthVars, type ColumnWidths } from '../gallery/ListColumns';
import { CANVAS, QUICK_MODES, RunningNote, SESSION_HEADS, SessionRow, sessionCanvases, sessionStats, sessionMode, type QuickMode, type SessionSortKey } from './SessionRow';
import './SessionsLayout.css';

export { sessionCanvases, useSessionMatcher };
type CanvasFilter = 'all' | Workspace;
/** Canvas sources of the selector; the chat workspace is the Studio. */
const SOURCES: RailItem<CanvasFilter>[] = [{ id: 'all', label: 'All', icon: Grid2X2 }, { id: 'chat', label: 'Studio', icon: CANVAS.chat.icon }, { id: 'node', label: 'Nodes', icon: CANVAS.node.icon }, { id: 'designer', label: 'Designer', icon: CANVAS.designer.icon }];

/** The confirmation for deleting several sessions at once: shared by the Sessions panel and the top bar's switcher. */
export function DeleteSessionsConfirm({ ids, onCancel, onDone }: { ids: string[]; onCancel: () => void; onDone: () => void }) {
  return (
    <div className="confirm">
      <p>Delete {ids.length} session{ids.length === 1 ? '' : 's'} with their conversations, nodes, designs and assets? Library items are kept.</p>
      <RunningNote ids={ids} />
      <div className="spend-actions">
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button variant="danger" onClick={() => { ids.forEach((id) => deleteSession(id)); onDone(); }}>
          Delete {ids.length}
        </Button>
      </div>
    </div>
  );
}

export function SessionsPanel(props: {
  titleOverride?: string;
  rightDockSlot?: ReactNode;
  showHeaderSearch?: boolean;
  onOpenSession?: () => void;
}) {
  const { titleOverride, rightDockSlot, showHeaderSearch = false, onOpenSession } = props;
  const sessions = useStore((s) => s.sessions);
  const activeId = useStore((s) => s.activeSessionId);
  const assets = useStore((s) => s.assets);
  const generations = useStore((s) => s.generations);
  const projects = useStore((s) => s.projects);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ by: SessionSortKey; asc: boolean }>({ by: 'date', asc: false });
  const [colWidths, setColWidths] = usePref<ColumnWidths>('ogs.sessionsColumns', {});
  const [basis, setBasis] = useState<'updated' | 'created'>('updated');
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [shelf, setShelf] = useState<'recent' | 'archived'>('recent');
  const [quickMode, setQuickMode] = useState<QuickMode>('all');
  const [storedView, setLayout] = usePref<string>('ogs.sessionsView', 'card');
  const layout = asItemView(storedView);
  const [cols, setCols] = useState(3);
  const [mobileCols, setMobileCols] = usePref<number>('ogs.sessionsMobileCols', 1);
  const [canvas, setCanvas] = useState<CanvasFilter>('all');
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [selectingMode, setSelectingMode] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const studioHubOpen = useStudioHub();
  const hubTab = useStudioHubTab();
  const [localTab, setLocalTab] = useState<StudioHubTab>('recents');
  const tab = studioHubOpen ? hubTab : localTab;
  const setTab = (next: StudioHubTab) => {
    if (studioHubOpen) setStudioHubTab(next);
    else setLocalTab(next);
  };
  const [browsePath, setBrowsePath] = useState<BrowsePath>({ kind: 'root' });
  const [browseView, setBrowseView] = usePref<BrowseViewMode>('ogs.browseView', 'grid');
  const [browseSort, setBrowseSort] = useState<BrowseSort>({ by: 'date', asc: false });
  const [browseCols, setBrowseCols] = usePref<number>('ogs.browseCols', 3);
  const [browseType, setBrowseType] = useState<BrowseFileType>('all');
  const [browseEditorOpen, setBrowseEditorOpen] = useState(false);
  const [browseOpenDocId, setBrowseOpenDocId] = useState<string | null>(null);
  const narrow = useViewportTier() === 'mobile';
  const effectiveCols = narrow ? Math.min(Math.max(mobileCols, 1), 2) : cols;
  const selecting = selectingMode || selected.size > 0;
  const headerNewPop = usePopover();
  const bulkDel = usePopover();
  const bulkProject = usePopover();
  const newPop = usePopover();
  const { expanded, embedded } = usePanelExpanded();
  useEffect(() => setCols((c) => (expanded ? Math.max(c, 5) : Math.min(c, 4))), [expanded]);

  const stats = useMemo(() => sessionStats(assets, generations), [assets, generations]);
  const matches = useSessionMatcher(q);

  const list = useMemo(() => {
    const arr = visibleSessions(sessions).filter((s) => Boolean(s.archived) === (shelf === 'archived') && (!pinnedOnly || s.pinned) && (showHidden || !s.userHidden) && (canvas === 'all' || sessionCanvases(s).includes(canvas)) && (quickMode === 'all' || stats.get(s.id)?.modes.has(quickMode) || s.feed.some((f) => f.type === 'user' && f.mode === quickMode)) && matches(s));
    const dir = sort.asc ? 1 : -1;
    const stamp = (x: Session) => (basis === 'created' ? x.createdAt : x.updatedAt);
    // Columns compare by value; sessions without one (no mode, no spend…) always go last.
    const value = (x: Session): number | string | undefined => {
      const st = stats.get(x.id);
      switch (sort.by) {
        case 'mode': return sessionMode(x, st);
        case 'gens': return st?.gens || undefined;
        case 'nodes': return x.graph.nodes.filter((n) => n.data?.kind !== 'ref' && !n.omni).length || undefined;
        case 'designs': return x.docs.length || undefined;
        case 'spend': return st?.spend || undefined;
        default: return undefined;
      }
    };
    arr.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (sort.by === 'name') return dir * a.title.localeCompare(b.title);
      if (sort.by === 'date') return dir * (stamp(a) - stamp(b));
      const x = value(a);
      const y = value(b);
      if ((x === undefined) !== (y === undefined)) return x === undefined ? 1 : -1;
      if (x === undefined || y === undefined) return dir * (stamp(a) - stamp(b));
      return dir * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y)));
    });
    return arr;
  }, [sessions, matches, sort, basis, showHidden, pinnedOnly, canvas, shelf, quickMode, stats]);

  const hiddenCount = useMemo(() => visibleSessions(sessions).filter((s) => s.userHidden).length, [sessions]);
  const archivedCount = useMemo(() => visibleSessions(sessions).filter((s) => s.archived).length, [sessions]);
  const counts = useMemo(() => {
    const c: Record<CanvasFilter, number> = { all: 0, chat: 0, node: 0, designer: 0 };
    for (const sess of visibleSessions(sessions).filter((s) => Boolean(s.archived) === (shelf === 'archived') && (showHidden || !s.userHidden))) {
      c.all++;
      for (const w of sessionCanvases(sess)) c[w]++;
    }
    return c;
  }, [sessions, shelf, showHidden]);
  const toggle = (id: string) => setSelected((cur) => {
    const next = new Set(cur);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const stopSelecting = () => { setSelectingMode(false); setSelected(new Set()); };
  const picked = list.filter((x) => selected.has(x.id));
  const allHidden = picked.length > 0 && picked.every((x) => x.userHidden);
  const allPinned = picked.length > 0 && picked.every((x) => x.pinned);
  const isEmpty = (x: Session) => !x.feed.length && !x.graph.nodes.some((n) => n.data?.kind !== 'ref' && !n.omni) && !x.docs.some((d) => d.layers.length) && !stats.get(x.id)?.gens && !stats.get(x.id)?.assets.length;

  // Pinned sessions stay on top as their own group; the rest are grouped by date when sorted by date.
  const groups = useMemo(() => {
    const pinned = list.filter((s) => s.pinned);
    const rest = list.filter((s) => !s.pinned);
    const dated = sort.by !== 'date' ? [{ label: '', items: rest }] : groupByDate(rest, (s) => (basis === 'created' ? s.createdAt : s.updatedAt));
    return [...(pinned.length ? [{ label: 'Pinned', items: pinned }] : []), ...dated].filter((g) => g.items.length);
  }, [list, sort, basis]);

  const clear = () => setSelected(new Set());
  const shelfToggles = <>
    <IconButton icon={showHidden ? Eye : EyeOff} label={`Show hidden · ${hiddenCount}`} size="sm" active={showHidden} aria-pressed={showHidden} onClick={() => { setShowHidden(!showHidden); clear(); }} />
    <IconButton icon={Archive} label={`Show archived · ${archivedCount}`} size="sm" active={shelf === 'archived'} aria-pressed={shelf === 'archived'} onClick={() => { setShelf(shelf === 'archived' ? 'recent' : 'archived'); clear(); }} />
  </>;
  const empties = list.filter(isEmpty);

  const anyFilter = canvas !== 'all' || quickMode !== 'all' || pinnedOnly || showHidden || shelf === 'archived';
  const clearAllFilters = () => { setCanvas('all'); setQuickMode('all'); setPinnedOnly(false); setShowHidden(false); setShelf('recent'); setSelected(new Set()); };
  const pinnedCount = useMemo(() => visibleSessions(sessions).filter((s) => s.pinned && !s.archived && !s.userHidden).length, [sessions]);
  const openRecentsTab = () => { setTab('recents'); setUi({ activeProjectId: null }); setPinnedOnly(false); setShowHidden(false); setShelf('recent'); };
  const openProjectsTab = () => { setTab('projects'); setUi({ activeProjectId: null }); stopSelecting(); };
  const openBrowseTab = () => { setTab('browse'); setBrowsePath({ kind: 'root' }); setUi({ activeProjectId: null }); stopSelecting(); };
  const desktopTabs = (
    <div className="browser-seg browser-desktop-seg" role="tablist" aria-label="Sessions view">
      <button type="button" role="tab" aria-selected={tab === 'recents'} className={tab === 'recents' ? 'is-on' : ''} onClick={openRecentsTab}>Recents</button>
      <button type="button" role="tab" aria-selected={tab === 'projects'} className={tab === 'projects' ? 'is-on' : ''} onClick={openProjectsTab}>Projects</button>
      <button type="button" role="tab" aria-selected={tab === 'browse'} className={tab === 'browse' ? 'is-on' : ''} onClick={openBrowseTab}>Browse</button>
    </div>
  );
  const browseMeta = browseHeaderMeta(browsePath, projects);

  if (tab === 'projects') {
    return (
      <div role="region" aria-label="Sessions" className="sessions is-projects-tab">
        <ProjectsPanel
          titleOverride={titleOverride}
          headerLeftExtra={desktopTabs}
          onOpenSession={onOpenSession}
        />
        <SessionsFloatDock
          tab="projects"
          searchOpen={false}
          onRecents={openRecentsTab}
          onProjects={openProjectsTab}
          onBrowse={openBrowseTab}
          onSearch={openProjectsTab}
          rightSlot={rightDockSlot}
        />
      </div>
    );
  }

  return (
    <div role="region" aria-label="Sessions" className={`sessions layout-${layout}${selecting ? ' is-selecting' : ''}`}>
      <BrowserHeader
        title={tab === 'browse' ? browseMeta.title : titleOverride ?? (shelf === 'archived' ? 'Archived' : 'Sessions')}
        subtitle={tab === 'browse' ? undefined : `${list.length} session${list.length === 1 ? '' : 's'}`}
        leftExtra={desktopTabs}
        actions={tab === 'browse' ? (
          <BrowseHeaderActions
            path={browsePath}
            onCreateProject={() => setBrowseEditorOpen(true)}
            onOpenSession={onOpenSession}
            onCreatedDoc={(id) => setBrowseOpenDocId(id)}
          />
        ) : narrow ? undefined : (
          <>
            <button ref={headerNewPop.ref} type="button" className="browser-icon-pill" aria-label="New session" aria-expanded={headerNewPop.open} onClick={headerNewPop.toggle}>
              <Plus size={16} />
            </button>
            <Popover open={headerNewPop.open} anchor={headerNewPop.ref} onClose={headerNewPop.close} width={220} label="New session">
              <div className="new-session-menu">
                {(['chat', 'node', 'designer'] as const).map((w) => {
                  const Icon = CANVAS[w].icon;
                  return (
                    <button key={w} type="button" onClick={() => { headerNewPop.close(); newSession(); setUi({ panel: null, workspace: w, home: false, space: undefined }); }}>
                      <Icon size={14} /> {CANVAS[w].label}
                    </button>
                  );
                })}
              </div>
            </Popover>
          </>
        )}
        filterActive={tab === 'browse' ? false : anyFilter}
        filterContent={(close) => tab === 'browse' ? (
          <BrowseFilterContent
            view={browseView}
            onChangeView={setBrowseView}
            sort={browseSort}
            onChangeSort={setBrowseSort}
            cols={browseCols}
            onChangeCols={setBrowseCols}
            hasActive={browseSort.by !== 'date' || browseSort.asc || browseType !== 'all' || browseCols !== 3}
            onClear={() => { setBrowseSort({ by: 'date', asc: false }); setBrowseType('all'); setBrowseCols(3); }}
          />
        ) : (
          <>
            <div className="sv-row">
              <span className="sv-label">Source</span>
              <Segmented
                value={canvas}
                size="sm"
                onChange={(id) => { setCanvas(id); setSelected(new Set()); }}
                options={SOURCES.map(({ id, label }) => ({ value: id, label }))}
              />
            </div>
            <div className="sv-row">
              <span className="sv-label">Mode</span>
              <div className="segmented seg-sm sv-mode-seg" role="group" aria-label="Filter sessions by mode">
                <button type="button" className={quickMode === 'all' ? 'is-active' : ''} aria-pressed={quickMode === 'all'} onClick={() => { setQuickMode('all'); setSelected(new Set()); }}>All</button>
                {QUICK_MODES.filter((m) => m.id !== 'agent').map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    className={quickMode === id ? 'is-active' : ''}
                    aria-label={label}
                    title={label}
                    aria-pressed={quickMode === id}
                    onClick={() => { setQuickMode(quickMode === id ? 'all' : id); setSelected(new Set()); }}
                  >
                    <Icon size={14} />
                  </button>
                ))}
              </div>
            </div>
            <div className="sv-row"><span className="sv-label">Layout</span><LayoutSegmented value={layout} onChange={setLayout} tiles /></div>
            <div className="sv-row"><span className="sv-label">Sort</span><SortSegmented sort={sort} onChange={setSort} /></div>
            <div className="sv-row">
              <span className="sv-label">Date means</span>
              <Segmented value={basis} size="sm" onChange={setBasis} options={[{ value: 'updated', label: 'Last activity' }, { value: 'created', label: 'Created' }]} />
            </div>
            {layout === 'card' ? (
              narrow ? (
                <div className="sv-row">
                  <span className="sv-label">Columns</span>
                  <Segmented value={String(effectiveCols)} size="sm" onChange={(v) => setMobileCols(Number(v))} options={[{ value: '1', label: '1 col' }, { value: '2', label: '2 cols' }]} />
                </div>
              ) : (
                <div className="sv-row"><span className="sv-label">Grid size</span><GridSizeSlider cols={cols} setCols={setCols} expanded={expanded} /></div>
              )
            ) : null}
            <ToggleRow label="Favorites only" checked={pinnedOnly} onChange={setPinnedOnly} />
            <ToggleRow label="Show hidden" count={hiddenCount} checked={showHidden} onChange={(v) => { setShowHidden(v); clear(); }} />
            <ToggleRow label="Archived" count={archivedCount} checked={shelf === 'archived'} onChange={(v) => { setShelf(v ? 'archived' : 'recent'); clear(); }} />
            {empties.length ? (
              <button type="button" className="sv-action" onClick={() => { setSelected(new Set(empties.map((x) => x.id))); close(); }}>
                Select the {empties.length} empty session{empties.length === 1 ? '' : 's'}
              </button>
            ) : null}
            <Button size="sm" variant="ghost" disabled={!anyFilter} onClick={clearAllFilters}>Clear filters</Button>
          </>
        )}
        selecting={tab === 'recents' ? selecting : undefined}
        onToggleSelect={tab === 'recents' ? () => { if (selecting) stopSelecting(); else setSelectingMode(true); } : undefined}
        manageContent={tab === 'recents' ? (close) => (
          <>
            <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { close(); setSelectingMode(true); }}>
              <CheckSquare size={15} /><span>Select</span>
            </button>
            <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { close(); setShelf(shelf === 'archived' ? 'recent' : 'archived'); clear(); }}>
              {shelf === 'archived' ? <ArchiveRestore size={15} /> : <Archive size={15} />}
              <span>{shelf === 'archived' ? 'View recent' : 'View archived'}</span>
            </button>
            <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { close(); setShowHidden(!showHidden); clear(); }}>
              {showHidden ? <EyeOff size={15} /> : <Eye size={15} />}
              <span>{showHidden ? 'Hide hidden' : 'Show hidden'}</span>
            </button>
          </>
        ) : undefined}
        searchOpen={searchOpen}
        onToggleSearch={narrow && !showHeaderSearch ? undefined : () => setSearchOpen((v) => !v)}
        expanded={expanded}
        onExpand={embedded ? undefined : () => setUi({ panelExpanded: !expanded })}
        onClose={embedded ? undefined : () => setUi({ panel: null })}
      />
      <BrowserSearchBar
        open={searchOpen}
        value={q}
        onChange={setQ}
        placeholder="Search sessions"
        inputLabel="Search sessions (mobile)"
        onClose={() => setSearchOpen(false)}
      />
      {tab === 'browse' ? (
        <SessionsBrowse
          path={browsePath}
          view={browseView}
          sort={browseSort}
          cols={browseCols}
          fileType={browseType}
          onChangeFileType={setBrowseType}
          query={q}
          pinnedCount={pinnedCount}
          archivedCount={archivedCount}
          hiddenCount={hiddenCount}
          onNavigate={setBrowsePath}
          onOpenSession={onOpenSession}
          createOpen={browseEditorOpen}
          onCloseCreate={() => setBrowseEditorOpen(false)}
          onRequestCreate={() => setBrowseEditorOpen(true)}
          openDocId={browseOpenDocId}
          onCloseOpenDoc={() => setBrowseOpenDocId(null)}
        />
      ) : (
      <>
      <div className="sessions-controls">
        <div className="sessions-filter-bar pc-bar browser-desktop-controls">
        <div className="pc-grp pc-left">
          <Button ref={newPop.ref} size="sm" variant="secondary" icon={Plus} onClick={newPop.toggle}>
            New
          </Button>
          <Popover open={newPop.open} anchor={newPop.ref} onClose={newPop.close} width={220} label="New session">
            <div className="new-session-menu">
              {(['chat', 'node', 'designer'] as const).map((w) => {
                const Icon = CANVAS[w].icon;
                return (
                  <button
                    key={w}
                    type="button"
                    onClick={() => {
                      newPop.close();
                      newSession();
                      setUi({ panel: null, workspace: w, home: false, space: undefined });
                    }}
                  >
                    <Icon size={14} /> {CANVAS[w].label}
                  </button>
                );
              })}
            </div>
          </Popover>
          <SourceSelect items={SOURCES.map((r) => ({ ...r, count: counts[r.id] }))} value={canvas} onChange={(v) => { setCanvas(v); setSelected(new Set()); }} label="Session canvas" separatorAfter="all" allLabel="Sessions" />
          <div className="pc-icons">
            <PanelPopover icon={LayoutGrid} label="View">{(close) => <>
              <div className="sv-row"><span className="sv-label">Layout</span><LayoutSegmented value={layout} onChange={setLayout} tiles /></div>
              <div className="sv-row"><span className="sv-label">Sort</span><SortSegmented sort={sort} onChange={setSort} /></div>
              <div className="sv-row">
                <span className="sv-label">Date means</span>
                <Segmented value={basis} size="sm" onChange={setBasis} options={[{ value: 'updated', label: 'Last activity' }, { value: 'created', label: 'Created' }]} />
              </div>
              {layout === 'card' ? (
              narrow ? (
                <div className="sv-row">
                  <span className="sv-label">Columns</span>
                  <Segmented value={String(effectiveCols)} size="sm" onChange={(v) => setMobileCols(Number(v))} options={[{ value: '1', label: '1 col' }, { value: '2', label: '2 cols' }]} />
                </div>
              ) : (
                <div className="sv-row"><span className="sv-label">Grid size</span><GridSizeSlider cols={cols} setCols={setCols} expanded={expanded} /></div>
              )
            ) : null}
              {empties.length ? (
                <button type="button" className="sv-action" onClick={() => { setSelected(new Set(empties.map((x) => x.id))); close(); }}>
                  Select the {empties.length} empty session{empties.length === 1 ? '' : 's'}
                </button>
              ) : null}
            </>}</PanelPopover>
            <SearchToggle value={q} onChange={setQ} placeholder="Search sessions" inputLabel="Search sessions" hint={`${list.length} session${list.length === 1 ? '' : 's'}`} />
          </div>
        </div>
        <div className="pc-grp pc-right">
          <div className="pc-grp pc-center" role="group" aria-label="Filter sessions by mode">
            {QUICK_MODES.map(({ id, label, icon: Icon }) => <IconButton key={id} icon={Icon} label={label} size="sm" active={quickMode === id} aria-pressed={quickMode === id} onClick={() => { setQuickMode(quickMode === id ? 'all' : id); setSelected(new Set()); }} />)}
            <button type="button" className={`canvas-tab${quickMode === 'all' ? ' is-on' : ''}`} aria-pressed={quickMode === 'all'} onClick={() => { setQuickMode('all'); setSelected(new Set()); }}>All</button>
          </div>
          <div className="pc-flags"><IconButton icon={Pin} label="Pinned only" size="sm" active={pinnedOnly} aria-pressed={pinnedOnly} onClick={() => setPinnedOnly(!pinnedOnly)} /></div>
          {embedded ? null : <div className="pc-chrome">
            <IconButton icon={expanded ? Minimize2 : Maximize2} label={expanded ? 'Collapse' : 'Full view'} size="sm" onClick={() => setUi({ panelExpanded: !expanded })} />
            <IconButton icon={X} label="Close" size="sm" onClick={() => setUi({ panel: null })} />
          </div>}
        </div>
        </div>
        {pinnedOnly ? (
          <div className="sessions-active">
            {pinnedOnly ? <button type="button" className="active-chip" onClick={() => setPinnedOnly(false)}>Pinned <X size={11} /></button> : null}
          </div>
        ) : null}
      </div>
      <div className="pc-split">
      <div className="pc-main">
      <div className="sessions-scroll" data-col-scope style={layout === 'list' ? widthVars(colWidths) : undefined}>
        {layout === 'list' ? <ListHeader heads={SESSION_HEADS} sort={sort} onSort={setSort} widths={colWidths} onResize={setColWidths} end={shelfToggles} /> : <ListHeader heads={SESSION_HEADS} sort={sort} onSort={setSort} strip end={shelfToggles} />}
        {groups.map((g) => (
          <section key={g.label} className="date-group">
            {g.label ? (
              <h4 className="date-head">
                <GroupCheck label={g.label} state={g.items.every((s) => selected.has(s.id)) ? 'all' : g.items.some((s) => selected.has(s.id)) ? 'some' : 'none'} onToggle={() => setSelected((current) => {
                  const next = new Set(current);
                  const all = g.items.every((s) => next.has(s.id));
                  for (const item of g.items) { if (all) next.delete(item.id); else next.add(item.id); }
                  return next;
                })} />
                {g.label} <span className="faint num">{g.items.length}</span>
              </h4>
            ) : null}
            {/* Grid cards are vertical, so they take one column more than the slider says: the same area, narrower and taller. */}
            <div
              className={`session-list${layout === 'list' ? ' pc-cols' : ''}`}
              data-m-cols={narrow ? effectiveCols : undefined}
              style={{ ['--cols' as string]: layout === 'card' ? (narrow ? effectiveCols : cols + 1) : effectiveCols }}
            >
              {g.items.map((s) => (
                <SessionRow key={s.id} session={s} active={s.id === activeId} stats={stats.get(s.id)} view={layout} basis={basis} selecting={selecting} selected={selected.has(s.id)} onToggle={() => toggle(s.id)} onOpen={onOpenSession} />
              ))}
            </div>
          </section>
        ))}
        {!list.length ? <div className="empty-block">No sessions match.</div> : null}
      </div>
      <BrowserSelectBar
        className="session-bar"
        selectedCount={selected.size}
        left={
          <>
            <button type="button" className="sb-link" onClick={() => setSelected(new Set(list.map((x) => x.id)))}>Select all</button>
            <Button size="sm" variant="ghost" onClick={stopSelecting}>Done</Button>
          </>
        }
        right={
          <>
            <IconButton ref={bulkProject.ref} icon={Folder} label="Move to project" size="sm" onClick={bulkProject.toggle} />
            <Popover open={bulkProject.open} anchor={bulkProject.ref} onClose={bulkProject.close} width={240} label="Move to project">
              <SendToProjectList kind="session" ids={picked.map((x) => x.id)} onDone={() => { bulkProject.close(); stopSelecting(); }} />
            </Popover>
            <IconButton icon={allHidden ? Eye : EyeOff} label={allHidden ? 'Unhide' : 'Hide'} size="sm" onClick={() => { setUserHidden('session', picked.map((x) => x.id), !allHidden); stopSelecting(); }} />
            <IconButton icon={allPinned ? PinOff : Pin} label={allPinned ? 'Unpin' : 'Pin'} size="sm" onClick={() => picked.forEach((x) => { if (x.pinned === allPinned) togglePinSession(x.id); })} />
            <IconButton icon={shelf === 'archived' ? ArchiveRestore : Archive} label={shelf === 'archived' ? 'Restore selected' : 'Archive selected'} size="sm" onClick={() => { setSessionsArchived(picked.map((x) => x.id), shelf === 'recent'); stopSelecting(); }} />
            <IconButton ref={bulkDel.ref} icon={Trash} label="Delete" size="sm" tone="danger" onClick={bulkDel.toggle} />
            <Popover open={bulkDel.open} anchor={bulkDel.ref} onClose={bulkDel.close} width={300} label="Delete sessions">
              <DeleteSessionsConfirm ids={picked.map((x) => x.id)} onCancel={bulkDel.close} onDone={() => { bulkDel.close(); stopSelecting(); }} />
            </Popover>
          </>
        }
      />
      </div>
      </div>
      </>
      )}
      <SessionsFloatDock
        tab={tab}
        searchOpen={searchOpen}
        onRecents={openRecentsTab}
        onProjects={openProjectsTab}
        onBrowse={openBrowseTab}
        onSearch={() => setSearchOpen((v) => !v)}
        rightSlot={rightDockSlot}
      />
    </div>
  );
}
