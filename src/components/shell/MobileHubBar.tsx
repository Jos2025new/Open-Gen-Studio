import { Images, Sparkles } from '../ui/icons';
import { setUi, useStore } from '../../store/store';
import { HomeIcon } from './Sidebar';
import { CREATE, SPACES, openCreate, openHome, openLibrary, openSpace } from './navModel';

/**
 * Minimalist 4-pillar bottom navigation bar shown on mobile viewports (<= 767px):
 * Home | Studio | Create | Library (with live running generations badge).
 */
export function MobileHubBar({
  studioHubOpen = false,
  onOpenStudio,
}: {
  studioHubOpen?: boolean;
  onOpenStudio?: () => void;
} = {}) {
  const workspace = useStore((s) => s.ui.workspace);
  const home = useStore((s) => !!s.ui.home);
  const homeTab = useStore((s) => s.ui.homeTab ?? 'home');
  const space = useStore((s) => s.ui.space);
  const omni = useStore((s) => !!s.ui.omni);
  const panel = useStore((s) => s.ui.panel);
  const running = useStore((s) => Object.values(s.generations).filter((g) => g.status === 'running' || g.status === 'queued').length);

  const isLibrary = (home && homeTab === 'gallery') || panel === 'gallery';
  const isHome = home && !isLibrary;
  const isCreate = !home && (space === 'create' || space === 'tools');
  const isStudio = !home && !space && !omni && !isLibrary && (studioHubOpen || workspace === 'chat');

  const StudioIcon = SPACES[0].icon;

  const handleCreate = () => {
    if (space === 'create' || space === 'tools') {
      setUi({ home: false, panel: null });
    } else {
      openCreate(CREATE[0]);
    }
  };

  return (
    <nav className="mobile-hub-bar" aria-label="Primary navigation" data-mobile-hub-bar>
      <button
        type="button"
        className={`mobile-hub-btn ${isHome ? 'is-active' : ''}`}
        data-mobile-hub-tab="home"
        aria-current={isHome ? 'page' : undefined}
        onClick={openHome}
      >
        <span className="mobile-hub-icon"><HomeIcon size={18} /></span>
        <span className="mobile-hub-label">Home</span>
      </button>
      <button
        type="button"
        className={`mobile-hub-btn ${isStudio ? 'is-active' : ''}`}
        data-mobile-hub-tab="studio"
        aria-current={isStudio ? 'page' : undefined}
        onClick={() => (onOpenStudio ? onOpenStudio() : openSpace(SPACES[0]))}
      >
        <span className="mobile-hub-icon"><StudioIcon size={18} strokeWidth={1.7} /></span>
        <span className="mobile-hub-label">Studio</span>
      </button>
      <button
        type="button"
        className={`mobile-hub-btn ${isCreate ? 'is-active' : ''}`}
        data-mobile-hub-tab="create"
        aria-current={isCreate ? 'page' : undefined}
        onClick={handleCreate}
      >
        <span className="mobile-hub-icon"><Sparkles size={18} strokeWidth={1.7} /></span>
        <span className="mobile-hub-label">Create</span>
      </button>
      <button
        type="button"
        className={`mobile-hub-btn ${isLibrary ? 'is-active' : ''}`}
        data-mobile-hub-tab="library"
        aria-current={isLibrary ? 'page' : undefined}
        onClick={openLibrary}
      >
        <span className="mobile-hub-icon"><Images size={18} strokeWidth={1.7} /></span>
        <span className="mobile-hub-label">Library</span>
        {running > 0 ? <span className="mobile-hub-badge num" aria-label={`${running} running`}>{running}</span> : null}
      </button>
    </nav>
  );
}
