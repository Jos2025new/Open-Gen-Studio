import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Check, ChevronLeft, Eye, EyeOff, Frame, Funnel, Grid2X2, History, Layers, LayoutGrid, LayoutTemplate, Maximize2, MessageSquare,
  Minimize2, Palette, Pencil, PenTool, Plus, SwatchBook, Trash, Type, Workflow, X,
} from '../ui/icons';
import { isDesignDoc } from '../../engine/design/doc';
import { setComposer, setUi, toast, useStore } from '../../store/store';
import { setUserHidden } from '../../store/userHidden';
import { SUBJECT_KINDS } from '../../engine/actions';
import { isKit, KIT_KINDS, KIT_KIND_LIST, type KitKind, type KitVersionRef } from '../../engine/libraryTypes';
import { selectVisualStyle } from '../../engine/activeStyle';
import { isVisualStyle } from '../../engine/styleSpec';
import { StyleDetailView, StyleForm } from '../composer/StyleEditor';
import '../composer/StyleChip.css';
import { kitUsedBy } from '../../engine/libraryGraph';
import { createItem, deleteItem, readKitVersion, restoreItemVersion, saveItem } from '../../engine/libraryVersions';
import { insertComponent } from '../../engine/libraryHelpers';
import { KIT_META, newKitName, useNewKit } from './newKit';
import { KitTokens } from './KitTokens';
import { KitPage } from './KitPage';
import { hasSections } from '../../engine/librarySections';
import { formatDateTime } from '../../lib/format';
import { Button, IconButton } from '../ui/primitives';
import type { Subject, SubjectKind } from '../../engine/types';
import { usePanelExpanded } from '../shell/panelEmbed';
import { usePref } from '../ui/hooks';
import { SearchToggle, CardMenu, GridSizeSlider, LayoutSegmented, MenuConfirm, MenuItem, PanelPopover, SortSegmented, SourceSelect, ToggleRow, asItemView, type ItemView, type RailItem, type SortState } from '../ui/PanelControls';
import { JustifiedGrid } from '../ui/JustifiedGrid';
import { rowHeightFor } from '../../lib/justifiedRows';
import { FontTile, UploadFonts, useFontUses } from './FontTile';
import { GeneratedAssets, type GeneratedFilterSeed } from './GeneratedAssets';
import { LibraryCollectionsView, LibraryFloatDock } from './LibraryCollections';
import { BrowserHeader } from '../ui/BrowserChrome';
import { LibraryTypeActions } from './LibraryTypeActions';
import { DesignsAssets } from './DesignsAssets';
import { LibraryTile, SUBJECT_ICONS, canOpenNodes, coverOf, entryRatio, goSpace, openKitIn, spaceOf, type OpenSpace, type OpenStyle } from './LibraryTile';
import { visibleSessions } from '../../store/spaceSession';
import './GalleryLayout.css';

type LibraryKind = SubjectKind | KitKind | 'font';
/** Templates and Palettes are views over Library entries flagged `template` / `palette` (libraryTemplate.ts, design/palettes.ts). */
type Category = 'all' | 'designs' | 'templates' | 'palettes' | LibraryKind;
/** All shows everything; each category shows the saved library items of that kind. */
const ORDER: SubjectKind[] = ['character', 'location', 'product', 'object', 'style'];
const isKitKind = (k: string): k is KitKind => Object.prototype.hasOwnProperty.call(KIT_KINDS, k);
const itemKind = (x: Subject): LibraryKind => (isKit(x) ? (x.kind as KitKind) : ((x.kind as SubjectKind | 'font' | undefined) ?? 'character'));
const inCategory = (x: Subject, k: Category): boolean => (k === 'templates' ? Boolean(x.template) : k === 'palettes' ? Boolean(x.palette) : itemKind(x) === k);
const SOURCES: RailItem<Category>[] = [
  { id: 'all', label: 'All', icon: Grid2X2 },
  { id: 'designs', label: 'Designs', icon: Frame },
  { id: 'templates', label: 'Templates', icon: LayoutTemplate },
  { id: 'palettes', label: 'Palettes', icon: Palette },
  ...ORDER.map((k) => ({ id: k, label: SUBJECT_KINDS.find((x) => x.value === k)!.label, icon: SUBJECT_ICONS[k] })),
  ...KIT_KIND_LIST.map((k) => ({ id: k, label: KIT_META[k].label, icon: KIT_META[k].icon })),
  { id: 'font', label: 'Fonts', icon: Type },
];

