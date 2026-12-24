import { type ReactNode } from 'react';
import { Folder, Frame, Images, SquarePlus, SwatchBook, type LucideIcon } from '../ui/icons';
import { useStore } from '../../store/store';
import { useStudioHub, useStudioHubTab } from '../../lib/studioHub';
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

/*
 * Sidebar destinations (1:1 with mobile Hub Rail, direct full-page navigation, no flyouts):
 *   Home (in Sidebar.tsx), Studio, Create, Library
 *   --
 *   Spaces (Canvas, Designer, Omnicanvas)
 *   --
 *   Designs · Brand Library (quick links into Library categories)
 *   --
 *   Sessions (inline list in wide mode with Search & Sort/Options)
 */

interface Entry { key: string; label: string; hint?: string; icon: LucideIcon; active?: boolean; soon?: boolean; run: () => void }

function useEntries(): { studio: Entry; spaces: Entry[]; libraryLinks: Entry[] } {
  const workspace = useStore((s) => s.ui.workspace);
  const home = useStore((s) => !!s.ui.home);
  const homeTab = useStore((s) => s.ui.homeTab ?? 'home');
  const space = useStore((s) => s.ui.space);
  const omni = useStore((s) => !!s.ui.omni);
  const activeLibraryCategory = useStore((s) => s.ui.activeLibraryCategory ?? s.ui.libraryCategory);
  const toSpace = (s: (typeof SPACES)[number]): Entry => ({
    key: s.id,
    label: s.label,
    hint: s.hint,
    icon: s.icon,
    active: !home && !space && !omni && s.workspace === workspace,
    run: () => openSpace(s),
  });
  return {
    studio: { ...toSpace(SPACES[0]), run: openStudioHub },
    spaces: SPACES.slice(1).map(toSpace).concat([{
      key: OMNI_ITEM.id,
      label: OMNI_ITEM.label,
      hint: OMNI_ITEM.hint,
      icon: OMNI_ITEM.icon,
      active: !home && !space && omni,
      run: openOmni,
    }]),
    libraryLinks: [
      { key: 'designs', label: 'Designs', icon: Frame, active: home && homeTab === 'gallery' && activeLibraryCategory === 'designs', run: openDesigns },
      { key: 'brand-library', label: 'Brand Library', icon: SwatchBook, active: home && homeTab === 'gallery' && activeLibraryCategory === 'brand-kit', run: openBrandLibrary },
    ],
  };
}

