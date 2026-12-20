import type { MouseEvent } from 'react';
import {
  BookOpen,
  Box,
  Camera,
  Film,
  Flag,
  Folder,
  Layers,
  LayoutGrid,
  Lightbulb,
  Music,
  Palette,
  PenTool,
  Sparkles,
  Star,
  Tag,
  Zap,
  type LucideIcon,
} from '../ui/icons';
import type { Project, ProjectIconId } from '../../store/projects';
import { openProjects } from '../shell/navModel';

export const PROJECT_ICON_MAP: Record<ProjectIconId, { label: string; icon: LucideIcon }> = {
  folder: { label: 'Folder', icon: Folder },
  sparkles: { label: 'Sparkles', icon: Sparkles },
  palette: { label: 'Palette', icon: Palette },
  camera: { label: 'Camera', icon: Camera },
  film: { label: 'Film', icon: Film },
  music: { label: 'Music', icon: Music },
  box: { label: '3D / Box', icon: Box },
  'pen-tool': { label: 'Design', icon: PenTool },
  layers: { label: 'Layers', icon: Layers },
  'book-open': { label: 'Story', icon: BookOpen },
  lightbulb: { label: 'Ideas', icon: Lightbulb },
  star: { label: 'Featured', icon: Star },
  tag: { label: 'Product', icon: Tag },
  flag: { label: 'Milestone', icon: Flag },
  zap: { label: 'Campaign', icon: Zap },
  'layout-grid': { label: 'Collection', icon: LayoutGrid },
};

export const PROJECT_ICON_LIST: Array<{ id: ProjectIconId; label: string; icon: LucideIcon }> = (
  Object.entries(PROJECT_ICON_MAP) as Array<[ProjectIconId, { label: string; icon: LucideIcon }]>
).map(([id, meta]) => ({ id, ...meta }));

export function ProjectGlyph({
  icon,
  size = 14,
  strokeWidth = 1.75,
  fallback = false,
}: {
  icon?: ProjectIconId;
  size?: number;
  strokeWidth?: number;
  fallback?: boolean;
}) {
  const entry = icon ? PROJECT_ICON_MAP[icon] : fallback ? PROJECT_ICON_MAP.folder : undefined;
  if (!entry) return null;
  const Icon = entry.icon;
  return <Icon size={size} strokeWidth={strokeWidth} aria-hidden="true" />;
}

/** Compact clickable pill showing which Project an item belongs to. */
export function ProjectBadge({
  project,
  compact = false,
  onClick,
}: {
  project: Project;
  compact?: boolean;
  onClick?: (e: MouseEvent) => void;
}) {
  const handle = (e: MouseEvent) => {
    e.stopPropagation();
    if (onClick) onClick(e);
    else openProjects(project.id);
  };
  return (
    <button
      type="button"
      className={`prj-badge${compact ? ' is-compact' : ''}${project.color ? ' has-color' : ''}`}
      style={project.color ? ({ '--prj-color': project.color } as React.CSSProperties) : undefined}
      title={`Project: ${project.name}`}
      onClick={handle}
    >
      <span className="prj-badge-dot" aria-hidden="true">
        {project.icon ? <ProjectGlyph icon={project.icon} size={11} /> : null}
      </span>
      <span className="prj-badge-name">{project.name}</span>
    </button>
  );
}