/** Assets: every generation and upload, and the library of saved characters, locations, products, objects, styles and kits. */
export function GalleryPanel() {
  const { expanded, embedded } = usePanelExpanded();
  const [category, setCategory] = useState<Category>('all'), asked = useStore((st) => st.ui.libraryCategory as Category | undefined), askedKit = useStore((st) => st.ui.libraryKitId);
  const [tab, setTab] = useState<'gallery' | 'collections'>('gallery');
  const [fromCollections, setFromCollections] = useState(false);
  const [collectionTitle, setCollectionTitle] = useState('Library');
  const [filterSeed, setFilterSeed] = useState<GeneratedFilterSeed | undefined>(undefined);
  const [searchOpen, setSearchOpen] = useState(false);
  // Opened on a category from outside (Brand with no entries): taken once.
  const [openKit, setOpenKit] = usePref<string | null>('ogs.libraryKit', null);
  const [openStyle, setOpenStyle] = useState<'new' | { id: string; edit?: boolean } | null>(null);
  useEffect(() => {
    if (!asked) return;
    setCategory(asked);
    setTab('gallery');
    setFromCollections(false);
    setOpenKit(null);
    setOpenStyle(null);
    setUi({ libraryCategory: undefined });
  }, [asked, setOpenKit]);
  useEffect(() => {
    setUi({ activeLibraryCategory: category });
    return () => setUi({ activeLibraryCategory: undefined });
  }, [category]);
  const [stored, setStored] = usePref<ItemView>('ogs.libraryView', 'card');
  const view = asItemView(stored);
  const [cols, setCols] = useState(3);
  useEffect(() => { if (askedKit) { setOpenKit(askedKit); setUi({ libraryKitId: undefined }); } }, [askedKit, setOpenKit]);
  const activeStyleId = useStore((st) => st.composer.styleId);
  const chrome = embedded ? null : <div className="pc-chrome">
    <IconButton icon={expanded ? Minimize2 : Maximize2} label={expanded ? 'Collapse' : 'Expand'} size="sm" onClick={() => setUi({ panelExpanded: !expanded })} />
    <IconButton icon={X} label="Close" size="sm" onClick={() => setUi({ panel: null })} />
  </div>;
  const library = useStore((st) => st.library), assets = useStore((st) => st.assets), sessions = useStore((st) => st.sessions), sessionId = useStore((st) => st.activeSessionId), workspace = useStore((st) => st.ui.workspace);
  const uses = useFontUses(), others = otherFonts(library, uses);
  const designsCount = visibleSessions(sessions).reduce((acc, s) => acc + (s.archived || s.userHidden ? 0 : s.docs.filter(isDesignDoc).length), 0);
  const counts = (k: Category) => [...library, ...others].filter((x) => inCategory(x, k) && !x.userHidden).length;
  const items = SOURCES.map((x) => (x.id === 'all' ? x : x.id === 'designs' ? { ...x, count: designsCount } : { ...x, count: counts(x.id) }));
  const source = <SourceSelect items={items} value={category} onChange={setCategory} label="Library source" separatorAfter="all" allLabel="All categories" />;
  const styleItem = openStyle && openStyle !== 'new' ? library.find((x) => x.id === openStyle.id && isVisualStyle(x) && !isKit(x)) : undefined;
  if (openStyle === 'new' || styleItem) {
    return (
      <div className="gallery" role="region" aria-label="Library">
        <div className="style-library-page">
          <div className="gallery-controls generated-controls"><div className="pc-bar">
            <div className="pc-grp pc-left">
              <Button size="sm" variant="ghost" icon={ChevronLeft} onClick={() => { setCategory('style'); setOpenStyle(null); }}>Style</Button>
              <strong className="truncate">{openStyle === 'new' ? 'New style' : styleItem!.name}</strong>
            </div>
            <div className="pc-grp pc-right">{chrome}</div>
          </div></div>
          <div className="style-library-scroll">
            {openStyle === 'new' || (openStyle !== null && typeof openStyle === 'object' && openStyle.edit) ? (
              <StyleForm
                initial={styleItem}
                onCancel={() => (styleItem ? setOpenStyle({ id: styleItem.id }) : setOpenStyle(null))}
                onSaved={(saved) => setOpenStyle({ id: saved.id })}
              />
            ) : (
              <StyleDetailView
                item={styleItem!}
                active={activeStyleId === styleItem!.id}
                onToggleUse={() => selectVisualStyle(activeStyleId === styleItem!.id ? null : styleItem!.id)}
                onEdit={() => setOpenStyle({ id: styleItem!.id, edit: true })}
              />
            )}
          </div>
        </div>
      </div>
    );
  }
  const page = openKit ? library.find((x) => x.id === openKit && hasSections(x)) : undefined;
  if (page) {
    const inSpace = (s: Subject, space: OpenSpace) => void openKitIn(sessionId, s.id, space).catch((e) => toast((e as Error).message, 'error'));
    return <div className="gallery" role="region" aria-label="Library">
      <KitPage key={page.id} item={page} chrome={chrome} menu={<CardMenu label={`More actions for ${page.name}`}>{(close) => <KitMenuBody item={page} close={close} />}</CardMenu>} cover={(s) => coverOf(s, assets)}
        onBack={() => { setCategory(page.kind as KitKind); setOpenKit(null); }} onOpen={(s) => (hasSections(s) ? setOpenKit(s.id) : inSpace(s, spaceOf(workspace) === 'nodes' && !canOpenNodes(s, assets) ? 'designer' : spaceOf(workspace)))} onDesign={() => inSpace(page, 'designer')} />
    </div>;
  }
  const countForCategory = (id: string) => (id === 'designs' ? designsCount : counts(id as Category));
  const onExpand = embedded ? undefined : () => setUi({ panelExpanded: !expanded });
  const onClose = embedded ? undefined : () => setUi({ panel: null });
  const openGalleryTab = () => { setTab('gallery'); setFromCollections(false); setCategory('all'); setFilterSeed(undefined); };
  const openCollectionsTab = () => { setTab('collections'); setFromCollections(false); setOpenKit(null); setOpenStyle(null); };
  const desktopTabs = (
    <div className="browser-seg browser-desktop-seg" role="tablist" aria-label="Library view">
      <button type="button" role="tab" aria-selected={tab === 'gallery'} className={tab === 'gallery' ? 'is-on' : ''} onClick={openGalleryTab}>Gallery</button>
      <button type="button" role="tab" aria-selected={tab === 'collections'} className={tab === 'collections' ? 'is-on' : ''} onClick={openCollectionsTab}>Collections</button>
    </div>
  );
  const backToCollections = fromCollections ? () => { setTab('collections'); setFromCollections(false); setCategory('all'); setFilterSeed(undefined); } : undefined;
  return (
    <div className="gallery" role="region" aria-label="Library">
      {tab === 'collections' ? (
        <LibraryCollectionsView
          sources={SOURCES}
          countForCategory={countForCategory}
          leftExtra={desktopTabs}
          expanded={expanded}
          onExpand={onExpand}
          onClose={onClose}
          onSelectCategory={(id) => { setCategory(id as Category); setFromCollections(true); setTab('gallery'); setCollectionTitle(SOURCES.find((s) => s.id === id)?.label ?? 'Library'); }}
          onSelectMediaKind={(kind) => { setCategory('all'); setFromCollections(true); setTab('gallery'); setCollectionTitle(kind === 'image' ? 'Images' : kind === 'video' ? 'Videos' : kind === 'audio' ? 'Audio' : kind === 'model3d' ? '3D' : 'Text'); setFilterSeed({ key: Date.now(), kind }); }}
          onSelectUtility={(u) => { setCategory('all'); setFromCollections(true); setTab('gallery'); setCollectionTitle(u === 'favorites' ? 'Favorites' : u === 'hidden' ? 'Hidden' : 'Archived'); setFilterSeed({ key: Date.now(), favOnly: u === 'favorites', showHidden: u === 'hidden', showArchived: u === 'archived' }); }}
        />
      ) : category === 'all' ? (
        <GeneratedAssets
          showEntry={(x, v, cells) => ({ ratio: entryRatio(x, assets), node: x.kind === 'font' ? <FontTile item={x} uses={uses.get(x.name) ?? []} view={v} cells={cells} /> : <LibraryTile item={x} view={v} cells={cells} onOpenKit={setOpenKit} onOpenStyle={setOpenStyle} kitMenu={(it, close) => <KitMenuBody item={it} close={close} />} /> })}
          source={source}
          chrome={chrome}
          view={view}
          setView={setStored}
          cols={cols}
          setCols={setCols}
          title={fromCollections ? collectionTitle : 'Library'}
          onBack={backToCollections}
          backLabel="Collections"
          leftExtra={desktopTabs}
          filterSeed={filterSeed}
          searchOpen={searchOpen}
          onToggleSearch={() => setSearchOpen((v) => !v)}
          onExpand={onExpand}
          onClose={onClose}
        />
      ) : (
        <>
          <BrowserHeader
            title={SOURCES.find((s) => s.id === category)?.label ?? 'Library'}
            onBack={backToCollections}
            backLabel="Collections"
            leftExtra={desktopTabs}
            expanded={expanded}
            onExpand={onExpand}
            onClose={onClose}
          />
          {category === 'designs'
            ? <DesignsAssets source={source} chrome={null} view={view} setView={setStored} cols={cols} setCols={setCols} searchOpen={searchOpen} onToggleSearch={() => setSearchOpen((v) => !v)} />
            : <LibraryAssets onOpenKit={setOpenKit} onOpenStyle={setOpenStyle} source={source} chrome={null} kind={category} uses={uses} view={view} setView={setStored} cols={cols} setCols={setCols} searchOpen={searchOpen} onToggleSearch={() => setSearchOpen((v) => !v)} />}
        </>
      )}
      <LibraryFloatDock
        tab={tab}
        searchOpen={searchOpen}
        onGallery={openGalleryTab}
        onCollections={openCollectionsTab}
        onSearch={() => { if (tab === 'collections') { setTab('gallery'); setCategory('all'); } setSearchOpen((v) => !v); }}
      />
    </div>
  );
}

