import { useState } from 'react';
import { Check, ChevronLeft, Folder, FolderOutput, Plus } from '../ui/icons';
import { useStore } from '../../store/store';
import {
  assignAssetsToProject,
  assignLibraryItemsToProject,
  assignSessionsToProject,
  createProject,
} from '../../store/projects';
import { assignDocumentsToProject } from '../../store/documents';
import { Button, MenuItem } from '../ui/primitives';
import { ProjectGlyph } from './ProjectIcons';

export type ProjectTargetKind = 'session' | 'asset' | 'subject' | 'document';

/**
 * Reusable menu body to assign one or more sessions, assets or library items to a Project,
 * remove them from their current Project, or create a new Project inline.
 */
export function SendToProjectList({
  kind,
  ids,
  currentProjectId,
  onBack,
  onDone,
}: {
  kind: ProjectTargetKind;
  ids: string[];
  currentProjectId?: string;
  onBack?: () => void;
  onDone: () => void;
}) {
  const projects = useStore((s) => s.projects);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');

  const list = Object.values(projects).sort((a, b) => b.updatedAt - a.updatedAt);

  const assign = (projectId: string | null) => {
    if (kind === 'session') assignSessionsToProject(ids, projectId);
    else if (kind === 'asset') assignAssetsToProject(ids, projectId);
    else if (kind === 'document') assignDocumentsToProject(ids, projectId);
    else assignLibraryItemsToProject(ids, projectId);
    onDone();
  };

  if (creating) {
    return (
      <form
        className="prj-inline-new"
        onSubmit={(e) => {
          e.preventDefault();
          const trimmed = newName.trim();
          if (!trimmed) return;
          const created = createProject({ name: trimmed });
          assign(created.id);
        }}
      >
        <div className="prj-inline-head">
          <button type="button" className="prj-inline-back" onClick={() => setCreating(false)} aria-label="Back">
            <ChevronLeft size={14} />
          </button>
          <span>New project</span>
        </div>
        <input
          autoFocus
          type="text"
          value={newName}
          maxLength={80}
          placeholder="Project name…"
          onChange={(e) => setNewName(e.target.value)}
        />
        <Button size="sm" variant="primary" type="submit" disabled={!newName.trim()}>
          Create & move
        </Button>
      </form>
    );
  }

  return (
    <div className="menu prj-move-menu">
      {onBack ? (
        <MenuItem icon={ChevronLeft} label="Move to project" onClick={onBack} />
      ) : (
        <div className="menu-sep-label">Move to project</div>
      )}
      {list.length ? (
        list.map((p) => {
          const active = currentProjectId === p.id;
          return (
            <button
              key={p.id}
              type="button"
              className={`menu-item${active ? ' is-active' : ''}`}
              role="menuitem"
              onClick={() => assign(p.id)}
            >
              <span
                className={`prj-menu-dot${p.color ? ' has-color' : ''}`}
                style={p.color ? ({ '--prj-color': p.color } as React.CSSProperties) : undefined}
              >
                {p.icon ? <ProjectGlyph icon={p.icon} size={12} /> : <Folder size={12} />}
              </span>
              <span className="menu-label">{p.name}</span>
              {active ? <Check size={13} className="prj-menu-check" /> : null}
            </button>
          );
        })
      ) : (
        <div className="prj-move-empty">No projects yet.</div>
      )}
      {currentProjectId ? (
        <MenuItem icon={FolderOutput} label="Remove from project" onClick={() => assign(null)} />
      ) : null}
      <MenuItem icon={Plus} label="New project…" onClick={() => setCreating(true)} />
    </div>
  );
}
