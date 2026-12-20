import { useMemo, useState } from 'react';
import {
  CheckSquare,
  Download,
  FolderInput,
  FolderOutput,
  Paperclip,
  Pencil,
  Plus,
  Trash,
  X,
} from '../ui/icons';
import { setComposer, setUi, toast, useStore } from '../../store/store';
import { setStudioHub } from '../../lib/studioHub';
import { downloadAsset } from '../../engine/actions';
import {
  assignAssetsToProject,
  assignLibraryItemsToProject,
  assignSessionsToProject,
  newSessionInProject,
  queryProjectItems,
  type Project,
} from '../../store/projects';
import { assignDocumentsToProject, deleteDocument } from '../../store/documents';
import { downloadDocument } from '../../engine/documentFiles';
import { BrowserHeader, BrowserSearchBar, BrowserSelectBar } from '../ui/BrowserChrome';
import { LayoutSegmented, MenuItem, asItemView, type ItemView } from '../ui/PanelControls';
import { usePref } from '../ui/hooks';
import { Button, IconButton } from '../ui/primitives';
import { Popover, usePopover } from '../ui/Popover';
import { SessionRow, sessionStats } from '../shell/SessionRow';
import { GalleryTile } from '../gallery/GalleryTiles';
import { LibraryTile } from '../gallery/LibraryTile';
import { ProjectGlyph } from './ProjectIcons';
import { DocumentTile } from './DocumentTile';
import { DocumentPreviewModal } from './DocumentPreviewModal';
import { AddProjectItemsPopover } from './AddProjectItemsPopover';

type DetailTab = 'all' | 'sessions' | 'library' | 'documents';