const otherFonts = (library: readonly Subject[], uses: ReturnType<typeof useFontUses>): Subject[] => [...new Set([...uses.keys(), ...library.flatMap((s) => (s.fonts ?? []).map((f) => f.family))])].filter((f) => !library.some((s) => s.kind === 'font' && s.name === f)).map((f) => ({ id: `font:${f}`, name: f, kind: 'font', refAssetIds: [] }));

function LibraryAssets({ onOpenKit, onOpenStyle, source, chrome, kind, uses, view, setView, cols, setCols, searchOpen, onToggleSearch }: {
  onOpenKit: (id: string) => void; onOpenStyle: OpenStyle; source: ReactNode; chrome: ReactNode; kind: Exclude<Category, 'all' | 'designs'>; uses: ReturnType<typeof useFontUses>; view: ItemView; setView: (v: ItemView) => void; cols: number; setCols: (c: number) => void; searchOpen?: boolean; onToggleSearch?: () => void;
}) {
  const library = useStore((s) => s.library), assets = useStore((s) => s.assets);
  const sessionId = useStore((s) => s.activeSessionId), workspace = useStore((s) => s.ui.workspace);
  const { expanded, embedded } = usePanelExpanded();
  const [q, setQ] = useState(''), [sort, setSort] = useState<SortState>({ by: 'name', asc: true });
  const [showHidden, setShowHidden] = useState(false), omni = useStore((s) => !!s.ui.omni);
  const needle = q.trim().toLowerCase(), kitKind = isKitKind(kind);
  // Fonts of designs and kits that are not entries of their own show as well.
  const listed = kind === 'font' ? [...library, ...otherFonts(library, uses)] : library;
  const list = listed.filter((x) => inCategory(x, kind) && x.name.toLowerCase().includes(needle) && (showHidden || !x.userHidden))
    .sort((a, b) => (sort.asc ? 1 : -1) * a.name.localeCompare(b.name));
  // Nodes has nothing to show for an empty entry: Library stays open with its new card.
  const space = omni ? 'nodes' : spaceOf(workspace);
  const { busy: creating, create } = useNewKit(sessionId, space, () => { if (space !== 'nodes') goSpace(space); });
  const emptyMsg = listed.some((x) => inCategory(x, kind)) ? 'Nothing matches this search.'
    : kind === 'templates' ? 'Save a document as a template from the Designer Document menu, or guides from the Guides card.'
      : kind === 'palettes' ? 'Save a palette from the Designer Color panel.'
        : kind === 'style' ? 'No saved styles yet. Click New or ask the agent to remember a style from your images.'
    : kitKind || kind === 'font' ? 'No saved items yet.' : 'Save a result with Send to → Save to Library, or let the agent create references. Mention them as @Name in any prompt.';
  const tile = (x: Subject) => (x.kind === 'font' ? <FontTile key={x.id} item={x} uses={uses.get(x.name) ?? []} view={view} /> : <LibraryTile key={x.id} item={x} view={view} onOpenKit={onOpenKit} onOpenStyle={onOpenStyle} kitMenu={(it, close) => <KitMenuBody item={it} close={close} />} />);
  const gridItems = list.map((x) => ({ id: x.id, ratio: entryRatio(x, assets), node: tile(x) }));
  return (
    <>
      <div className="gallery-controls generated-controls"><div className="pc-bar">
        <div className="pc-grp pc-left">{source}
          <div className="pc-icons">
            <PanelPopover icon={LayoutGrid} label="View">
              <div className="sv-row"><span className="sv-label">Layout</span><LayoutSegmented value={view} onChange={setView} tiles /></div>
              <div className="sv-row"><span className="sv-label">Sort</span><SortSegmented sort={sort} onChange={setSort} nameOnly /></div>
              {view === 'card' ? <div className="sv-row"><span className="sv-label">Grid size</span><GridSizeSlider cols={cols} setCols={setCols} expanded={expanded} /></div> : null}
            </PanelPopover>
            <PanelPopover icon={Funnel} label="Filters" dot={showHidden}>
              <ToggleRow label="Show hidden" count={library.filter((x) => x.userHidden).length} checked={showHidden} onChange={setShowHidden} />
              <Button size="sm" variant="ghost" disabled={!showHidden} onClick={() => setShowHidden(false)}>Clear filters</Button>
            </PanelPopover>
            <SearchToggle value={q} onChange={setQ} placeholder="Search saved items" inputLabel="Search saved items" hint={`${list.length} item${list.length === 1 ? '' : 's'}`} open={searchOpen} onOpenChange={onToggleSearch ? (v) => { if (v !== searchOpen) onToggleSearch(); } : undefined} />
          </div>
        </div>
        <div className="pc-grp pc-right">
          {kind === 'font' ? <UploadFonts /> : null}
          {kind === 'style' ? <div className="pc-flags"><Button size="sm" icon={Plus} onClick={() => onOpenStyle('new')}>New</Button></div> : null}
          {kitKind ? <div className="pc-flags"><Button size="sm" icon={Plus} disabled={creating} onClick={() => void create(kind as KitKind, hasSections({ kind }) ? onOpenKit : undefined)}>New</Button></div> : null}
          {chrome}
        </div>
      </div></div>
      <div className="pc-split"><div className="pc-main"><div className="gallery-scroll">
        {list.length ? (
          view === 'card'
            ? <JustifiedGrid className="gallery-grid library-layout-card" rowHeight={rowHeightFor((expanded ? 10 : 7) - cols + (embedded ? 1 : 0))} items={gridItems} />
            : <div className={`gallery-grid library-layout-${view}`}>{list.map(tile)}</div>
        ) : <div className="empty-block"><p>{emptyMsg}</p></div>}
      </div></div></div>
    </>
  );
}

