import { useMemo, type ReactNode } from 'react';
import { Archive, CheckSquare, Clock, EyeOff, Folder, Images, LayoutGrid, Search, Star } from '../ui/icons';
import { isListed } from '../../lib/assetFilter';
import { setUi, useStore } from '../../store/store';
import { AssetMedia } from '../ui/AssetMedia';
import { Popover, usePopover } from '../ui/Popover';
import { openLibrary } from './navModel';

interface SessionsBrowseProps {
  pinnedCount: number;
  archivedCount: number;
  hiddenCount: number;
  onOpenFavorites: () => void;
  onOpenArchived: () => void;
  onOpenHidden: () => void;
  onSelectSessions: () => void;
}

/** iOS Files-style Browse tab for Sessions: Projects (Soon), Favorites, Archived, Hidden + Recent files mini gallery. */
export function SessionsBrowse({
  pinnedCount,
  archivedCount,
  hiddenCount,
  onOpenFavorites,
  onOpenArchived,
  onOpenHidden,
  onSelectSessions,
}: SessionsBrowseProps) {
  const assets = useStore((s) => s.assets);
  const managePop = usePopover();

  const recentAssets = useMemo(
    () => Object.values(assets).filter(isListed).sort((a, b) => b.createdAt - a.createdAt).slice(0, 9),
    [assets],
  );

  return (
    <div className="lib-collections" aria-label="Browse sessions">
      <section className="lib-col-section">
        <h3 className="lib-col-heading">Folders</h3>
        <div className="lib-col-grid">
          <button type="button" className="lib-col-card is-disabled" disabled title="Coming soon">
            <span className="lib-col-icon"><Folder size={18} strokeWidth={1.75} /></span>
            <span className="lib-col-meta">
              <span className="lib-col-title">Projects</span>
              <span className="lib-col-count">Soon</span>
            </span>
          </button>
          <button type="button" className="lib-col-card" onClick={onOpenFavorites}>
            <span className="lib-col-icon"><Star size={18} strokeWidth={1.75} /></span>
            <span className="lib-col-meta">
              <span className="lib-col-title">Favorites</span>
              <span className="lib-col-count num">{pinnedCount}</span>
            </span>
          </button>
          <button type="button" className="lib-col-card" onClick={onOpenArchived}>
            <span className="lib-col-icon"><Archive size={18} strokeWidth={1.75} /></span>
            <span className="lib-col-meta">
              <span className="lib-col-title">Archived</span>
              <span className="lib-col-count num">{archivedCount}</span>
            </span>
          </button>
          <button type="button" className="lib-col-card" onClick={onOpenHidden}>
            <span className="lib-col-icon"><EyeOff size={18} strokeWidth={1.75} /></span>
            <span className="lib-col-meta">
              <span className="lib-col-title">Hidden</span>
              <span className="lib-col-count num">{hiddenCount}</span>
            </span>
          </button>
        </div>
      </section>

      <section className="lib-col-section">
        <div className="sessions-recent-head">
          <h3 className="lib-col-heading">Recent files</h3>
          <button
            ref={managePop.ref}
            type="button"
            className="switch-manage-btn"
            aria-haspopup="menu"
            aria-expanded={managePop.open}
            onClick={managePop.toggle}
          >
            Manage
          </button>
          <Popover open={managePop.open} anchor={managePop.ref} onClose={managePop.close} width={200} align="end" placement="bottom-start" label="Manage recent files">
            <div className="pc-menu" role="menu">
              <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { managePop.close(); openLibrary(); }}>
                <Images size={15} /><span>Open Library</span>
              </button>
              <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { managePop.close(); onSelectSessions(); }}>
                <CheckSquare size={15} /><span>Select sessions</span>
              </button>
              <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { managePop.close(); onOpenArchived(); }}>
                <Archive size={15} /><span>View archived</span>
              </button>
            </div>
          </Popover>
        </div>
        {recentAssets.length ? (
          <div className="sessions-recent-grid">
            {recentAssets.map((a, index) => (
              <button
                key={a.id}
                type="button"
                className="sessions-recent-thumb"
                aria-label={a.name || `Open ${a.kind}`}
                onClick={() => setUi({ lightbox: { assetIds: recentAssets.map((x) => x.id), index } })}
              >
                <AssetMedia assetId={a.id} hoverPlay={false} autoPlay={false} draggable={false} />
              </button>
            ))}
          </div>
        ) : (
          <p className="home-empty">No files yet.</p>
        )}
      </section>
    </div>
  );
}

/** Floating bottom pill dock for mobile Sessions (Recents | Browse + Search or custom rightSlot). */
export function SessionsFloatDock({
  tab,
  searchOpen,
  onRecents,
  onBrowse,
  onSearch,
  rightSlot,
}: {
  tab: 'recents' | 'browse';
  searchOpen: boolean;
  onRecents: () => void;
  onBrowse: () => void;
  onSearch: () => void;
  rightSlot?: ReactNode;
}) {
  return (
    <div className="browser-float-dock sessions-float-dock" role="navigation" aria-label="Sessions sections">
      <div className="browser-seg has-three">
        <button type="button" className={tab === 'recents' ? 'is-on' : ''} aria-pressed={tab === 'recents'} onClick={onRecents}><Clock size={14} />Recents</button>
        <button type="button" className="studio-seg-soon" disabled title="Coming soon"><Folder size={14} />Projects</button>
        <button type="button" className={tab === 'browse' ? 'is-on' : ''} aria-pressed={tab === 'browse'} onClick={onBrowse}><LayoutGrid size={14} />Browse</button>
      </div>
      {rightSlot ?? (
        <button
          type="button"
          className={`browser-icon-pill browser-dock-search${searchOpen ? ' is-on' : ''}`}
          aria-label="Search sessions"
          aria-pressed={searchOpen}
          onClick={onSearch}
        >
          <Search size={20} />
        </button>
      )}
    </div>
  );
}
