import { useMemo, useState, type CSSProperties } from 'react';
import { Archive, Check, CheckSquare, ChevronDown, Download, EyeOff, Folder, Images, Plus, Star, Trash } from '../ui/icons';
import { isListed } from '../../lib/assetFilter';
import { setUi, useStore } from '../../store/store';
import { visibleSessions } from '../../store/spaceSession';
import { setUserHidden } from '../../store/userHidden';
import { EMPTY_PROJECT_SUMMARY, assignLibraryItemsToProject, computeProjectSummaries, queryProjectItems, type Project } from '../../store/projects';
import { deleteAssets, downloadAsset } from '../../engine/actions';
import { AssetMedia } from '../ui/AssetMedia';
import { Button, IconButton } from '../ui/primitives';
import { BrowserSelectBar } from '../ui/BrowserChrome';
import { Popover, usePopover } from '../ui/Popover';
import { openLibrary } from './navModel';
import { SessionRow, sessionStats } from './SessionRow';
import { ProjectFolderCard } from '../projects/ProjectFolderCard';
import { ProjectEditorModal } from '../projects/ProjectEditorModal';
import { SendToProjectList } from '../projects/SendToProjectMenu';
import { DocumentTile } from '../projects/DocumentTile';
import { DocumentPreviewModal } from '../projects/DocumentPreviewModal';
import { GalleryTile } from '../gallery/GalleryTiles';
import { LibraryTile } from '../gallery/LibraryTile';
import { formatRelative } from '../../lib/format';
import {
  BROWSE_FILE_TYPES,
  BrowsePathBar,
  type BrowseFileType,
  type BrowsePath,
  type BrowseSort,
  type BrowseViewMode,
} from './BrowseChrome';

export { BrowseFilterContent, BrowseHeaderActions, SessionsFloatDock, browseHeaderMeta } from './BrowseChrome';
export type { BrowseFileType, BrowsePath, BrowseSort, BrowseViewMode } from './BrowseChrome';

interface SessionsBrowseProps {
  path: BrowsePath;
  view: BrowseViewMode;
  sort: BrowseSort;
  cols: number;
  fileType: BrowseFileType;
  onChangeFileType: (next: BrowseFileType) => void;
  query: string;
  pinnedCount: number;
  archivedCount: number;
  hiddenCount: number;
  onNavigate: (next: BrowsePath) => void;
  onOpenSession?: () => void;
  createOpen: boolean;
  onCloseCreate: () => void;
  onRequestCreate: () => void;
  openDocId?: string | null;
  onCloseOpenDoc?: () => void;
}