type KitMenuView = 'menu' | 'versions' | 'components' | 'tokens' | 'into' | 'rename' | 'remove' | { restore: KitVersionRef };
function KitMenuBody({ item, close }: { item: Subject; close: () => void }) {
  const sessionId = useStore((s) => s.activeSessionId), library = useStore((s) => s.library), assets = useStore((s) => s.assets);
  const session = useStore((s) => s.sessions[s.activeSessionId]), ui = useStore((s) => s.ui);
  const [sub, setSub] = useState<KitMenuView>('menu'), [busy, setBusy] = useState(false), [comps, setComps] = useState<Array<{ id: string; name: string }>>([]);
  const busyRef = useRef(false);
  const run = async (fn: () => Promise<unknown>, ok?: string, stay?: boolean) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try { await fn(); if (ok) toast(ok, 'success'); if (!stay) close(); } catch (e) { toast((e as Error).message, 'error'); } finally { busyRef.current = false; setBusy(false); }
  };
  const visible = session?.docs.filter(isDesignDoc) ?? [];
  const designerDoc = ui.workspace === 'designer' && !ui.home ? (visible.find((d) => d.id === session?.activeDocId) ?? visible[0]) : undefined;
  const compCount = (item.kind === 'design-system' || item.kind === 'brand-kit') && item.versionId ? (item.groupIds?.length ?? 0) : 0;
  const openComps = () => void run(async () => {
    const snap = await readKitVersion(item.versionId!);
    setComps((snap?.doc?.groups ?? []).filter((g) => snap!.doc!.layers.some((l) => l.groupId === g.id)).map((g) => ({ id: g.id, name: g.name })));
    setSub('components');
  }, undefined, true);
  const brandKits = library.filter((s) => s.kind === 'brand-kit' && !s.userHidden), using = useStore((s) => s.composer.kitId === item.id);
  const versions = [...(item.versions ?? [])].reverse(), usedBy = kitUsedBy(item.id, library);
  if (sub === 'remove') {
    const why = usedBy.length ? `Used by: ${usedBy.map((u) => u.name).join(', ')}.` : 'Its images stay in Generated.';
    return <MenuConfirm text={`Remove "${item.name}" from the library? ${why}`} action="Remove" onCancel={() => setSub('menu')} onConfirm={() => void run(() => deleteItem(item.id))} />;
  }
  if (typeof sub === 'object') {
    const v = sub.restore;
    const doRestore = () => void run(() => restoreItemVersion({ subjectId: item.id, versionId: v.id, space: 'library', by: 'user' }), 'Version restored.');
    return <MenuConfirm text={`Restore version from ${formatDateTime(v.at)} (${v.by})? This creates a new version.`} action="Restore" onCancel={() => setSub('versions')} onConfirm={doRestore} />;
  }
  if (sub === 'tokens') return <>
    <MenuItem icon={ChevronLeft} onClick={() => setSub('menu')}>Tokens</MenuItem>
    <KitTokens item={item} onDone={close} />
  </>;
  if (sub === 'rename') return <>
    <MenuItem icon={ChevronLeft} onClick={() => setSub('menu')}>Rename</MenuItem>
    <form className="subject-new" onSubmit={(e) => { e.preventDefault(); const name = String(new FormData(e.currentTarget).get('name') ?? '').trim(); if (name) void run(() => saveItem({ subjectId: item.id, mode: 'overwrite', space: 'library', by: 'user', name })); }}>
      <input name="name" autoFocus aria-label="Name" defaultValue={item.name} disabled={busy} />
      <Button size="sm" variant="primary" type="submit" disabled={busy}>Save</Button>
    </form>
  </>;
  if (sub === 'into') return <>
    <MenuItem icon={ChevronLeft} onClick={() => setSub('menu')}>Add to brand kit</MenuItem>
    {brandKits.map((k) => <MenuItem key={k.id} icon={KIT_META['brand-kit'].icon} disabled={busy} selected={k.kits?.includes(item.id)} onClick={() => void run(() => saveItem({ subjectId: k.id, mode: 'overwrite', space: 'library', by: 'user', kits: k.kits?.includes(item.id) ? k.kits.filter((x) => x !== item.id) : [...(k.kits ?? []), item.id] }))}>{k.name}</MenuItem>)}
    <MenuItem icon={Plus} disabled={busy} onClick={() => void run(() => createItem({ name: newKitName('brand-kit', library), kind: 'brand-kit', space: 'library', by: 'user', sessionId, kits: [item.id], draft: false, open: false }), 'Brand kit created.')}>New brand kit</MenuItem>
  </>;
  if (sub === 'versions') return <>
    <MenuItem icon={ChevronLeft} onClick={() => setSub('menu')}>Versions</MenuItem>
    {versions.map((v) => <MenuItem key={v.id} disabled={busy} onClick={() => setSub({ restore: v })}>{`${formatDateTime(v.at)} · ${v.by}${v.label ? ` · ${v.label}` : ''}`}</MenuItem>)}
  </>;
  if (sub === 'components' && designerDoc) return <>
    <MenuItem icon={ChevronLeft} onClick={() => setSub('menu')}>Components</MenuItem>
    {comps.map((c) => {
      const insert = () => void run(() => insertComponent(sessionId, designerDoc.id, item.id, c.id), 'Component inserted.');
      return <MenuItem key={c.id} icon={Layers} disabled={busy} onClick={insert}>{c.name}</MenuItem>;
    })}
  </>;
  return <>
    <LibraryTypeActions item={item} sessionId={sessionId} doc={designerDoc} close={close} run={(fn, ok) => void run(fn, ok)} />
    <MenuItem icon={MessageSquare} disabled={busy} onClick={() => void run(() => openKitIn(sessionId, item.id, 'studio'))}>Open in Studio</MenuItem>
    <MenuItem icon={PenTool} disabled={busy} onClick={() => void run(() => openKitIn(sessionId, item.id, 'designer'))}>Open in Designer</MenuItem>
    {canOpenNodes(item, assets) ? <MenuItem icon={Workflow} disabled={busy} onClick={() => void run(() => openKitIn(sessionId, item.id, 'nodes'))}>Open in Nodes</MenuItem> : null}
    <MenuItem icon={using ? Check : SwatchBook} selected={using} onClick={() => { setComposer({ kitId: using ? null : item.id }); close(); }}>Use with the agent</MenuItem>
    {KIT_KINDS[item.kind as KitKind].tokens ? <MenuItem icon={Palette} onClick={() => setSub('tokens')}>Tokens<span className="pc-count num">{Object.keys(item.tokens ?? {}).length}</span></MenuItem> : null}
    {item.kind !== 'brand-kit' ? <MenuItem icon={KIT_META['brand-kit'].icon} onClick={() => setSub('into')}>Add to brand kit</MenuItem> : null}
    <MenuItem icon={Pencil} onClick={() => setSub('rename')}>Rename</MenuItem>
    <MenuItem icon={History} disabled={!versions.length} onClick={() => setSub('versions')}>Versions<span className="pc-count num">{versions.length}</span></MenuItem>
    {designerDoc && compCount
      ? <MenuItem icon={Layers} disabled={busy} onClick={openComps}>Components<span className="pc-count num">{compCount}</span></MenuItem> : null}
    <MenuItem icon={item.userHidden ? Eye : EyeOff} onClick={() => { setUserHidden('subject', [item.id], !item.userHidden); close(); }}>{item.userHidden ? 'Unhide' : 'Hide'}</MenuItem>
    <MenuItem icon={Trash} tone="danger" onClick={() => setSub('remove')}>{`Remove ${item.name}`}</MenuItem>
  </>;
}