export function ProjectDetailView({
  project,
  onBack,
  onEdit,
  onOpenSession,
}: {
  project: Project;
  onBack: () => void;
  onEdit: () => void;
  onOpenSession?: () => void;
}) {
  const sessions = useStore((s) => s.sessions);
  const activeSessionId = useStore((s) => s.activeSessionId);
  const assets = useStore((s) => s.assets);
  const generations = useStore((s) => s.generations);
  const library = useStore((s) => s.library);
  const documents = useStore((s) => s.documents);

  const [tab, setTab] = useState<DetailTab>('all');
  const [storedView, setStoredView] = usePref<ItemView>('ogs.projectDetailView', 'card');
  const layout = asItemView(storedView);
  const [q, setQ] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [previewDocId, setPreviewDocId] = useState<string | null>(null);
  const [selectingMode, setSelectingMode] = useState(false);
  const [selectedDocs, setSelectedDocs] = useState<Set<string>>(() => new Set());
  const [selectedSessions, setSelectedSessions] = useState<Set<string>>(() => new Set());
  const [selectedAssets, setSelectedAssets] = useState<Set<string>>(() => new Set());
  const addPop = usePopover();
  const bulkDelPop = usePopover();

  const stats = useMemo(() => sessionStats(assets, generations), [assets, generations]);
  const needle = q.trim().toLowerCase();

  const { projSessions, projDocs, projAssets, projLibrary } = useMemo(
    () => queryProjectItems(project.id, { sessions, assets, library, documents }, { query: q }),
    [project.id, sessions, assets, library, documents, q],
  );

  const selectedCount = selectedDocs.size + selectedSessions.size + selectedAssets.size;
  const selecting = selectingMode || selectedCount > 0;

  const clearSelection = () => {
    setSelectingMode(false);
    setSelectedDocs(new Set());
    setSelectedSessions(new Set());
    setSelectedAssets(new Set());
  };

  const toggleIn = (setter: React.Dispatch<React.SetStateAction<Set<string>>>, id: string) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllVisible = () => {
    if (tab === 'all' || tab === 'documents') setSelectedDocs(new Set(projDocs.map((d) => d.id)));
    if (tab === 'all' || tab === 'sessions') setSelectedSessions(new Set(projSessions.map((s) => s.id)));
    if (tab === 'all' || tab === 'library') setSelectedAssets(new Set(projAssets.map((a) => a.id)));
  };

  const bulkRemoveFromProject = () => {
    if (selectedDocs.size) assignDocumentsToProject([...selectedDocs], null);
    if (selectedSessions.size) assignSessionsToProject([...selectedSessions], null);
    if (selectedAssets.size) assignAssetsToProject([...selectedAssets], null);
    clearSelection();
  };

  const bulkAttachToChat = () => {
    const ids = [...selectedDocs, ...selectedAssets];
    if (!ids.length) return;
    setComposer((c) => ({
      attachments: [...c.attachments, ...ids.filter((id) => !c.attachments.includes(id))],
    }));
    toast(`Attached ${ids.length} ${ids.length === 1 ? 'item' : 'items'} to chat.`, 'success');
    clearSelection();
  };

  const bulkDownload = () => {
    selectedDocs.forEach((id) => void downloadDocument(id));
    selectedAssets.forEach((id) => void downloadAsset(id));
    clearSelection();
  };

  const bulkDeleteDocs = () => {
    selectedDocs.forEach((id) => deleteDocument(id));
    clearSelection();
  };

  const previewDoc = previewDocId ? documents[previewDocId] ?? null : null;
  const totalMedia = projAssets.length + projLibrary.length;
  const totalFiles = totalMedia + projDocs.length;
  const totalItems = projSessions.length + totalFiles;
  const visibleItems =
    tab === 'sessions'
      ? projSessions.length
      : tab === 'documents'
        ? projDocs.length
        : tab === 'library'
          ? totalMedia
          : totalItems;
  const emptyHeading = needle
    ? 'No matching items'
    : tab === 'all'
      ? 'This project is empty'
      : `No ${tab} in this project`;
  const emptyBody = needle
    ? `Nothing in ${tab === 'all' ? `“${project.name}”` : tab} matches “${q.trim()}”.`
    : tab === 'all'
      ? 'Start a session here, link files from Library, or import .md, .txt, .docx, .pdf and .svg from your device.'
      : `Add ${tab} to “${project.name}” to see them here.`;
  const assetIds = useMemo(() => projAssets.map((a) => a.id), [projAssets]);

  const startSessionHere = () => {
    newSessionInProject(project.id);
    setStudioHub(false);
    setUi({ workspace: 'chat', home: false, space: undefined, omni: false, panel: null });
    onOpenSession?.();
  };

  const containerCls = layout === 'list' ? 'prj-items-list' : layout === 'tile' ? 'prj-items-tiles' : 'prj-items-grid';

  return (
    <div className="projects-detail">
      <BrowserHeader
        title={project.name}
        subtitle={`${projSessions.length} ${projSessions.length === 1 ? 'session' : 'sessions'} · ${totalFiles} ${totalFiles === 1 ? 'file' : 'files'}`}
        onBack={onBack}
        backLabel="Back to Projects"
        leftExtra={
          <span
            className={`prj-detail-pill${project.color ? ' has-color' : ''}`}
            style={project.color ? ({ '--prj-color': project.color } as React.CSSProperties) : undefined}
            aria-hidden="true"
          >
            {project.icon ? <ProjectGlyph icon={project.icon} size={14} /> : null}
          </span>
        }
        actions={
          <>
            <Button ref={addPop.ref} size="sm" variant="secondary" icon={FolderInput} onClick={addPop.toggle}>
              Add items
            </Button>
            <Button size="sm" variant="secondary" icon={Plus} onClick={startSessionHere}>
              New session
            </Button>
            <Popover open={addPop.open} anchor={addPop.ref} onClose={addPop.close} width={336} align="end" label="Add items to project">
              <AddProjectItemsPopover
                project={project}
                onClose={addPop.close}
                onOpenDoc={(d) => setPreviewDocId(d.id)}
              />
            </Popover>
          </>
        }
        filterActive={false}
        filterContent={() => (
          <div className="sv-row">
            <span className="sv-label">Layout</span>
            <LayoutSegmented value={layout} onChange={setStoredView} tiles />
          </div>
        )}
        selecting={selecting}
        onToggleSelect={() => (selecting ? clearSelection() : setSelectingMode(true))}
        manageContent={(close) => (
          <>
            <MenuItem icon={CheckSquare} onClick={() => { close(); setSelectingMode(true); }}>Select items</MenuItem>
            <MenuItem icon={Pencil} onClick={() => { close(); onEdit(); }}>Edit project</MenuItem>
          </>
        )}
        searchOpen={searchOpen}
        onToggleSearch={() => {
          setSearchOpen((v) => !v);
          if (searchOpen) setQ('');
        }}
      />

      {project.description ? <p className="prj-detail-desc">{project.description}</p> : null}

      <BrowserSearchBar
        open={searchOpen}
        value={q}
        onChange={setQ}
        onClose={() => {
          setQ('');
          setSearchOpen(false);
        }}
        placeholder={`Search inside ${project.name}…`}
      />

      {/* Filter capsule reusing OGS .browser-seg */}
      <div className="browser-seg prj-detail-seg" role="tablist" aria-label="Project contents">
        <button type="button" role="tab" aria-selected={tab === 'all'} className={tab === 'all' ? 'is-on' : ''} onClick={() => setTab('all')}>
          All <span className="num">{totalItems}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'sessions'} className={tab === 'sessions' ? 'is-on' : ''} onClick={() => setTab('sessions')}>
          Sessions <span className="num">{projSessions.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'documents'} className={tab === 'documents' ? 'is-on' : ''} onClick={() => setTab('documents')}>
          Documents <span className="num">{projDocs.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'library'} className={tab === 'library' ? 'is-on' : ''} onClick={() => setTab('library')}>
          Library <span className="num">{totalMedia}</span>
        </button>
      </div>

      {visibleItems === 0 ? (
        <div className="prj-empty-state">
          <h3>{emptyHeading}</h3>
          <p className="muted">{emptyBody}</p>
          {needle ? null : (
            <div className="prj-empty-actions">
              <Button size="sm" variant="secondary" icon={Plus} onClick={startSessionHere}>New session</Button>
              <Button size="sm" variant="ghost" icon={FolderInput} onClick={addPop.toggle}>Add items</Button>
            </div>
          )}
        </div>
      ) : (
        <div className="prj-detail-sections">
          {(tab === 'all' || tab === 'sessions') && projSessions.length > 0 ? (
            <section className="prj-section" aria-label="Project sessions">
              <h3 className="prj-section-title">Sessions <span className="num">{projSessions.length}</span></h3>
              <div className={containerCls}>
                {projSessions.map((s) => (
                  <SessionRow
                    key={s.id}
                    session={s}
                    active={s.id === activeSessionId}
                    stats={stats.get(s.id)}
                    view={layout}
                    basis="updated"
                    selecting={selecting}
                    selected={selectedSessions.has(s.id)}
                    onToggle={() => toggleIn(setSelectedSessions, s.id)}
                    onOpen={onOpenSession}
                  />
                ))}
              </div>
            </section>
          ) : null}

          {(tab === 'all' || tab === 'documents') && projDocs.length > 0 ? (
            <section className="prj-section" aria-label="Project documents">
              <h3 className="prj-section-title">Documents <span className="num">{projDocs.length}</span></h3>
              <div className={containerCls} role="list">
                {projDocs.map((doc) => (
                  <DocumentTile
                    key={doc.id}
                    doc={doc}
                    view={layout}
                    selecting={selecting}
                    selected={selectedDocs.has(doc.id)}
                    onOpen={() => setPreviewDocId(doc.id)}
                    onToggle={() => toggleIn(setSelectedDocs, doc.id)}
                  />
                ))}
              </div>
            </section>
          ) : null}

          {(tab === 'all' || tab === 'library') && totalMedia > 0 ? (
            <section className="prj-section" aria-label="Project Library files">
              <h3 className="prj-section-title">Library <span className="num">{totalMedia}</span></h3>
              {projAssets.length > 0 ? (
                <div className={containerCls}>
                  {projAssets.map((a, idx) => (
                    <div key={a.id} className="prj-file-wrap">
                      <GalleryTile
                        asset={a}
                        selected={selectedAssets.has(a.id)}
                        selecting={selecting}
                        view={layout}
                        onOpen={() => setUi({ lightbox: { assetIds, index: idx } })}
                        onToggle={() => toggleIn(setSelectedAssets, a.id)}
                      />
                    </div>
                  ))}
                </div>
              ) : null}
              {projLibrary.length > 0 ? (
                <div className={containerCls}>
                  {projLibrary.map((item) => (
                    <LibraryTile
                      key={item.id}
                      item={item}
                      view={layout}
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
                          <FolderOutput size={14} />
                          <span className="menu-label">Remove from project</span>
                        </button>
                      )}
                    />
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}
        </div>
      )}

      <BrowserSelectBar
        className="prj-bulk-bar"
        selectedCount={selectedCount}
        left={
          <>
            <Button size="sm" variant="ghost" onClick={selectAllVisible}>All</Button>
            <Button size="sm" variant="ghost" onClick={clearSelection}>Done</Button>
          </>
        }
        right={
          <>
            {selectedDocs.size + selectedAssets.size > 0 ? (
              <>
                <IconButton icon={Paperclip} label="Attach to chat" size="sm" onClick={bulkAttachToChat} />
                <IconButton icon={Download} label="Download" size="sm" onClick={bulkDownload} />
              </>
            ) : null}
            <IconButton icon={FolderOutput} label="Remove from project" size="sm" onClick={bulkRemoveFromProject} />
            {selectedDocs.size > 0 && selectedSessions.size === 0 && selectedAssets.size === 0 ? (
              <>
                <IconButton ref={bulkDelPop.ref} icon={Trash} label="Delete documents" size="sm" tone="danger" onClick={bulkDelPop.toggle} />
                <Popover open={bulkDelPop.open} anchor={bulkDelPop.ref} onClose={bulkDelPop.close} width={280} label="Delete documents">
                  <div className="confirm">
                    <p>Delete {selectedDocs.size} {selectedDocs.size === 1 ? 'document' : 'documents'} permanently?</p>
                    <div className="spend-actions">
                      <Button variant="ghost" onClick={bulkDelPop.close}>Cancel</Button>
                      <Button variant="danger" onClick={() => { bulkDelPop.close(); bulkDeleteDocs(); }}>Delete</Button>
                    </div>
                  </div>
                </Popover>
              </>
            ) : null}
            <IconButton icon={X} label="Clear selection" size="sm" onClick={clearSelection} />
          </>
        }
      />

      <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDocId(null)} />
    </div>
  );
}
