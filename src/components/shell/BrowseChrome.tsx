import { useMemo, type ReactNode } from 'react';
import { ArrowLeft, FilePlus2, FileText, Folder, MessageSquare, PenTool, Plus, Search } from '../ui/icons';
import { MEDIA_KINDS, type MediaKind, type Session } from '../../engine/types';
import { newSession, setUi, toast, useStore } from '../../store/store';
import { assignSessionsToProject, newSessionInProject, type Project } from '../../store/projects';
import { createTextDocument } from '../../engine/documentFiles';
import { setStudioHub } from '../../lib/studioHub';
import { Button, Segmented } from '../ui/primitives';
import { GridSizeSlider } from '../ui/PanelControls';
import { Popover, usePopover } from '../ui/Popover';
import { newDesign } from './navModel';

export type BrowsePath =
  | { kind: 'root' }
  | { kind: 'projects' }
  | { kind: 'project'; projectId: string }
  | { kind: 'favorites' }
  | { kind: 'archived' }
  | { kind: 'hidden' };

export type BrowseViewMode = 'grid' | 'list';
export type BrowseSort = { by: 'date' | 'name'; asc: boolean };
export type BrowseFileType = 'all' | MediaKind;

const KIND_LABELS: Record<MediaKind, string> = {
  image: 'Images',
  video: 'Video',
  audio: 'Audio',
  model3d: '3D',
};

export const BROWSE_FILE_TYPES: { id: BrowseFileType; label: string }[] = [
  { id: 'all', label: 'All types' },
  ...MEDIA_KINDS.map((id) => ({ id, label: KIND_LABELS[id] })),
];

export function browseHeaderMeta(path: BrowsePath, projects: Record<string, Project>): { title: string; backLabel: string; up?: BrowsePath } {
  if (path.kind === 'root') return { title: 'Browse', backLabel: 'Browse' };
  if (path.kind === 'project') return { title: projects[path.projectId]?.name ?? 'Project', backLabel: 'Projects', up: { kind: 'projects' } };
  const title = path.kind === 'projects' ? 'Projects' : path.kind === 'favorites' ? 'Favorites' : path.kind === 'archived' ? 'Archived' : 'Hidden';
  return { title, backLabel: 'Browse', up: { kind: 'root' } };
}

export function BrowseFilterContent({
  view,
  onChangeView,
  sort,
  onChangeSort,
  cols,
  onChangeCols,
  hasActive,
  onClear,
}: {
  view: BrowseViewMode;
  onChangeView: (v: BrowseViewMode) => void;
  sort: BrowseSort;
  onChangeSort: (s: BrowseSort) => void;
  cols: number;
  onChangeCols: (c: number) => void;
  hasActive: boolean;
  onClear: () => void;
}) {
  const sortValue = sort.by === 'date' ? (sort.asc ? 'oldest' : 'newest') : (sort.asc ? 'az' : 'za');
  return (
    <>
      <div className="sv-row">
        <span className="sv-label">Layout</span>
        <Segmented value={view} size="sm" onChange={onChangeView} options={[{ value: 'grid', label: 'Grid' }, { value: 'list', label: 'List' }]} />
      </div>
      <div className="sv-row">
        <span className="sv-label">Sort</span>
        <Segmented
          value={sortValue}
          size="sm"
          onChange={(v) => {
            if (v === 'newest') onChangeSort({ by: 'date', asc: false });
            else if (v === 'oldest') onChangeSort({ by: 'date', asc: true });
            else if (v === 'az') onChangeSort({ by: 'name', asc: true });
            else onChangeSort({ by: 'name', asc: false });
          }}
          options={[
            { value: 'newest', label: 'Newest' },
            { value: 'oldest', label: 'Oldest' },
            { value: 'az', label: 'A–Z' },
            { value: 'za', label: 'Z–A' },
          ]}
        />
      </div>
      {view === 'grid' ? (
        <div className="sv-row">
          <span className="sv-label">Grid size</span>
          <GridSizeSlider cols={cols} setCols={onChangeCols} expanded={false} />
        </div>
      ) : null}
      <Button size="sm" variant="ghost" disabled={!hasActive} onClick={onClear}>Clear filters</Button>
    </>
  );
}

