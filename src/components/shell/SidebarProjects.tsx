import { useMemo, useState } from 'react';
import { Folder, Plus } from '../ui/icons';
import { useStore } from '../../store/store';
import { useStudioHub, useStudioHubTab } from '../../lib/studioHub';
import { computeProjectSummaries } from '../../store/projects';
import { openProjects } from './navModel';
import { ProjectGlyph } from '../projects/ProjectIcons';
import { ProjectEditorModal } from '../projects/ProjectEditorModal';
import '../projects/ProjectsLayout.css';
import '../projects/ProjectDocs.css';

const MAX_SIDEBAR_PROJECTS = 10;

export function SidebarProjects({ onNavigate }: { onNavigate?: () => void }) {
  const projects = useStore((s) => s.projects);
  const sessions = useStore((s) => s.sessions);
  const assets = useStore((s) => s.assets);
  const library = useStore((s) => s.library);
  const documents = useStore((s) => s.documents);
  const home = useStore((s) => Boolean(s.ui.home));
  const homeTab = useStore((s) => s.ui.homeTab ?? 'home');
  const activeProjectId = useStore((s) => s.ui.activeProjectId ?? null);
  const studioHubOpen = useStudioHub();
  const studioHubTab = useStudioHubTab();
  const inProjects = (studioHubOpen && studioHubTab === 'projects') || (home && homeTab === 'projects');
  const [creating, setCreating] = useState(false);

  const summaries = useMemo(
    () => computeProjectSummaries(projects, sessions, assets, library, documents),
    [projects, sessions, assets, library, documents],
  );

  const list = useMemo(
    () => Object.values(projects).sort((a, b) => b.updatedAt - a.updatedAt),
    [projects],
  );

  const shown = list.slice(0, MAX_SIDEBAR_PROJECTS);
  const inProjectsRoot = inProjects && !activeProjectId;

  return (
    <section className="nav-section nav-projects" aria-label="Projects">
      <div className="nav-head nav-sessions-head">
        <button
          type="button"
          className={`nav-head-title${inProjectsRoot ? ' is-active' : ''}`}
          onClick={() => {
            openProjects(null);
            onNavigate?.();
          }}
          title="Open all projects"
        >
          <span>Projects</span>
          {list.length > 0 ? <span className="nav-count num">{list.length}</span> : null}
        </button>
        <div className="nav-head-actions">
          <button
            type="button"
            className="nav-head-btn"
            aria-label="New project"
            data-tip="New project"
            data-tip-side="right"
            onClick={() => setCreating(true)}
          >
            <Plus size={13} />
          </button>
        </div>
      </div>

      <div className="nav-list nav-projects-list" role="list">
        {shown.map((p) => {
          const isCurrent = inProjects && activeProjectId === p.id;
          const count = summaries.get(p.id)?.totalCount ?? 0;
          return (
            <button
              key={p.id}
              type="button"
              role="listitem"
              className={`nav-item is-row nav-project-item${isCurrent ? ' is-active' : ''}`}
              aria-current={isCurrent ? 'page' : undefined}
              title={p.description ? `${p.name} — ${p.description}` : p.name}
              onClick={() => {
                openProjects(p.id);
                onNavigate?.();
              }}
            >
              <span
                className={`nav-prj-dot${p.color ? ' has-color' : ''}`}
                style={p.color ? ({ '--prj-color': p.color } as React.CSSProperties) : undefined}
                aria-hidden="true"
              >
                {p.icon ? <ProjectGlyph icon={p.icon} size={12} /> : <Folder size={13} strokeWidth={1.7} />}
              </span>
              <span className="nav-item-label">{p.name}</span>
              {count > 0 ? <span className="nav-count num nav-prj-count">{count}</span> : null}
            </button>
          );
        })}
        {list.length === 0 ? (
          <button
            type="button"
            className="nav-item is-row nav-more"
            onClick={() => setCreating(true)}
          >
            <Plus size={14} strokeWidth={1.7} />
            <span className="nav-item-label">Create project</span>
          </button>
        ) : list.length > MAX_SIDEBAR_PROJECTS ? (
          <button
            type="button"
            className="nav-item is-row nav-more"
            onClick={() => {
              openProjects(null);
              onNavigate?.();
            }}
          >
            <Folder size={14} strokeWidth={1.7} />
            <span className="nav-item-label">All projects</span>
          </button>
        ) : null}
      </div>

      <ProjectEditorModal
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={(created) => {
          openProjects(created.id);
          onNavigate?.();
        }}
      />
    </section>
  );
}
