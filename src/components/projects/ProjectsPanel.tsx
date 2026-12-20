import { useMemo, useState, type ReactNode } from 'react';
import { Folder, Plus } from '../ui/icons';
import { setUi, useStore } from '../../store/store';
import { EMPTY_PROJECT_SUMMARY, computeProjectSummaries, type Project } from '../../store/projects';
import { BrowserHeader, BrowserSearchBar } from '../ui/BrowserChrome';
import { Button, Segmented } from '../ui/primitives';
import { usePref } from '../ui/hooks';
import { ProjectEditorModal } from './ProjectEditorModal';
import { ProjectFolderCard } from './ProjectFolderCard';
import { ProjectDetailView } from './ProjectDetailView';
import './ProjectsLayout.css';

type ProjectSort = 'recent' | 'name' | 'items';
type ProjectView = 'grid' | 'list';

export function ProjectsPanel({
  titleOverride,
  headerLeftExtra,
  onOpenSession,
}: {
  titleOverride?: string;
  headerLeftExtra?: ReactNode;
  onOpenSession?: () => void;
} = {}) {
  const projects = useStore((s) => s.projects);
  const sessions = useStore((s) => s.sessions);
  const assets = useStore((s) => s.assets);
  const library = useStore((s) => s.library);
  const documents = useStore((s) => s.documents);
  const activeProjectId = useStore((s) => s.ui.activeProjectId ?? null);

  const [q, setQ] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [sort, setSort] = usePref<ProjectSort>('ogs.projectsSort', 'recent');
  const [view, setView] = usePref<ProjectView>('ogs.projectsView', 'grid');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);

  const summaries = useMemo(
    () => computeProjectSummaries(projects, sessions, assets, library, documents),
    [projects, sessions, assets, library, documents],
  );

  const activeProject = activeProjectId ? projects[activeProjectId] ?? null : null;

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const arr = Object.values(projects).filter(
      (p) =>
        !needle ||
        p.name.toLowerCase().includes(needle) ||
        (p.description?.toLowerCase().includes(needle) ?? false),
    );
    arr.sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name);
      if (sort === 'items') {
        const diff = (summaries.get(b.id)?.totalCount ?? 0) - (summaries.get(a.id)?.totalCount ?? 0);
        if (diff !== 0) return diff;
      }
      return b.updatedAt - a.updatedAt;
    });
    return arr;
  }, [projects, q, sort, summaries]);

  const openCreate = () => {
    setEditing(null);
    setEditorOpen(true);
  };

  const openEdit = (project: Project) => {
    setEditing(project);
    setEditorOpen(true);
  };

  const modal = (
    <ProjectEditorModal
      open={editorOpen}
      initial={editing}
      onClose={() => {
        setEditorOpen(false);
        setEditing(null);
      }}
    />
  );

  if (activeProject) {
    return (
      <div className="projects-panel" role="region" aria-label={`Project ${activeProject.name}`}>
        <ProjectDetailView
          key={activeProject.id}
          project={activeProject}
          onBack={() => setUi({ activeProjectId: null })}
          onEdit={() => openEdit(activeProject)}
          onOpenSession={onOpenSession}
        />
        {modal}
      </div>
    );
  }

  return (
    <div className="projects-panel" role="region" aria-label="Projects">
      <BrowserHeader
        title={titleOverride ?? 'Projects'}
        subtitle={`${list.length} ${list.length === 1 ? 'project' : 'projects'}`}
        leftExtra={headerLeftExtra}
        actions={
          <button
            type="button"
            className="browser-icon-pill"
            aria-label="New project"
            title="New project"
            onClick={openCreate}
          >
            <Plus size={16} />
          </button>
        }
        filterActive={false}
        filterContent={(close) => (
          <>
            <div className="sv-row">
              <span className="sv-label">Layout</span>
              <Segmented
                value={view}
                size="sm"
                onChange={(v) => { setView(v); close(); }}
                options={[{ value: 'grid', label: 'Grid' }, { value: 'list', label: 'List' }]}
              />
            </div>
            <div className="sv-row">
              <span className="sv-label">Sort</span>
              <Segmented
                value={sort}
                size="sm"
                onChange={(v) => { setSort(v); close(); }}
                options={[{ value: 'recent', label: 'Recent' }, { value: 'name', label: 'Name' }, { value: 'items', label: 'Most items' }]}
              />
            </div>
          </>
        )}
        searchOpen={searchOpen}
        onToggleSearch={() => {
          setSearchOpen((v) => !v);
          if (searchOpen) setQ('');
        }}
      />

      <BrowserSearchBar
        open={searchOpen}
        value={q}
        onChange={setQ}
        onClose={() => {
          setQ('');
          setSearchOpen(false);
        }}
        placeholder="Search projects…"
      />

      {list.length === 0 ? (
        <div className="prj-empty-state">
          <span className="prj-empty-icon" aria-hidden="true">
            <Folder size={28} strokeWidth={1.5} />
          </span>
          <h3>{q ? 'No matching projects' : 'Organize your work in Projects'}</h3>
          <p className="muted">
            {q
              ? 'Try another search term or create a new project.'
              : 'Group related sessions and Library files in custom-colored folders.'}
          </p>
          <div className="prj-empty-actions">
            <Button size="sm" variant="secondary" icon={Plus} onClick={openCreate}>
              New project
            </Button>
          </div>
        </div>
      ) : view === 'list' ? (
        <div className="prj-list" role="list">
          {list.map((project) => (
            <ProjectFolderCard
              key={project.id}
              project={project}
              summary={summaries.get(project.id) ?? EMPTY_PROJECT_SUMMARY}
              view="list"
              onOpen={() => setUi({ activeProjectId: project.id })}
              onEdit={() => openEdit(project)}
            />
          ))}
        </div>
      ) : (
        <div className="prj-grid">
          {list.map((project) => (
            <ProjectFolderCard
              key={project.id}
              project={project}
              summary={summaries.get(project.id) ?? EMPTY_PROJECT_SUMMARY}
              view="grid"
              onOpen={() => setUi({ activeProjectId: project.id })}
              onEdit={() => openEdit(project)}
            />
          ))}
        </div>
      )}

      {modal}
    </div>
  );
}
