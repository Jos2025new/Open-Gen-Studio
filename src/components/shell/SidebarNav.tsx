import { useState, type DragEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Folder, Frame, Images, SlidersHorizontal, SquarePlus, SwatchBook, type LucideIcon } from '../ui/icons';
import { useStore } from '../../store/store';
import { useStudioHub, useStudioHubTab } from '../../lib/studioHub';
import { Button } from '../ui/primitives';
import { Popover, usePopover } from '../ui/Popover';
import { InlineToggle } from '../designer/InlineControls';
import {
  OMNI_ITEM,
  SPACES,
  openBrandLibrary,
  openCreateSpace,
  openDesigns,
  openLibrary,
  openOmni,
  openProjects,
  openSpace,
  openStudioHub,
} from './navModel';
import { SidebarProjects } from './SidebarProjects';
import { SidebarSessions } from './SidebarSessions';
import {
  ALL_SIDEBAR_IDS,
  ESSENTIAL_SIDEBAR_IDS,
  reorderSidebarItem,
  resetSidebarLayout,
  toggleSidebarItem,
  useSidebarLayout,
  type SidebarItemId,
  type SidebarLayout,
} from './sidebarLayout';

/*
 * Sidebar destinations (1:1 with mobile Hub Rail, direct full-page navigation, no flyouts),
 * ordered and filtered by the user's persisted layout (sidebarLayout.ts).
 */

interface Entry {
  id: SidebarItemId;
  label: string;
  hint?: string;
  narrowTip?: string;
  icon: LucideIcon;
  active?: boolean;
  badge?: number;
  run: () => void;
}

const SPACE_IDS = new Set<SidebarItemId>(['canvas', 'designer', 'omni']);

function useEntryMap(): Record<SidebarItemId, Entry> {
  const workspace = useStore((s) => s.ui.workspace);
  const home = useStore((s) => !!s.ui.home);
  const homeTab = useStore((s) => s.ui.homeTab ?? 'home');
  const space = useStore((s) => s.ui.space);
  const omni = useStore((s) => !!s.ui.omni);
  const activeLibraryCategory = useStore((s) => s.ui.activeLibraryCategory ?? s.ui.libraryCategory);
  const running = useStore((s) => Object.values(s.generations).filter((g) => g.status === 'running' || g.status === 'queued').length);
  const studioHubOpen = useStudioHub();
  const studioHubTab = useStudioHubTab();

  const toSpace = (s: (typeof SPACES)[number]): Entry => ({
    id: s.id,
    label: s.label,
    hint: s.hint,
    icon: s.icon,
    active: !home && !space && !omni && s.workspace === workspace,
    run: () => openSpace(s),
  });

  return {
    studio: { ...toSpace(SPACES[0]), run: openStudioHub },
    create: {
      id: 'create',
      label: 'Create',
      narrowTip: 'Create · Create & Tools',
      icon: SquarePlus,
      active: !home && (space === 'create' || space === 'tools'),
      run: openCreateSpace,
    },
    library: {
      id: 'library',
      label: 'Library',
      narrowTip: 'Library — your generations, uploads and saved subjects',
      icon: Images,
      active: home && homeTab === 'gallery',
      badge: running || undefined,
      run: openLibrary,
    },
    projects: {
      id: 'projects',
      label: 'Projects',
      narrowTip: 'Projects — group sessions and Library files',
      icon: Folder,
      active: (studioHubOpen && studioHubTab === 'projects') || (home && homeTab === 'projects'),
      run: () => openProjects(null),
    },
    canvas: toSpace(SPACES[1]),
    designer: toSpace(SPACES[2]),
    omni: {
      id: 'omni',
      label: OMNI_ITEM.label,
      hint: OMNI_ITEM.hint,
      icon: OMNI_ITEM.icon,
      active: !home && !space && omni,
      run: openOmni,
    },
    designs: {
      id: 'designs',
      label: 'Designs',
      icon: Frame,
      active: home && homeTab === 'gallery' && activeLibraryCategory === 'designs',
      run: openDesigns,
    },
    'brand-library': {
      id: 'brand-library',
      label: 'Brand Library',
      icon: SwatchBook,
      active: home && homeTab === 'gallery' && activeLibraryCategory === 'brand-kit',
      run: openBrandLibrary,
    },
  };
}

