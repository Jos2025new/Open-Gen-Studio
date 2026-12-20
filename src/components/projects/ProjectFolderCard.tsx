import { useState } from 'react';
import { Pencil, Trash } from '../ui/icons';
import { formatRelative } from '../../lib/format';
import { deleteProject, type Project, type ProjectSummary } from '../../store/projects';
import { AssetMedia } from '../ui/AssetMedia';
import { CardMenu, MenuConfirm, MenuItem } from '../ui/PanelControls';
import { ProjectGlyph } from './ProjectIcons';

interface ProjectFolderCardProps {
  project: Project;
  summary: ProjectSummary;
  view: 'grid' | 'list';
  onOpen: () => void;
  onEdit: () => void;
}

function countsLabel(summary: ProjectSummary): string {
  const files = summary.assetCount + summary.libraryCount;
  const parts: string[] = [];
  if (summary.sessionCount) parts.push(`${summary.sessionCount} ${summary.sessionCount === 1 ? 'session' : 'sessions'}`);
  if (files) parts.push(`${files} ${files === 1 ? 'file' : 'files'}`);
  return parts.length ? parts.join(' · ') : 'Empty';
}

export function ProjectFolderCard({ project, summary, view, onOpen, onEdit }: ProjectFolderCardProps) {
  const [confirming, setConfirming] = useState(false);
  const style = project.color ? ({ '--prj-color': project.color } as React.CSSProperties) : undefined;
  const hasItems = summary.totalCount > 0;
  const previews = summary.previewAssetIds.slice(0, 3);
  const badges = summary.kindBadges.slice(0, 3);
  const meta = countsLabel(summary);

  const menu = (
    <CardMenu label={`Actions for ${project.name}`} className="prj-card-menu">
      {(close) =>
        confirming ? (
          <MenuConfirm
            text={`Delete project “${project.name}”? Its sessions and Library files are kept.`}
            action="Delete"
            onCancel={() => setConfirming(false)}
            onConfirm={() => {
              deleteProject(project.id);
              close();
            }}
          />
        ) : (
          <>
            <MenuItem
              icon={Pencil}
              onClick={() => {
                close();
                onEdit();
              }}
            >
              Edit project
            </MenuItem>
            <MenuItem icon={Trash} tone="danger" onClick={() => setConfirming(true)}>
              Delete project
            </MenuItem>
          </>
        )
      }
    </CardMenu>
  );

  if (view === 'list') {
    return (
      <div
        className={`prj-list-row${project.color ? ' has-color' : ''}`}
        style={style}
        role="button"
        tabIndex={0}
        onClick={onOpen}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpen();
          }
        }}
      >
        <span className="prj-list-folder" aria-hidden="true">
          <span className="prj-list-folder-tab" />
          <span className="prj-list-folder-body">
            {project.icon ? <ProjectGlyph icon={project.icon} size={13} /> : null}
          </span>
        </span>
        <span className="prj-list-text">
          <span className="prj-list-name">{project.name}</span>
          {project.description ? <span className="prj-list-desc">{project.description}</span> : null}
        </span>
        <span className="prj-list-meta num">{meta}</span>
        <time className="prj-list-when num" dateTime={new Date(project.updatedAt).toISOString()}>
          {formatRelative(project.updatedAt)}
        </time>
        <span className="prj-list-actions" onClick={(e) => e.stopPropagation()}>
          {menu}
        </span>
      </div>
    );
  }

  return (
    <article
      className={`prj-folder-card${project.color ? ' has-color' : ''}${hasItems ? ' has-items' : ' is-empty'}`}
      style={style}
    >
      <div
        className="prj-folder-hit"
        role="button"
        tabIndex={0}
        aria-label={`Open project ${project.name}`}
        onClick={onOpen}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpen();
          }
        }}
      >
        {/* Backplate + top-left folder tab */}
        <div className="prj-folder-back" aria-hidden="true">
          <span className="prj-folder-tab" />
          {/* Peeking sheets / previews inside the folder */}
          {hasItems ? (
            <div className={`prj-folder-sheets count-${Math.max(previews.length, badges.length, 1)}`}>
              {previews.length > 0 ? (
                previews.map((assetId, idx) => (
                  <span key={assetId} className={`prj-sheet prj-sheet-${idx}`}>
                    <AssetMedia assetId={assetId} hoverPlay={false} autoPlay={false} draggable={false} />
                  </span>
                ))
              ) : (
                badges.map((tag, idx) => (
                  <span key={tag} className={`prj-sheet prj-sheet-tag prj-sheet-${idx}`}>
                    <span>{tag}</span>
                  </span>
                ))
              )}
            </div>
          ) : null}
        </div>

        {/* Front folder flap with title, description, counts and optional icon */}
        <div className="prj-folder-front">
          <div className="prj-folder-body">
            <h3 className="prj-folder-name" title={project.name}>{project.name}</h3>
            {project.description ? (
              <p className="prj-folder-desc" title={project.description}>{project.description}</p>
            ) : null}
            <span className="prj-folder-count num">{meta}</span>
          </div>
          <div className="prj-folder-foot">
            {project.icon ? (
              <span className="prj-folder-icon-badge" aria-hidden="true">
                <ProjectGlyph icon={project.icon} size={14} />
              </span>
            ) : <span />}
            <time className="prj-folder-when num" dateTime={new Date(project.updatedAt).toISOString()}>
              {formatRelative(project.updatedAt)}
            </time>
          </div>
        </div>
      </div>
      <div className="prj-folder-menu-wrap" onClick={(e) => e.stopPropagation()}>
        {menu}
      </div>
    </article>
  );
}