function Item({ e, variant, after }: { e: Entry; variant: 'row' | 'tile'; after?: () => void }) {
  return (
    <button
      type="button"
      className={`nav-item is-${variant} ${e.active ? 'is-active' : ''}`}
      disabled={e.soon}
      aria-label={e.soon ? `${e.label} — soon` : e.label}
      aria-current={e.active ? 'page' : undefined}
      data-tip={variant === 'row' ? undefined : e.hint}
      onClick={() => { e.run(); after?.(); }}
    >
      <e.icon size={variant === 'tile' ? 20 : 16} strokeWidth={1.7} />
      <span className="nav-item-label">{e.label}</span>
      {e.soon && variant === 'row' ? <span className="nav-soon">Soon</span> : null}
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

function CreateNavButton({ wide, onNavigate }: { wide: boolean; onNavigate?: () => void }) {
  const home = useStore((s) => !!s.ui.home);
  const space = useStore((s) => s.ui.space);
  const active = !home && (space === 'create' || space === 'tools');
  const go = () => {
    openCreateSpace();
    onNavigate?.();
  };
  return wide ? (
    <button
      type="button"
      className={`nav-item is-row ${active ? 'is-active' : ''}`}
      aria-label="Create"
      aria-current={active ? 'page' : undefined}
      onClick={go}
    >
      <SquarePlus size={16} strokeWidth={1.7} />
      <span className="nav-item-label">Create</span>
    </button>
  ) : (
    <button
      type="button"
      className={`side-btn nav-icon ${active ? 'is-active' : ''}`}
      aria-label="Create"
      aria-current={active ? 'page' : undefined}
      data-tip="Create · Create & Tools"
      data-tip-side="right"
      onClick={go}
    >
      <SquarePlus size={18} strokeWidth={1.7} />
    </button>
  );
}

function LibraryNavButton({ wide, onNavigate }: { wide: boolean; onNavigate?: () => void }) {
  const home = useStore((s) => !!s.ui.home);
  const homeTab = useStore((s) => s.ui.homeTab ?? 'home');
  const running = useStore((s) => Object.values(s.generations).filter((g) => g.status === 'running' || g.status === 'queued').length);
  const active = home && homeTab === 'gallery';
  const go = () => {
    openLibrary();
    onNavigate?.();
  };
  return wide ? (
    <button
      type="button"
      className={`nav-item is-row ${active ? 'is-active' : ''}`}
      aria-label="Library"
      aria-current={active ? 'page' : undefined}
      onClick={go}
    >
      <Images size={16} strokeWidth={1.7} />
      <span className="nav-item-label">Library</span>
      {running ? <span className="side-badge num">{running}</span> : null}
    </button>
  ) : (
    <button
      type="button"
      className={`side-btn nav-icon ${active ? 'is-active' : ''}`}
      data-tip="Library — your generations, uploads and saved subjects"
      data-tip-side="right"
      aria-label="Library"
      aria-current={active ? 'page' : undefined}
      onClick={go}
    >
      <Images size={18} strokeWidth={1.7} />
      {running ? <span className="side-badge num">{running}</span> : null}
    </button>
  );
}

function WideNav({ onNavigate }: { onNavigate?: () => void }) {
  const { studio, spaces, libraryLinks } = useEntries();
  return (
    <>
      <div className="nav-list nav-primary">
        <Item e={studio} variant="row" after={onNavigate} />
        <CreateNavButton wide onNavigate={onNavigate} />
        <LibraryNavButton wide onNavigate={onNavigate} />
      </div>
      <hr className="nav-sep" />
      <Section title="Spaces">
        <div className="nav-list">{spaces.map((e) => <Item key={e.key} e={e} variant="row" after={onNavigate} />)}</div>
      </Section>
      <hr className="nav-sep" />
      <div className="nav-list">
        {libraryLinks.map((e) => <Item key={e.key} e={e} variant="row" after={onNavigate} />)}
      </div>
      <hr className="nav-sep" />
      <SidebarProjects onNavigate={onNavigate} />
      <hr className="nav-sep" />
      <SidebarSessions onNavigate={onNavigate} />
    </>
  );
}

/** A destination as its own icon in the narrow bar. */
function Direct({ e, onNavigate }: { e: Entry; onNavigate?: () => void }) {
  return (
    <button
      type="button"
      className={`side-btn nav-icon ${e.active ? 'is-active' : ''}`}
      aria-label={e.label}
      aria-current={e.active ? 'page' : undefined}
      data-tip={e.hint ? `${e.label} — ${e.hint}` : e.label}
      data-tip-side="right"
      onClick={() => { e.run(); onNavigate?.(); }}
    >
      <e.icon size={18} strokeWidth={1.7} />
    </button>
  );
}

function NarrowNav({ onNavigate }: { onNavigate?: () => void }) {
  const { studio, spaces, libraryLinks } = useEntries();
  const home = useStore((s) => !!s.ui.home);
  const homeTab = useStore((s) => s.ui.homeTab ?? 'home');
  const studioHubOpen = useStudioHub();
  const studioHubTab = useStudioHubTab();
  const projectsActive = (studioHubOpen && studioHubTab === 'projects') || (home && homeTab === 'projects');
  return (
    <>
      <Direct e={studio} onNavigate={onNavigate} />
      <CreateNavButton wide={false} onNavigate={onNavigate} />
      <LibraryNavButton wide={false} onNavigate={onNavigate} />
      <button
        type="button"
        className={`side-btn nav-icon ${projectsActive ? 'is-active' : ''}`}
        aria-label="Projects"
        aria-current={projectsActive ? 'page' : undefined}
        data-tip="Projects — group sessions and Library files"
        data-tip-side="right"
        onClick={() => { openProjects(null); onNavigate?.(); }}
      >
        <Folder size={18} strokeWidth={1.7} />
      </button>
      <span className="side-sep" aria-hidden="true" />
      {spaces.map((e) => <Direct key={e.key} e={e} onNavigate={onNavigate} />)}
      <span className="side-sep" aria-hidden="true" />
      {libraryLinks.map((e) => <Direct key={e.key} e={e} onNavigate={onNavigate} />)}
    </>
  );
}

export function SidebarNav({ wide, mobile: _mobile, onNavigate }: { wide: boolean; mobile?: boolean; onNavigate?: () => void }) {
  return wide ? <WideNav onNavigate={onNavigate} /> : <NarrowNav onNavigate={onNavigate} />;
}