interface DragHandlers {
  draggingId: SidebarItemId | null;
  dragOverId: SidebarItemId | null;
  onDragStart: (id: SidebarItemId, e: DragEvent<HTMLButtonElement>) => void;
  onDragOver: (id: SidebarItemId, e: DragEvent<HTMLButtonElement>) => void;
  onDragLeave: (id: SidebarItemId) => void;
  onDrop: (id: SidebarItemId, e: DragEvent<HTMLButtonElement>) => void;
  onDragEnd: () => void;
}

function dragProps(id: SidebarItemId, dnd: DragHandlers) {
  return {
    draggable: true,
    'data-sidebar-item': id,
    onDragStart: (e: DragEvent<HTMLButtonElement>) => dnd.onDragStart(id, e),
    onDragOver: (e: DragEvent<HTMLButtonElement>) => dnd.onDragOver(id, e),
    onDragLeave: () => dnd.onDragLeave(id),
    onDrop: (e: DragEvent<HTMLButtonElement>) => dnd.onDrop(id, e),
    onDragEnd: dnd.onDragEnd,
  };
}

function dragClasses(id: SidebarItemId, dnd: DragHandlers): string {
  return `${dnd.draggingId === id ? ' is-dragging' : ''}${dnd.dragOverId === id ? ' is-drag-over' : ''}`;
}

function WideRow({ e, dnd, after }: { e: Entry; dnd: DragHandlers; after?: () => void }) {
  return (
    <button
      type="button"
      className={`nav-item is-row${e.active ? ' is-active' : ''}${dragClasses(e.id, dnd)}`}
      aria-label={e.label}
      aria-current={e.active ? 'page' : undefined}
      onClick={() => { e.run(); after?.(); }}
      {...dragProps(e.id, dnd)}
    >
      <e.icon size={16} strokeWidth={1.7} />
      <span className="nav-item-label">{e.label}</span>
      {e.badge ? <span className="side-badge num">{e.badge}</span> : null}
    </button>
  );
}

function NarrowButton({ e, dnd, onNavigate }: { e: Entry; dnd: DragHandlers; onNavigate?: () => void }) {
  const tip = e.narrowTip ?? (e.hint ? `${e.label} — ${e.hint}` : e.label);
  return (
    <button
      type="button"
      className={`side-btn nav-icon${e.active ? ' is-active' : ''}${dragClasses(e.id, dnd)}`}
      aria-label={e.label}
      aria-current={e.active ? 'page' : undefined}
      data-tip={tip}
      data-tip-side="right"
      onClick={() => { e.run(); onNavigate?.(); }}
      {...dragProps(e.id, dnd)}
    >
      <e.icon size={18} strokeWidth={1.7} />
      {e.badge ? <span className="side-badge num">{e.badge}</span> : null}
    </button>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="nav-section" aria-label={title}>
      <div className="nav-head"><span>{title}</span></div>
      {children}
    </section>
  );
}

/** Splits visible IDs around a contiguous block of Space items so default/space-reordered layouts keep the "Spaces" heading. */
function splitContiguousSpaces(ids: SidebarItemId[]): { before: SidebarItemId[]; spaces: SidebarItemId[]; after: SidebarItemId[] } | null {
  const indices = ids.map((id, i) => (SPACE_IDS.has(id) ? i : -1)).filter((i) => i !== -1);
  if (!indices.length) return null;
  const first = indices[0];
  const last = indices[indices.length - 1];
  if (last - first + 1 !== indices.length) return null;
  return {
    before: ids.slice(0, first),
    spaces: ids.slice(first, last + 1),
    after: ids.slice(last + 1),
  };
}

function isDefaultLayout(layout: SidebarLayout): boolean {
  return (
    layout.hidden.length === 0 &&
    layout.order.length === ALL_SIDEBAR_IDS.length &&
    layout.order.every((id, i) => id === ALL_SIDEBAR_IDS[i])
  );
}