export function BrowseHeaderActions({
  path,
  onCreateProject,
  onOpenSession,
  onCreatedDoc,
}: {
  path: BrowsePath;
  onCreateProject: () => void;
  onOpenSession?: () => void;
  onCreatedDoc: (docId: string) => void;
}) {
  const pop = usePopover();
  const projects = useStore((s) => s.projects);
  if (path.kind === 'favorites' || path.kind === 'archived' || path.kind === 'hidden') return null;
  if (path.kind === 'project' && !projects[path.projectId]) return null;
  const activeProjectId = path.kind === 'project' ? path.projectId : null;

  const handleNewSession = () => {
    pop.close();
    if (activeProjectId) newSessionInProject(activeProjectId);
    else newSession();
    setStudioHub(false);
    setUi({ workspace: 'chat', home: false, space: undefined, omni: false, panel: null });
    onOpenSession?.();
  };

  const handleNewDesign = () => {
    pop.close();
    setStudioHub(false);
    newDesign();
    if (activeProjectId) {
      const id = useStore.getState().activeSessionId;
      if (id) assignSessionsToProject([id], activeProjectId);
    }
    onOpenSession?.();
  };

  const handleNewDoc = async (format: 'md' | 'txt') => {
    pop.close();
    try {
      const doc = await createTextDocument({
        name: format === 'md' ? 'Untitled note' : 'Untitled text',
        format,
        text: format === 'md' ? '# Untitled note\n\n' : '',
        projectId: activeProjectId ?? undefined,
      });
      toast(`Created “${doc.name}”.`, 'success');
      onCreatedDoc(doc.id);
    } catch (err) {
      toast((err as Error).message || 'Could not create document.', 'error');
    }
  };

  return (
    <>
      <button
        ref={pop.ref}
        type="button"
        className="browser-icon-pill"
        aria-label="New"
        aria-haspopup="menu"
        aria-expanded={pop.open}
        title="New session, design, document or project"
        onClick={pop.toggle}
      >
        <Plus size={16} />
      </button>
      <Popover open={pop.open} anchor={pop.ref} onClose={pop.close} width={220} align="end" label="Create new">
        <div className="pc-menu" role="menu">
          <button type="button" role="menuitem" className="pc-menu-item" onClick={handleNewSession}>
            <MessageSquare size={15} /><span>New session</span>
          </button>
          <button type="button" role="menuitem" className="pc-menu-item" onClick={handleNewDesign}>
            <PenTool size={15} /><span>New design (Designer)</span>
          </button>
          <button type="button" role="menuitem" className="pc-menu-item" onClick={() => void handleNewDoc('md')}>
            <FileText size={15} /><span>New Markdown (.md)</span>
          </button>
          <button type="button" role="menuitem" className="pc-menu-item" onClick={() => void handleNewDoc('txt')}>
            <FilePlus2 size={15} /><span>New text file (.txt)</span>
          </button>
          <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { pop.close(); onCreateProject(); }}>
            <Folder size={15} /><span>New project folder</span>
          </button>
        </div>
      </Popover>
    </>
  );
}

interface BrowseCrumb {
  label: string;
  target?: BrowsePath;
}

