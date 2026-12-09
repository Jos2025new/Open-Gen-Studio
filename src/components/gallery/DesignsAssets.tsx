import { useMemo, useState, type ReactNode } from 'react';
import { Frame, LayoutGrid, Plus } from '../ui/icons';
import { selectSession, setUi, useStore } from '../../store/store';
import { selectDoc } from '../../engine/design/actions';
import { visibleSessions } from '../../store/spaceSession';
import { setSessionsArchived } from '../../store/sessionArchive';
import { newDesign } from '../shell/navModel';
import { usePanelExpanded } from '../shell/panelEmbed';
import { formatRelative } from '../../lib/format';
import { Button } from '../ui/primitives';
import { AssetMedia } from '../ui/AssetMedia';
import { GridSizeSlider, LayoutSegmented, PanelPopover, SearchToggle, SortSegmented, useTapReveal, type ItemView, type SortState } from '../ui/PanelControls';
import { JustifiedGrid } from '../ui/JustifiedGrid';
import { rowHeightFor } from '../../lib/justifiedRows';
import { CardActions, Figures } from './GalleryTiles';
import type { Asset, DesignDoc, Session } from '../../engine/types';

interface DesignEntry {
  key: string;
  session: Session;
  doc: DesignDoc;
  name: string;
  coverAssetId?: string;
  updatedAt: number;
  ratio: number;
}

function docCoverAsset(doc: DesignDoc, assets: Record<string, Asset>): string | undefined {
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const layer = doc.layers[i];
    if (layer.visible && layer.type === 'raster' && layer.sourceAssetId && assets[layer.sourceAssetId]) {
      return layer.sourceAssetId;
    }
  }
  for (const layer of doc.layers) {
    if (layer.type === 'raster' && layer.sourceAssetId && assets[layer.sourceAssetId]) {
      return layer.sourceAssetId;
    }
  }
  return undefined;
}

function openDesignEntry(entry: DesignEntry): void {
  if (entry.session.archived) setSessionsArchived([entry.session.id], false);
  selectSession(entry.session.id);
  selectDoc(entry.session.id, entry.doc.id);
  setUi({ workspace: 'designer', home: false, space: undefined, omni: false, panel: null });
}

function DesignTile({ entry, view }: { entry: DesignEntry; view: ItemView }) {
  const open = () => openDesignEntry(entry);
  const tap = useTapReveal(open);
  const dims = `${entry.doc.width}×${entry.doc.height}`;
  const layerCount = entry.doc.layers.length;
  const sub = `${entry.session.title} · ${dims}`;
  const glyphStyle = !entry.coverAssetId && view !== 'tile' ? { display: 'grid', placeItems: 'center', color: 'var(--text-3)' } : undefined;
  const thumb = entry.coverAssetId
    ? <AssetMedia assetId={entry.coverAssetId} hoverPlay={false} autoPlay={false} />
    : view === 'card'
      ? <span className="glyph-named"><Frame size={24} /><small>{entry.name}</small></span>
      : <Frame size={view === 'list' ? 16 : 24} />;
  const openButton = (className?: string) => (
    <Button size="sm" variant="secondary" className={className} onClick={(e) => { e.stopPropagation(); open(); }}>Open</Button>
  );

  if (view === 'list') {
    return (
      <div className="g-tile lib-tile pc-row">
        <button type="button" className="g-open pc-thumb" style={glyphStyle} aria-label={`Open ${entry.name}`} onClick={open}>{thumb}</button>
        <span className="pc-text">
          <span className="pc-info-title">{entry.name}</span>
          <span className="pc-info-sub">{sub} · {formatRelative(entry.updatedAt)}</span>
        </span>
        <span className="pc-tools">{openButton('pc-go')}</span>
      </div>
    );
  }

  const figures = <Figures items={[[dims, 'Size'], [String(layerCount), layerCount === 1 ? 'Layer' : 'Layers']]} />;
  const openCls = `g-open pc-open${!entry.coverAssetId ? ' pc-glyph-cover' : ''}`;
  return (
    <div className={`g-tile lib-tile pc-card ${view === 'tile' ? 'pc-tile' : 'pc-fade'}${tap.armed ? ' is-armed' : ''}`}>
      <button type="button" className={openCls} style={glyphStyle} aria-label={`Open ${entry.name}`} onPointerDown={tap.onPointerDown} onClick={tap.onClick}>{thumb}</button>
      <div className={`pc-info${view === 'card' ? ' pc-hover' : ''}`}>
        <span className="pc-info-title">{entry.name}</span>
        <span className="pc-info-sub">{entry.session.title}</span>
        {figures}
        <CardActions main={openButton()}>{null}</CardActions>
      </div>
    </div>
  );
}