/** File-manager Browse view for Studio/Sessions: stays inside Browse across Folders, Projects, Favorites, Archived, Hidden and Recent files, with Grid/List modes. */
export function SessionsBrowse({
  path,
  view,
  sort,
  cols,
  fileType,
  onChangeFileType,
  query,
  pinnedCount,
  archivedCount,
  hiddenCount,
  onNavigate,
  onOpenSession,
  createOpen,
  onCloseCreate,
  onRequestCreate,
  openDocId,
  onCloseOpenDoc,
}: SessionsBrowseProps) {
  const sessions = useStore((s) => s.sessions);
  const activeId = useStore((s) => s.activeSessionId);
  const assets = useStore((s) => s.assets);
  const generations = useStore((s) => s.generations);
  const library = useStore((s) => s.library);
  const projects = useStore((s) => s.projects);
  const documents = useStore((s) => s.documents);
  const [previewDocId, setPreviewDocId] = useState<string | null>(null);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [selectingFiles, setSelectingFiles] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(() => new Set());
  const managePop = usePopover();
  const typePop = usePopover();
  const bulkProject = usePopover();
  const bulkDel = usePopover();
  const needle = query.trim().toLowerCase();
  const dir = sort.asc ? 1 : -1;
  const gridStyle = { ['--browse-cols' as string]: cols } as CSSProperties;
  const stopSelectingFiles = () => { setSelectingFiles(false); setSelectedFiles(new Set()); };
  const toggleFile = (id: string) => setSelectedFiles((cur) => {
    const next = new Set(cur);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const stats = useMemo(() => sessionStats(assets, generations), [assets, generations]);
  const summaries = useMemo(
    () => computeProjectSummaries(projects, sessions, assets, library, documents),
    [projects, sessions, assets, library, documents],
  );

  const projectList = useMemo(
    () =>
      Object.values(projects)
        .filter((p) => !needle || p.name.toLowerCase().includes(needle) || (p.description?.toLowerCase().includes(needle) ?? false))
        .sort((a, b) => (sort.by === 'name' ? dir * a.name.localeCompare(b.name) : dir * (a.updatedAt - b.updatedAt))),
    [projects, needle, sort.by, dir],
  );

  const recentAssets = useMemo(
    () =>
      Object.values(assets)
        .filter((a) => isListed(a) && !a.userHidden && (fileType === 'all' || a.kind === fileType) && (!needle || (a.name ?? a.kind).toLowerCase().includes(needle)))
        .sort((a, b) => (sort.by === 'name' ? dir * (a.name ?? a.kind).localeCompare(b.name ?? b.kind) : dir * (a.createdAt - b.createdAt)))
        .slice(0, 12),
    [assets, fileType, needle, sort.by, dir],
  );

  const folderSessions = useMemo(() => {
    if (path.kind !== 'favorites' && path.kind !== 'archived' && path.kind !== 'hidden') return [];
    return visibleSessions(sessions)
      .filter((s) => {
        if (path.kind === 'favorites') return s.pinned && !s.archived && !s.userHidden;
        if (path.kind === 'archived') return Boolean(s.archived);
        return Boolean(s.userHidden);
      })
      .filter((s) => !needle || s.title.toLowerCase().includes(needle))
      .sort((a, b) => (sort.by === 'name' ? dir * a.title.localeCompare(b.title) : dir * (a.updatedAt - b.updatedAt)));
  }, [sessions, path.kind, needle, sort.by, dir]);

  const activeProject = path.kind === 'project' ? projects[path.projectId] ?? null : null;
  const { projSessions, projDocs, projAssets, projLibrary } = useMemo(
    () =>
      activeProject
        ? queryProjectItems(activeProject.id, { sessions, assets, library, documents }, { query, sort, fileType })
        : { projSessions: [], projDocs: [], projAssets: [], projLibrary: [] },
    [activeProject, sessions, assets, library, documents, query, sort, fileType],
  );

  const effectiveDocId = openDocId ?? previewDocId;
  const previewDoc = effectiveDocId ? documents[effectiveDocId] ?? null : null;
  const closePreviewDoc = () => {
    setPreviewDocId(null);
    onCloseOpenDoc?.();
  };

  const modals = (
    <>
      <DocumentPreviewModal doc={previewDoc} onClose={closePreviewDoc} />
      <ProjectEditorModal
        open={createOpen || Boolean(editingProject)}
        initial={editingProject}
        onClose={() => {
          onCloseCreate();
          setEditingProject(null);
        }}
      />
    </>
  );

  const pathBar = (
    <BrowsePathBar
      path={path}
      projectName={activeProject?.name}
      onNavigate={onNavigate}
    />
  );

  if (path.kind === 'projects') {
    return (
      <div className="lib-collections browse-manager" style={gridStyle} aria-label="Browse projects">
        {pathBar}
        {projectList.length === 0 ? (
          <div className="prj-empty-state">
            <span className="prj-empty-icon" aria-hidden="true">
              <Folder size={26} strokeWidth={1.5} />
            </span>
            <h3>{needle ? 'No matching projects' : 'No projects yet'}</h3>
            <p className="muted">
              {needle ? 'Try another search term.' : 'Create a project folder to organize sessions and files.'}
            </p>
            <div className="prj-empty-actions">
              <Button size="sm" variant="secondary" icon={Plus} onClick={onRequestCreate}>New project</Button>
            </div>
          </div>
        ) : view === 'list' ? (
          <div className="prj-list" role="list">
            {projectList.map((project) => (
              <ProjectFolderCard
                key={project.id}
                project={project}
                summary={summaries.get(project.id) ?? EMPTY_PROJECT_SUMMARY}
                view="list"
                onOpen={() => onNavigate({ kind: 'project', projectId: project.id })}
                onEdit={() => setEditingProject(project)}
              />
            ))}
          </div>
        ) : (
          <div className="prj-grid">
            {projectList.map((project) => (
              <ProjectFolderCard
                key={project.id}
                project={project}
                summary={summaries.get(project.id) ?? EMPTY_PROJECT_SUMMARY}
                view="grid"
                onOpen={() => onNavigate({ kind: 'project', projectId: project.id })}
                onEdit={() => setEditingProject(project)}
              />
            ))}
          </div>
        )}
        {modals}
      </div>
    );
  }

  if (path.kind === 'project') {
    const itemView = view === 'list' ? 'list' : 'card';
    const containerCls = view === 'list' ? 'prj-items-list' : 'prj-items-grid';
    const assetIds = projAssets.map((a) => a.id);
    const total = projSessions.length + projDocs.length + projAssets.length + projLibrary.length;

    return (
      <div className="lib-collections browse-manager" style={gridStyle} aria-label={activeProject ? `Browse ${activeProject.name}` : 'Browse project'}>
        {pathBar}
        {!activeProject || total === 0 ? (
          <div className="prj-empty-state">
            <h3>{!activeProject ? 'Project not found' : needle ? 'No matching items' : 'This folder is empty'}</h3>
            <p className="muted">
              {!activeProject
                ? 'This project may have been deleted.'
                : needle
                  ? `Nothing in this folder matches “${query.trim()}”.`
                  : 'Sessions, documents and Library files linked to this project appear here.'}
            </p>
            {!activeProject ? (
              <div className="prj-empty-actions">
                <Button size="sm" variant="secondary" onClick={() => onNavigate({ kind: 'projects' })}>Back to Projects</Button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="prj-detail-sections">
            {projSessions.length > 0 ? (
              <section className="prj-section" aria-label="Project sessions">
                <h3 className="prj-section-title">Sessions <span className="num">{projSessions.length}</span></h3>
                <div className={containerCls}>
                  {projSessions.map((s) => (
                    <SessionRow
                      key={s.id}
                      session={s}
                      active={s.id === activeId}
                      stats={stats.get(s.id)}
                      view={itemView}
                      basis="updated"
                      selecting={false}
                      selected={false}
                      onToggle={() => {}}
                      onOpen={onOpenSession}
                    />
                  ))}
                </div>
              </section>
            ) : null}

            {projDocs.length > 0 ? (
              <section className="prj-section" aria-label="Project documents">
                <h3 className="prj-section-title">Documents <span className="num">{projDocs.length}</span></h3>
                <div className={containerCls} role="list">
                  {projDocs.map((doc) => (
                    <DocumentTile
                      key={doc.id}
                      doc={doc}
                      view={itemView}
                      selecting={false}
                      selected={false}
                      onOpen={() => setPreviewDocId(doc.id)}
                      onToggle={() => {}}
                    />
                  ))}
                </div>
              </section>
            ) : null}

            {projAssets.length + projLibrary.length > 0 ? (
              <section className="prj-section" aria-label="Project files">
                <h3 className="prj-section-title">Library files <span className="num">{projAssets.length + projLibrary.length}</span></h3>
                <div className={containerCls}>
                  {projAssets.map((a, idx) => (
                    <div key={a.id} className="prj-file-wrap">
                      <GalleryTile
                        asset={a}
                        view={itemView}
                        selected={false}
                        selecting={false}
                        onToggle={() => {}}
                        onOpen={() => setUi({ lightbox: { assetIds, index: idx } })}
                      />
                    </div>
                  ))}
                  {projLibrary.map((item) => (
                    <div key={item.id} className="prj-file-wrap">
                      <LibraryTile
                        item={item}
                        view={itemView}
                        onOpenKit={(id) => setUi({ home: true, homeTab: 'gallery', libraryKitId: id })}
                        onOpenStyle={() => setUi({ home: true, homeTab: 'gallery', libraryCategory: 'style' })}
                        kitMenu={(it, close) => (
                          <button
                            type="button"
                            className="menu-item"
                            onClick={() => {
                              assignLibraryItemsToProject([it.id], null);
                              close();
                            }}
                          >
                            Remove from project
                          </button>
                        )}
                      />
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        )}
        {modals}
      </div>
    );
  }

  if (path.kind === 'favorites' || path.kind === 'archived' || path.kind === 'hidden') {
    const itemView = view === 'list' ? 'list' : 'card';
    return (
      <div className="lib-collections browse-manager" style={gridStyle} aria-label={`Browse ${path.kind}`}>
        {pathBar}
        {folderSessions.length === 0 ? (
          <p className="home-empty">{needle ? 'No matching sessions.' : `No ${path.kind} sessions.`}</p>
        ) : (
          <div className={view === 'list' ? 'prj-items-list' : 'prj-items-grid'}>
            {folderSessions.map((s) => (
              <SessionRow
                key={s.id}
                session={s}
                active={s.id === activeId}
                stats={stats.get(s.id)}
                view={itemView}
                basis="updated"
                selecting={false}
                selected={false}
                onToggle={() => {}}
                onOpen={onOpenSession}
              />
            ))}
          </div>
        )}
        {modals}
      </div>
    );
  }

  const activeTypeLabel = BROWSE_FILE_TYPES.find((t) => t.id === fileType)?.label ?? 'Type';
  const visibleSelectedIds = recentAssets.filter((a) => selectedFiles.has(a.id)).map((a) => a.id);

  return (
    <div className="lib-collections browse-manager" style={gridStyle} aria-label="Browse sessions">
      {pathBar}
      <section className="lib-col-section">
        <h3 className="lib-col-heading">Folders</h3>
        <div className={`lib-col-grid${view === 'list' ? ' is-list' : ''}`}>
          <button type="button" className="lib-col-card" onClick={() => onNavigate({ kind: 'projects' })}>
            <span className="lib-col-icon"><Folder size={18} strokeWidth={1.75} /></span>
            <span className="lib-col-meta">
              <span className="lib-col-title">Projects</span>
              <span className="lib-col-count num">{Object.keys(projects).length}</span>
            </span>
          </button>
          <button type="button" className="lib-col-card" onClick={() => onNavigate({ kind: 'favorites' })}>
            <span className="lib-col-icon"><Star size={18} strokeWidth={1.75} /></span>
            <span className="lib-col-meta">
              <span className="lib-col-title">Favorites</span>
              <span className="lib-col-count num">{pinnedCount}</span>
            </span>
          </button>
          <button type="button" className="lib-col-card" onClick={() => onNavigate({ kind: 'archived' })}>
            <span className="lib-col-icon"><Archive size={18} strokeWidth={1.75} /></span>
            <span className="lib-col-meta">
              <span className="lib-col-title">Archived</span>
              <span className="lib-col-count num">{archivedCount}</span>
            </span>
          </button>
          <button type="button" className="lib-col-card" onClick={() => onNavigate({ kind: 'hidden' })}>
            <span className="lib-col-icon"><EyeOff size={18} strokeWidth={1.75} /></span>
            <span className="lib-col-meta">
              <span className="lib-col-title">Hidden</span>
              <span className="lib-col-count num">{hiddenCount}</span>
            </span>
          </button>
        </div>
      </section>

      <section className="lib-col-section">
        <div className="sessions-recent-head">
          <h3 className="lib-col-heading">Recent files</h3>
          <div className="browse-recent-actions">
            <button
              ref={typePop.ref}
              type="button"
              className={`browse-action-btn browse-type-btn${fileType !== 'all' ? ' is-on' : ''}`}
              aria-haspopup="menu"
              aria-expanded={typePop.open}
              onClick={typePop.toggle}
            >
              <span>{fileType === 'all' ? 'Type' : activeTypeLabel}</span>
              <ChevronDown size={13} />
            </button>
            <Popover open={typePop.open} anchor={typePop.ref} onClose={typePop.close} width={160} align="end" placement="bottom-start" label="Filter by file type">
              <div className="pc-menu" role="menu">
                {BROWSE_FILE_TYPES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={fileType === t.id}
                    className={`pc-menu-item${fileType === t.id ? ' is-on' : ''}`}
                    onClick={() => { onChangeFileType(t.id); typePop.close(); }}
                  >
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>
            </Popover>
            {selectingFiles ? (
              <button type="button" className="browse-action-btn is-on" onClick={stopSelectingFiles}>
                Done
              </button>
            ) : (
              <>
                <button
                  ref={managePop.ref}
                  type="button"
                  className="browse-action-btn"
                  aria-haspopup="menu"
                  aria-expanded={managePop.open}
                  onClick={managePop.toggle}
                >
                  Manage
                </button>
                <Popover open={managePop.open} anchor={managePop.ref} onClose={managePop.close} width={200} align="end" placement="bottom-start" label="Manage recent files">
                  <div className="pc-menu" role="menu">
                    <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { managePop.close(); setSelectingFiles(true); }}>
                      <CheckSquare size={15} /><span>Select files</span>
                    </button>
                    <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { managePop.close(); openLibrary(); }}>
                      <Images size={15} /><span>Open Library</span>
                    </button>
                    <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { managePop.close(); onNavigate({ kind: 'archived' }); }}>
                      <Archive size={15} /><span>View archived</span>
                    </button>
                  </div>
                </Popover>
              </>
            )}
          </div>
        </div>
        {recentAssets.length ? (
          view === 'list' ? (
            <div className="browse-file-list" role="list">
              {recentAssets.map((a, index) => {
                const isSel = selectedFiles.has(a.id);
                return (
                  <button
                    key={a.id}
                    type="button"
                    role="listitem"
                    className={`browse-file-row${isSel ? ' is-selected' : ''}`}
                    aria-pressed={selectingFiles ? isSel : undefined}
                    onClick={() => selectingFiles ? toggleFile(a.id) : setUi({ lightbox: { assetIds: recentAssets.map((x) => x.id), index } })}
                  >
                    {selectingFiles ? (
                      <span className={`browse-file-check${isSel ? ' is-on' : ''}`} aria-hidden="true">
                        {isSel ? <Check size={12} /> : null}
                      </span>
                    ) : null}
                    <span className="browse-file-thumb">
                      <AssetMedia assetId={a.id} hoverPlay={false} autoPlay={false} draggable={false} />
                    </span>
                    <span className="browse-file-name truncate">{a.name || `Untitled ${a.kind}`}</span>
                    <span className="browse-file-kind">{a.kind}</span>
                    <span className="browse-file-when">{formatRelative(a.createdAt)}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="sessions-recent-grid">
              {recentAssets.map((a, index) => {
                const isSel = selectedFiles.has(a.id);
                return (
                  <button
                    key={a.id}
                    type="button"
                    className={`sessions-recent-thumb${isSel ? ' is-selected' : ''}`}
                    aria-label={a.name || `Open ${a.kind}`}
                    aria-pressed={selectingFiles ? isSel : undefined}
                    onClick={() => selectingFiles ? toggleFile(a.id) : setUi({ lightbox: { assetIds: recentAssets.map((x) => x.id), index } })}
                  >
                    <AssetMedia assetId={a.id} hoverPlay={false} autoPlay={false} draggable={false} />
                    {selectingFiles ? (
                      <span className={`browse-thumb-check${isSel ? ' is-on' : ''}`} aria-hidden="true">
                        {isSel ? <Check size={12} /> : null}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )
        ) : (
          <p className="home-empty">{needle ? 'No matching files.' : 'No files yet.'}</p>
        )}
      </section>
      {selectingFiles ? (
        <BrowserSelectBar
          selectedCount={visibleSelectedIds.length}
          left={
            <>
              <button type="button" className="sb-link" onClick={() => setSelectedFiles(new Set(recentAssets.map((x) => x.id)))}>Select all</button>
              <Button size="sm" variant="ghost" onClick={stopSelectingFiles}>Done</Button>
            </>
          }
          right={
            <>
              <IconButton ref={bulkProject.ref} icon={Folder} label="Move to project" size="sm" disabled={!visibleSelectedIds.length} onClick={bulkProject.toggle} />
              <Popover open={bulkProject.open} anchor={bulkProject.ref} onClose={bulkProject.close} width={240} label="Move files to project">
                <SendToProjectList kind="asset" ids={visibleSelectedIds} onDone={() => { bulkProject.close(); stopSelectingFiles(); }} />
              </Popover>
              <IconButton icon={Download} label="Download selected" size="sm" disabled={!visibleSelectedIds.length} onClick={() => { visibleSelectedIds.forEach((id) => void downloadAsset(id)); stopSelectingFiles(); }} />
              <IconButton icon={EyeOff} label="Hide selected" size="sm" disabled={!visibleSelectedIds.length} onClick={() => { setUserHidden('asset', visibleSelectedIds, true); stopSelectingFiles(); }} />
              <IconButton ref={bulkDel.ref} icon={Trash} label="Delete selected" size="sm" tone="danger" disabled={!visibleSelectedIds.length} onClick={bulkDel.toggle} />
              <Popover open={bulkDel.open} anchor={bulkDel.ref} onClose={bulkDel.close} width={280} label="Delete files">
                <div className="confirm">
                  <p>Delete {visibleSelectedIds.length} selected {visibleSelectedIds.length === 1 ? 'file' : 'files'} permanently?</p>
                  <div className="spend-actions">
                    <Button variant="ghost" onClick={bulkDel.close}>Cancel</Button>
                    <Button variant="danger" onClick={() => { deleteAssets(visibleSelectedIds); bulkDel.close(); stopSelectingFiles(); }}>
                      Delete {visibleSelectedIds.length}
                    </Button>
                  </div>
                </div>
              </Popover>
            </>
          }
        />
      ) : null}
      {modals}
    </div>
  );
}