function CustomizeControl({
  wide,
  layout,
  entries,
  onUpdate,
}: {
  wide: boolean;
  layout: SidebarLayout;
  entries: Record<SidebarItemId, Entry>;
  onUpdate: (next: SidebarLayout) => void;
}) {
  const pop = usePopover();
  const hiddenSet = new Set(layout.hidden);
  const atDefault = isDefaultLayout(layout);

  return (
    <>
      {wide ? (
        <button
          ref={pop.ref}
          type="button"
          className={`nav-item is-row nav-customize-btn${pop.open ? ' is-open' : ''}`}
          aria-label="Customize sidebar"
          aria-haspopup="dialog"
          aria-expanded={pop.open}
          onClick={pop.toggle}
        >
          <SlidersHorizontal size={15} strokeWidth={1.7} />
          <span className="nav-item-label">Customize sidebar</span>
        </button>
      ) : (
        <button
          ref={pop.ref}
          type="button"
          className={`side-btn nav-icon nav-customize-btn${pop.open ? ' is-open' : ''}`}
          aria-label="Customize sidebar"
          aria-haspopup="dialog"
          aria-expanded={pop.open}
          data-tip="Customize sidebar"
          data-tip-side="right"
          onClick={pop.toggle}
        >
          <SlidersHorizontal size={16} strokeWidth={1.7} />
        </button>
      )}
      <Popover
        open={pop.open}
        anchor={pop.ref}
        onClose={pop.close}
        placement="right-start"
        width={256}
        label="Customize sidebar"
      >
        <div className="sidebar-customize-pop">
          <div className="sidebar-customize-head">
            <span className="sidebar-customize-title">Customize sidebar</span>
            <span className="sidebar-customize-hint">Drag items in the bar to reorder</span>
          </div>
          <div className="sidebar-customize-list" role="group" aria-label="Sidebar items">
            {layout.order.map((id, idx) => {
              const essential = ESSENTIAL_SIDEBAR_IDS.includes(id);
              const label = entries[id].label;
              return (
                <div key={id} className={`sidebar-customize-row${essential ? ' is-essential' : ''}`}>
                  <div className="sidebar-customize-toggle" aria-disabled={essential || undefined}>
                    <InlineToggle
                      label={label}
                      checked={!hiddenSet.has(id)}
                      tip={essential ? 'Always visible' : undefined}
                      onChange={() => {
                        if (!essential) onUpdate(toggleSidebarItem(layout, id));
                      }}
                    />
                  </div>
                  <div className="sidebar-customize-move">
                    <button
                      type="button"
                      className="sidebar-move-btn"
                      aria-label={`Move ${label} up`}
                      disabled={idx === 0}
                      onClick={() => onUpdate(reorderSidebarItem(layout, id, layout.order[idx - 1]))}
                    >
                      <ArrowUp size={12} strokeWidth={1.8} />
                    </button>
                    <button
                      type="button"
                      className="sidebar-move-btn"
                      aria-label={`Move ${label} down`}
                      disabled={idx === layout.order.length - 1}
                      onClick={() => onUpdate(reorderSidebarItem(layout, id, layout.order[idx + 1]))}
                    >
                      <ArrowDown size={12} strokeWidth={1.8} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="sidebar-customize-foot">
            <Button
              size="sm"
              variant="ghost"
              disabled={atDefault}
              onClick={() => onUpdate(resetSidebarLayout())}
            >
              Reset default
            </Button>
          </div>
        </div>
      </Popover>
    </>
  );
}

function WideNav({
  layout,
  entries,
  dnd,
  onUpdate,
  onNavigate,
}: {
  layout: SidebarLayout;
  entries: Record<SidebarItemId, Entry>;
  dnd: DragHandlers;
  onUpdate: (next: SidebarLayout) => void;
  onNavigate?: () => void;
}) {
  const hiddenSet = new Set(layout.hidden);
  const showProjects = !hiddenSet.has('projects');
  const visibleIds = layout.order.filter((id) => id !== 'projects' && !hiddenSet.has(id));
  const grouped = splitContiguousSpaces(visibleIds);

  return (
    <>
      {grouped ? (
        <>
          {grouped.before.length > 0 ? (
            <div className="nav-list nav-primary">
              {grouped.before.map((id) => <WideRow key={id} e={entries[id]} dnd={dnd} after={onNavigate} />)}
            </div>
          ) : null}
          {grouped.before.length > 0 ? <hr className="nav-sep" /> : null}
          <Section title="Spaces">
            <div className="nav-list">
              {grouped.spaces.map((id) => <WideRow key={id} e={entries[id]} dnd={dnd} after={onNavigate} />)}
            </div>
          </Section>
          {grouped.after.length > 0 ? (
            <>
              <hr className="nav-sep" />
              <div className="nav-list">
                {grouped.after.map((id) => <WideRow key={id} e={entries[id]} dnd={dnd} after={onNavigate} />)}
              </div>
            </>
          ) : null}
        </>
      ) : (
        <div className="nav-list nav-primary">
          {visibleIds.map((id) => <WideRow key={id} e={entries[id]} dnd={dnd} after={onNavigate} />)}
        </div>
      )}
      <div className="nav-list nav-customize-wrap">
        <CustomizeControl wide layout={layout} entries={entries} onUpdate={onUpdate} />
      </div>
      {showProjects ? (
        <>
          <hr className="nav-sep" />
          <SidebarProjects onNavigate={onNavigate} />
        </>
      ) : null}
      <hr className="nav-sep" />
      <SidebarSessions onNavigate={onNavigate} />
    </>
  );
}

function NarrowNav({
  layout,
  entries,
  dnd,
  onUpdate,
  onNavigate,
}: {
  layout: SidebarLayout;
  entries: Record<SidebarItemId, Entry>;
  dnd: DragHandlers;
  onUpdate: (next: SidebarLayout) => void;
  onNavigate?: () => void;
}) {
  const hiddenSet = new Set(layout.hidden);
  const visibleIds = layout.order.filter((id) => !hiddenSet.has(id));
  const grouped = splitContiguousSpaces(visibleIds);

  return (
    <>
      {grouped ? (
        <>
          {grouped.before.map((id) => <NarrowButton key={id} e={entries[id]} dnd={dnd} onNavigate={onNavigate} />)}
          {grouped.before.length > 0 ? <span className="side-sep" aria-hidden="true" /> : null}
          {grouped.spaces.map((id) => <NarrowButton key={id} e={entries[id]} dnd={dnd} onNavigate={onNavigate} />)}
          {grouped.after.length > 0 ? <span className="side-sep" aria-hidden="true" /> : null}
          {grouped.after.map((id) => <NarrowButton key={id} e={entries[id]} dnd={dnd} onNavigate={onNavigate} />)}
        </>
      ) : (
        visibleIds.map((id) => <NarrowButton key={id} e={entries[id]} dnd={dnd} onNavigate={onNavigate} />)
      )}
      <span className="side-sep" aria-hidden="true" />
      <CustomizeControl wide={false} layout={layout} entries={entries} onUpdate={onUpdate} />
    </>
  );
}

export function SidebarNav({ wide, mobile: _mobile, onNavigate }: { wide: boolean; mobile?: boolean; onNavigate?: () => void }) {
  const entries = useEntryMap();
  const [layout, updateLayout] = useSidebarLayout();
  const [draggingId, setDraggingId] = useState<SidebarItemId | null>(null);
  const [dragOverId, setDragOverId] = useState<SidebarItemId | null>(null);

  const DRAG_MIME = 'application/x-ogs-sidebar-item';
  const dnd: DragHandlers = {
    draggingId,
    dragOverId,
    onDragStart: (id, e) => {
      setDraggingId(id);
      if (e.dataTransfer) {
        e.dataTransfer.setData(DRAG_MIME, id);
        e.dataTransfer.setData('text/plain', id);
        e.dataTransfer.effectAllowed = 'move';
      }
    },
    onDragOver: (id, e) => {
      if (draggingId === id) return;
      const types = e.dataTransfer?.types;
      const hasDrag = Boolean(draggingId) || Boolean(types?.includes(DRAG_MIME));
      if (!hasDrag) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      if (dragOverId !== id) setDragOverId(id);
    },
    onDragLeave: (id) => {
      if (dragOverId === id) setDragOverId(null);
    },
    onDrop: (id, e) => {
      e.preventDefault();
      const from = (draggingId ?? (e.dataTransfer?.getData(DRAG_MIME) || e.dataTransfer?.getData('text/plain'))) as SidebarItemId | null;
      setDraggingId(null);
      setDragOverId(null);
      if (from && from !== id) {
        updateLayout(reorderSidebarItem(layout, from, id));
      }
    },
    onDragEnd: () => {
      setDraggingId(null);
      setDragOverId(null);
    },
  };

  return wide
    ? <WideNav layout={layout} entries={entries} dnd={dnd} onUpdate={updateLayout} onNavigate={onNavigate} />
    : <NarrowNav layout={layout} entries={entries} dnd={dnd} onUpdate={updateLayout} onNavigate={onNavigate} />;
}
