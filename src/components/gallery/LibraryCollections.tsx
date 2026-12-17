import { useContext, useMemo, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Archive, AudioLines, Box, EyeOff, Film, Image, Images, LayoutGrid, MessageSquare, Search, Star, type LucideIcon } from '../ui/icons';
import type { MediaKind } from '../../engine/types';
import { useViewportTier } from '../../lib/breakpoints';
import { useStore } from '../../store/store';
import { PanelCompact } from '../shell/panelEmbed';
import { BrowserHeader } from '../ui/BrowserChrome';

export interface CollectionSource {
  id: string;
  label: string;
  icon: LucideIcon;
}

export type LibraryUtility = 'favorites' | 'hidden' | 'archived';

interface LibraryCollectionsProps {
  sources: readonly CollectionSource[];
  countForCategory: (id: string) => number;
  onSelectCategory: (id: string) => void;
  onSelectMediaKind: (kind: MediaKind | 'text') => void;
  onSelectUtility: (utility: LibraryUtility) => void;
}

const MEDIA_ITEMS: readonly { id: MediaKind | 'text'; label: string; icon: LucideIcon }[] = [
  { id: 'image', label: 'Images', icon: Image },
  { id: 'video', label: 'Videos', icon: Film },
  { id: 'audio', label: 'Audio', icon: AudioLines },
  { id: 'model3d', label: '3D', icon: Box },
  { id: 'text', label: 'Text', icon: MessageSquare },
];

/** iOS Photos / Files-style Collections grid built strictly from existing Library categories, media types, and utilities. */
export function LibraryCollections({
  sources,
  countForCategory,
  onSelectCategory,
  onSelectMediaKind,
  onSelectUtility,
}: LibraryCollectionsProps) {
  const assets = useStore((s) => s.assets);
  const generations = useStore((s) => s.generations);
  const library = useStore((s) => s.library);
  const sessions = useStore((s) => s.sessions);

  const counts = useMemo(() => {
    const assetList = Object.values(assets);
    const media: Record<MediaKind | 'text', number> = { image: 0, video: 0, audio: 0, model3d: 0, text: 0 };
    let favorites = 0;
    let hidden = 0;
    let archived = 0;

    for (const a of assetList) {
      const isArch = Boolean(sessions[a.sessionId]?.archived);
      if (a.userHidden) hidden++;
      if (isArch) archived++;
      if (!a.userHidden && !isArch) {
        media[a.kind]++;
        if (a.favorite) favorites++;
      }
    }

    for (const g of Object.values(generations)) {
      if (g.text && !sessions[g.sessionId]?.archived) media.text++;
    }

    for (const item of library) {
      if (item.userHidden) hidden++;
    }

    return { media, favorites, hidden, archived };
  }, [assets, generations, library, sessions]);

  const collections = sources.filter((s) => s.id !== 'all');

  const utilities: readonly { id: LibraryUtility; label: string; icon: LucideIcon; count: number }[] = [
    { id: 'favorites', label: 'Favorites', icon: Star, count: counts.favorites },
    { id: 'hidden', label: 'Hidden', icon: EyeOff, count: counts.hidden },
    { id: 'archived', label: 'Archived', icon: Archive, count: counts.archived },
  ];

  return (
    <div className="lib-collections" aria-label="Library collections">
      <section className="lib-col-section">
        <h3 className="lib-col-heading">Collections</h3>
        <div className="lib-col-grid">
          {collections.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" className="lib-col-card" onClick={() => onSelectCategory(id)}>
              <span className="lib-col-icon"><Icon size={18} strokeWidth={1.75} /></span>
              <span className="lib-col-meta">
                <span className="lib-col-title">{label}</span>
                <span className="lib-col-count num">{countForCategory(id)}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="lib-col-section">
        <h3 className="lib-col-heading">Media Types</h3>
        <div className="lib-col-list">
          {MEDIA_ITEMS.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" className="lib-col-row" onClick={() => onSelectMediaKind(id)}>
              <span className="lib-col-row-left">
                <Icon size={16} strokeWidth={1.75} />
                <span>{label}</span>
              </span>
              <span className="lib-col-count num">{counts.media[id]}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="lib-col-section">
        <h3 className="lib-col-heading">Utilities</h3>
        <div className="lib-col-list">
          {utilities.map(({ id, label, icon: Icon, count }) => (
            <button key={id} type="button" className="lib-col-row" onClick={() => onSelectUtility(id)}>
              <span className="lib-col-row-left">
                <Icon size={16} strokeWidth={1.75} />
                <span>{label}</span>
              </span>
              <span className="lib-col-count num">{count}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

/** Full Collections tab view with BrowserHeader. */
export function LibraryCollectionsView({
  leftExtra,
  expanded,
  onExpand,
  onClose,
  ...props
}: LibraryCollectionsProps & {
  leftExtra?: ReactNode;
  expanded?: boolean;
  onExpand?: () => void;
  onClose?: () => void;
}) {
  return (
    <>
      <BrowserHeader title="Collections" leftExtra={leftExtra} expanded={expanded} onExpand={onExpand} onClose={onClose} />
      <div className="gallery-scroll">
        <LibraryCollections {...props} />
      </div>
    </>
  );
}

/** Floating bottom pill dock for mobile Library (Gallery | Collections + Search). */
export function LibraryFloatDock({
  tab,
  searchOpen,
  onGallery,
  onCollections,
  onSearch,
}: {
  tab: 'gallery' | 'collections';
  searchOpen: boolean;
  onGallery: () => void;
  onCollections: () => void;
  onSearch: () => void;
}) {
  const narrow = useViewportTier() === 'mobile';
  const compact = useContext(PanelCompact);
  const dock = (
    <div className="browser-float-dock" role="navigation" aria-label="Library sections">
      <div className="browser-seg">
        <button type="button" className={tab === 'gallery' ? 'is-on' : ''} aria-pressed={tab === 'gallery'} onClick={onGallery}><Images size={16} />Gallery</button>
        <button type="button" className={tab === 'collections' ? 'is-on' : ''} aria-pressed={tab === 'collections'} onClick={onCollections}><LayoutGrid size={16} />Collections</button>
      </div>
      <button
        type="button"
        className={`browser-icon-pill browser-dock-search${searchOpen ? ' is-on' : ''}`}
        aria-label="Search library"
        aria-pressed={searchOpen}
        onClick={onSearch}
      >
        <Search size={20} />
      </button>
    </div>
  );
  return narrow && !compact ? createPortal(dock, document.body) : dock;
}