/** Virtual Library category aggregating all Designer documents across sessions. */
export function DesignsAssets({
  source,
  chrome,
  view,
  setView,
  cols,
  setCols,
}: {
  source: ReactNode;
  chrome: ReactNode;
  view: ItemView;
  setView: (v: ItemView) => void;
  cols: number;
  setCols: (c: number) => void;
}) {
  const sessions = useStore((s) => s.sessions);
  const assets = useStore((s) => s.assets);
  const { expanded, embedded } = usePanelExpanded();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<SortState>({ by: 'date', asc: false });
  const needle = q.trim().toLowerCase();

  const list = useMemo<DesignEntry[]>(() => {
    const entries: DesignEntry[] = [];
    for (const session of visibleSessions(sessions)) {
      if (session.archived || session.userHidden) continue;
      for (const doc of session.docs) {
        if (doc.view === 'studio' || doc.library?.view === 'studio') continue;
        const name = doc.name?.trim() || 'Untitled design';
        if (needle && !name.toLowerCase().includes(needle) && !session.title.toLowerCase().includes(needle)) continue;
        const ratio = doc.width > 0 && doc.height > 0 ? Math.max(0.4, Math.min(2.5, doc.width / doc.height)) : 1;
        entries.push({
          key: `${session.id}:${doc.id}`,
          session,
          doc,
          name,
          coverAssetId: docCoverAsset(doc, assets),
          updatedAt: session.updatedAt,
          ratio,
        });
      }
    }
    const dir = sort.asc ? 1 : -1;
    entries.sort((a, b) => (sort.by === 'name' ? dir * a.name.localeCompare(b.name) : dir * (a.updatedAt - b.updatedAt)));
    return entries;
  }, [sessions, assets, needle, sort]);

  const tile = (entry: DesignEntry) => <DesignTile key={entry.key} entry={entry} view={view} />;
  const gridItems = list.map((entry) => ({ id: entry.key, ratio: entry.ratio, node: tile(entry) }));

  return (
    <>
      <div className="gallery-controls generated-controls"><div className="pc-bar">
        <div className="pc-grp pc-left">
          {source}
          <div className="pc-icons">
            <PanelPopover icon={LayoutGrid} label="View">
              <div className="sv-row"><span className="sv-label">Layout</span><LayoutSegmented value={view} onChange={setView} tiles /></div>
              <div className="sv-row"><span className="sv-label">Sort</span><SortSegmented sort={sort} onChange={setSort} /></div>
              {view === 'card' ? <div className="sv-row"><span className="sv-label">Grid size</span><GridSizeSlider cols={cols} setCols={setCols} expanded={expanded} /></div> : null}
            </PanelPopover>
            <SearchToggle value={q} onChange={setQ} placeholder="Search designs" inputLabel="Search designs" hint={`${list.length} design${list.length === 1 ? '' : 's'}`} />
          </div>
        </div>
        <div className="pc-grp pc-right">
          <div className="pc-flags">
            <Button size="sm" icon={Plus} onClick={() => { setUi({ panel: null }); newDesign(); }}>New</Button>
          </div>
          {chrome}
        </div>
      </div></div>
      <div className="pc-split"><div className="pc-main"><div className="gallery-scroll">
        {list.length ? (
          view === 'card'
            ? <JustifiedGrid className="gallery-grid library-layout-card" rowHeight={rowHeightFor((expanded ? 10 : 7) - cols + (embedded ? 1 : 0))} items={gridItems} />
            : <div className={`gallery-grid library-layout-${view}`}>{list.map(tile)}</div>
        ) : (
          <div className="empty-block">
            <p>{needle ? 'No designs match this search.' : 'No designs yet. Create one in Designer and it will appear here automatically.'}</p>
          </div>
        )}
      </div></div></div>
    </>
  );
}
