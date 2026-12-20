import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Folder, X } from '../ui/icons';
import { Button, Field, IconButton } from '../ui/primitives';
import { InlineColor } from '../designer/InlineControls';
import { useDialogFocus } from '../ui/useDialogFocus';
import {
  PROJECT_COLOR_PRESETS,
  createProject,
  normalizeProjectColor,
  updateProject,
  type Project,
  type ProjectIconId,
} from '../../store/projects';
import { PROJECT_ICON_LIST, ProjectGlyph } from './ProjectIcons';

interface ProjectEditorModalProps {
  open: boolean;
  initial?: Project | null;
  onClose: () => void;
  onSaved?: (project: Project) => void;
}

const DEFAULT_CUSTOM_COLOR = PROJECT_COLOR_PRESETS.find((p) => p.value)?.value ?? '#3b82f6';

export function ProjectEditorModal({ open, initial, onClose, onSaved }: ProjectEditorModalProps) {
  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [color, setColor] = useState<string | undefined>(initial?.color);
  const [customHex, setCustomHex] = useState(initial?.color ?? DEFAULT_CUSTOM_COLOR);
  const [icon, setIcon] = useState<ProjectIconId | undefined>(initial?.icon);
  const dialogRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useDialogFocus(open, dialogRef);

  useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? '');
    setDescription(initial?.description ?? '');
    setColor(initial?.color);
    setCustomHex(initial?.color ?? DEFAULT_CUSTOM_COLOR);
    setIcon(initial?.icon);
    const id = window.setTimeout(() => nameRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, [open, initial]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.querySelector('.popover, .cmd-palette')) return;
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const isPreset = PROJECT_COLOR_PRESETS.some((p) => p.value === color);
  const isCustomActive = Boolean(color) && !isPreset;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    if (initial) {
      updateProject(initial.id, { name: trimmed, description, color: color ?? '', icon });
      onSaved?.({ ...initial, name: trimmed, description: description.trim() || undefined, color, icon, updatedAt: Date.now() });
    } else {
      const created = createProject({ name: trimmed, description, color, icon });
      onSaved?.(created);
    }
    onClose();
  };

  return createPortal(
    <div className="prj-modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        className="prj-modal"
        role="dialog"
        aria-modal="true"
        aria-label={initial ? 'Edit project' : 'New project'}
        tabIndex={-1}
      >
        <header className="prj-modal-head">
          <h3>{initial ? 'Edit project' : 'New project'}</h3>
          <IconButton icon={X} label="Close" size="sm" onClick={onClose} />
        </header>

        <form className="prj-modal-body" onSubmit={handleSubmit}>
          {/* Live folder preview */}
          <div className="prj-preview-wrap">
            <div
              className={`prj-mini-folder${color ? ' has-color' : ''}`}
              style={color ? ({ '--prj-color': color } as React.CSSProperties) : undefined}
            >
              <span className="prj-mini-tab" />
              <span className="prj-mini-sheet" />
              <div className="prj-mini-front">
                {icon ? (
                  <span className="prj-mini-icon">
                    <ProjectGlyph icon={icon} size={15} />
                  </span>
                ) : null}
                <span className="prj-mini-title">{name.trim() || 'Untitled project'}</span>
              </div>
            </div>
          </div>

          <Field label="Name">
            <input
              ref={nameRef}
              type="text"
              value={name}
              maxLength={80}
              placeholder="e.g. Brand Refresh, Short Film, Product Launch"
              onChange={(e) => setName(e.target.value)}
              required
            />
          </Field>

          <Field label="Description" hint="optional">
            <textarea
              rows={2}
              value={description}
              maxLength={240}
              placeholder="What is this project about?"
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>

          <Field label="Folder color">
            <div className="prj-color-row">
              {PROJECT_COLOR_PRESETS.map((preset) => {
                const active = color === preset.value;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`prj-color-swatch${!preset.value ? ' is-default' : ''}${active ? ' is-active' : ''}`}
                    style={preset.value ? { background: preset.value } : undefined}
                    title={preset.label}
                    aria-label={preset.label}
                    aria-pressed={active}
                    onClick={() => setColor(preset.value)}
                  >
                    {active ? <Check size={12} strokeWidth={2.5} /> : null}
                  </button>
                );
              })}
              <span className={`prj-color-inline${isCustomActive ? ' is-active' : ''}`}>
                <InlineColor
                  label="Custom"
                  value={normalizeProjectColor(color) ?? customHex}
                  opaque
                  showValue={isCustomActive}
                  onChange={(hex) => {
                    setCustomHex(hex);
                    setColor(hex);
                  }}
                />
              </span>
            </div>
          </Field>

          <Field label="Icon" hint="optional">
            <div className="prj-icon-grid" role="radiogroup" aria-label="Project icon">
              <button
                type="button"
                className={`prj-icon-opt${!icon ? ' is-active' : ''}`}
                aria-pressed={!icon}
                title="No icon"
                onClick={() => setIcon(undefined)}
              >
                <span className="prj-icon-none">None</span>
              </button>
              {PROJECT_ICON_LIST.map((opt) => {
                const Icon = opt.icon;
                const active = icon === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className={`prj-icon-opt${active ? ' is-active' : ''}`}
                    aria-label={opt.label}
                    aria-pressed={active}
                    title={opt.label}
                    onClick={() => setIcon(opt.id)}
                  >
                    <Icon size={15} strokeWidth={1.75} />
                  </button>
                );
              })}
            </div>
          </Field>

          <footer className="prj-modal-foot">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" icon={Folder} disabled={!name.trim()}>
              {initial ? 'Save changes' : 'Create project'}
            </Button>
          </footer>
        </form>
      </div>
    </div>,
    document.body,
  );
}