export function BrowsePathBar({
  path,
  projectName,
  onNavigate,
}: {
  path: BrowsePath;
  projectName?: string;
  onNavigate: (next: BrowsePath) => void;
}) {
  const up: BrowsePath | undefined =
    path.kind === 'root' ? undefined : path.kind === 'project' ? { kind: 'projects' } : { kind: 'root' };
  const backLabel = path.kind === 'project' ? 'Projects' : 'Browse';

  const crumbs: BrowseCrumb[] = [{ label: 'Folders', target: path.kind === 'root' ? undefined : { kind: 'root' } }];
  if (path.kind === 'projects') crumbs.push({ label: 'Projects' });
  else if (path.kind === 'project') {
    crumbs.push({ label: 'Projects', target: { kind: 'projects' } });
    crumbs.push({ label: projectName || 'Project' });
  } else if (path.kind === 'favorites') crumbs.push({ label: 'Favorites' });
  else if (path.kind === 'archived') crumbs.push({ label: 'Archived' });
  else if (path.kind === 'hidden') crumbs.push({ label: 'Hidden' });

  return (
    <div className="browse-path-bar" aria-label="Folder path">
      <div className="browse-path-left">
        {up ? (
          <button
            type="button"
            className="browser-back-btn browse-up-btn"
            aria-label={backLabel}
            title={`Up to ${backLabel}`}
            onClick={() => onNavigate(up)}
          >
            <ArrowLeft size={14} />
          </button>
        ) : null}
        <nav className="browse-crumbs" aria-label="Breadcrumb">
          {crumbs.map((c, idx) => (
            <span key={`${c.label}-${idx}`} className="browse-crumb-item">
              {idx > 0 ? <span className="browse-sep" aria-hidden="true">/</span> : null}
              {c.target ? (
                <button type="button" className="browse-crumb-btn" onClick={() => onNavigate(c.target!)}>
                  {c.label}
                </button>
              ) : (
                <span className="browse-crumb-cur" aria-current="page">{c.label}</span>
              )}
            </span>
          ))}
        </nav>
      </div>
    </div>
  );
}

/** Floating bottom pill dock for mobile Sessions (Recents | Projects | Browse + Search or custom rightSlot). */
export function SessionsFloatDock({
  tab,
  searchOpen,
  onRecents,
  onProjects,
  onBrowse,
  onSearch,
  rightSlot,
}: {
  tab: 'recents' | 'projects' | 'browse';
  searchOpen: boolean;
  onRecents: () => void;
  onProjects: () => void;
  onBrowse: () => void;
  onSearch: () => void;
  rightSlot?: ReactNode;
}) {
  return (
    <div className="browser-float-dock sessions-float-dock" role="navigation" aria-label="Sessions sections">
      <div className="browser-seg has-three">
        <button type="button" className={tab === 'recents' ? 'is-on' : ''} aria-pressed={tab === 'recents'} onClick={onRecents}>Recents</button>
        <button type="button" className={tab === 'projects' ? 'is-on' : ''} aria-pressed={tab === 'projects'} onClick={onProjects}>Projects</button>
        <button type="button" className={tab === 'browse' ? 'is-on' : ''} aria-pressed={tab === 'browse'} onClick={onBrowse}>Browse</button>
      </div>
      {rightSlot ?? (
        <button
          type="button"
          className={`browser-icon-pill browser-dock-search${searchOpen ? ' is-on' : ''}`}
          aria-label="Search sessions"
          aria-pressed={searchOpen}
          onClick={onSearch}
        >
          <Search size={20} />
        </button>
      )}
    </div>
  );
}

/** Session search shared by the panel and the top-bar switcher: title, conversation text and generation prompts. */
export function useSessionMatcher(query: string): (s: Session) => boolean {
  const generations = useStore((s) => s.generations);
  const prompts = useMemo(() => {
    const m = new Map<string, string>();
    for (const g of Object.values(generations)) m.set(g.sessionId, `${m.get(g.sessionId) ?? ''} ${g.prompt ?? ''}`.toLowerCase());
    return m;
  }, [generations]);
  return useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return () => true;
    return (s: Session) =>
      s.title.toLowerCase().includes(needle) ||
      s.feed.some((f) => 'text' in f && typeof f.text === 'string' && f.text.toLowerCase().includes(needle)) ||
      (prompts.get(s.id)?.includes(needle) ?? false);
  }, [query, prompts]);
}
