import { ReuseButton } from '../assets/ReuseButton';
import { TextTile } from '../assets/TextTile';
import { useEta } from '../ui/useEta';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { ArrowRight, CheckSquare, ChevronDown, CircleAlert, RotateCw, SlidersHorizontal, Star, X } from '../ui/icons';
import { setUi, toast, useStore } from '../../store/store';
import { isAbort } from '../../lib/http';
import { retryGeneration } from '../../engine/jobs';
import type { AssetKind, Generation } from '../../engine/types';
import { generationTitle } from '../assets/GenerationInfo';
import { OP_ICONS, QUICK_LABEL } from '../assets/AssetActions';
import { OPS } from '../../engine/ops';
import type { OpId } from '../../engine/types';
import { KindBackdrop } from '../ui/KindBackdrop';
import { AssetMedia } from '../ui/AssetMedia';
import { Popover, usePopover } from '../ui/Popover';
import { Button, Chip, IconButton, Segmented } from '../ui/primitives';
import { InlineSlider, InlineToggle } from '../designer/InlineControls';
import { TILE_DEFAULT, TILE_MAX, TILE_MIN } from '../../store/persistUi';
import { KINDS, KIND_ICON, STATUS_LABEL, type Kind, type Sort } from '../shell/generationsView';
import { batchCells, batchStart, doneMode, isFreeGeneration, isReloadInterrupted, keepBatch, retriedGenerationIds, splitBoard, suggestedOps, targetAsset } from './boardModel';
import { nounOf } from './actionRoute';
import { AgentAttachToggle } from '../assets/AgentAttachToggle';
import { goWithAction } from './actionGo';

type Layout = 'grid' | 'list';

/** Generated Assets: finished results on top; running ones and the actions suggested for the chosen asset below. It cannot be closed. */
export function SpaceBoard({ kind: activeKind = 'image', empty = 'Nothing generated yet.', studio = false, place, onClose }: { kind?: AssetKind; empty?: string; /** Studio's board: Done and Ongoing only, Done folds while something runs, closable. */ studio?: boolean; /** The Space this board belongs to; Studio has none and excludes both. */ place?: 'space-create' | 'space-tools'; onClose?: () => void }) {
  const generations = useStore((s) => s.generations);
  const assets = useStore((s) => s.assets);
  const sessionId = useStore((s) => s.activeSessionId);
  const [kind, setKind] = useState<Kind>('all');
  const [scope, setScope] = useState<'session' | 'all'>(studio ? 'session' : 'all');
  const [sort, setSort] = useState<Sort>('newest');
  const tile = useStore((s) => s.ui.tileSize) ?? TILE_DEFAULT;
  const [layout, setLayout] = useState<Layout>('grid');
  const [starred, setStarred] = useState(false);
  const [showFailed, setShowFailed] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const view = usePopover();
  const manage = usePopover();

  const rows = useMemo(() => splitBoard(generations, assets, { kind, status: 'all', q: '', sort, starred, showFailed, place: place ?? 'workspace', scope: scope === 'all' ? 'all' : { sessionId } }), [generations, assets, kind, sort, starred, showFailed, place, scope, sessionId]);
  const retriedIds = useMemo(() => retriedGenerationIds(generations), [generations]);
  const doneAssets = rows.done.flatMap((c) => (c.type === 'asset' ? [c.assetId] : []));
  const kind_ = activeKind;
  const target = targetAsset(rows, selected, assets, kind_);
  const ops = suggestedOps(target ? assets[target] : undefined);
  // Go needs an explicit selection of the active kind; a chosen action only lives while that holds.
  const picked = [...selected].reverse().find((id) => assets[id]?.kind === kind_);
  const [chosen, setChosen] = useState<OpId | null>(null);
  const [hint, setHint] = useState<OpId | null>(null);
  useEffect(() => { if (!picked) setChosen(null); else setHint(null); }, [picked]);
  useEffect(() => { setChosen(null); setHint(null); }, [kind_]);
  useEffect(() => { if (!hint) return; const t = window.setTimeout(() => setHint(null), 6000); return () => window.clearTimeout(t); }, [hint]);
  const choose = (id: OpId) => {
    if (!picked) { setHint(id); setChosen(null); return; }
    setChosen(chosen === id ? null : id);
  };
  const reset = () => { setKind('all'); setScope(studio ? 'session' : 'all'); setSort('newest'); setUi({ tileSize: TILE_DEFAULT }); setLayout('grid'); setStarred(false); setShowFailed(false); setSelecting(false); setSelected([]); };
  const filtered = kind !== 'all' || scope !== (studio ? 'session' : 'all');
  const viewChanged = filtered || sort !== 'newest' || tile !== TILE_DEFAULT || layout !== 'grid' || starred || showFailed;
  const live = rows.ongoing.length > 0;
  const [running, setRunning] = useState(live);
  // The batch start comes from the store (the plan's earliest generation) and belongs to this session and scope, not to this mount.
  const batchKey = `${sessionId}|${scope}`;
  const start = batchStart(generations, rows.ongoing);
  const [batch, setBatch] = useState({ key: batchKey, at: null as number | null });
  const since = batch.key === batchKey ? batch.at : null;
  useEffect(() => {
    if (live) { setRunning(true); setBatch((b) => keepBatch(b, batchKey, start)); return; }
    // A plan's next step starts a moment after the previous one ends: the batch ends only after a short quiet spell.
    const t = window.setTimeout(() => { setRunning(false); setBatch({ key: batchKey, at: null }); }, 2000);
    return () => window.clearTimeout(t);
  }, [live, rows.ongoing, batchKey, start]);
  const [userDone, setUserDone] = useState<boolean | null>(null);
  // Every board shows Ongoing first while something runs, and in Done only what this batch finished (as in Studio).
  useEffect(() => { setUserDone(null); }, [running]);
  const mode = doneMode({ running, override: userDone });
  const shown = mode === 'all' ? rows.done : mode === 'batch' ? batchCells(rows.done, generations, since) : [];
  const doneOpen = mode === 'all' || shown.length > 0;
  const studioEmpty = studio && !rows.done.length && !rows.ongoing.length;
  const studioFoldInHead = studio && !running && (rows.done.length > 0 || rows.ongoing.length > 0);
  const lowerIdle = !studio && !rows.ongoing.length;
  const lowerHasPick = !studio && Boolean(picked);
  const lowerEmpty = lowerIdle && !(ops.length && target);
  const lowerClass = `space-lower${lowerIdle ? ' is-idle' : ''}${!studio ? (lowerHasPick ? ' has-pick' : ' is-no-pick') : ''}${lowerEmpty ? ' is-empty' : ''}`;

  return <section className={`space-board ${studio ? 'is-studio' : ''} ${doneOpen ? '' : 'is-done-folded'} ${running ? 'is-running' : ''}`} aria-label="Generated assets">
    <header className="space-board-head">
      <div className="space-board-tools">
        {!studio ? <h2 className="space-board-title">Generations</h2> : studioEmpty ? <p className="space-empty">{starred ? 'No favorites yet.' : empty}</p> : studioFoldInHead ? <button type="button" className="space-sub space-fold" aria-expanded={doneOpen} onClick={() => setUserDone(!doneOpen)}><ChevronDown size={12} className={doneOpen ? '' : 'is-closed'} />Done <span className="num">{rows.done.length}</span></button> : null}
      </div>
      <div className="space-board-tools">
        <button
          ref={view.ref}
          type="button"
          className={`browser-icon-pill${view.open ? ' is-open' : ''}${viewChanged ? ' has-dot' : ''}`}
          aria-label="View"
          aria-haspopup="dialog"
          aria-expanded={view.open}
          data-tip="View & filters"
          onClick={view.toggle}
        >
          <SlidersHorizontal size={15} strokeWidth={1.75} />
        </button>
        {selecting ? (
          <button
            type="button"
            className="browser-select-pill is-active"
            aria-label="Done"
            aria-pressed
            onClick={() => { setSelecting(false); setSelected([]); }}
          >
            Done
          </button>
        ) : (
          <button
            ref={manage.ref}
            type="button"
            className={`browser-select-pill${manage.open ? ' is-active' : ''}`}
            aria-label="Manage"
            aria-haspopup="menu"
            aria-expanded={manage.open}
            onClick={manage.toggle}
          >
            Manage
          </button>
        )}
        {onClose ? <IconButton icon={X} label="Close board" size="sm" onClick={onClose} /> : null}
      </div>
    </header>
    <Popover open={manage.open} anchor={manage.ref} onClose={manage.close} width={200} align="end" placement="bottom-start" label="Manage">
      <div className="pc-menu" role="menu">
        <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { manage.close(); setSelecting(true); setSelected([]); }}>
          <CheckSquare size={15} /><span>Select</span>
        </button>
        <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { manage.close(); setStarred(!starred); }}>
          <Star size={15} {...(starred ? { fill: 'currentColor' } : {})} /><span>{starred ? 'Show all' : 'Favorites only'}</span>
        </button>
        <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { manage.close(); setShowFailed(!showFailed); }}>
          <CircleAlert size={15} /><span>{showFailed ? 'Hide failed' : 'Show failed'}</span>
        </button>
      </div>
    </Popover>
    <Popover open={view.open} anchor={view.ref} onClose={view.close} width={300} label="View">
      <div className="sessions-view">
        <div className="sv-row"><span className="sv-label">Show</span>
          <Segmented size="sm" value={scope} onChange={setScope} options={[{ value: 'all', label: 'All sessions' }, { value: 'session', label: 'This session' }]} />
        </div>
        <div className="sv-row"><span className="sv-label">Type</span>
          <div className="sv-canvas">{KINDS.map((k) => {
            const KIcon = k.id === 'all' ? null : KIND_ICON[k.id];
            return <button key={k.id} type="button" className={`canvas-tab ${kind === k.id ? 'is-on' : ''}`} onClick={() => setKind(k.id)}>{KIcon ? <KIcon size={12} /> : null}{k.label}</button>;
          })}</div>
        </div>
        <div className="sv-row"><span className="sv-label">Layout</span>
          <Segmented size="sm" value={layout} onChange={setLayout} options={[{ value: 'grid', label: 'Grid' }, { value: 'list', label: 'List' }]} />
        </div>
        <div className="sv-row"><span className="sv-label">Sort</span>
          <Segmented size="sm" value={sort} onChange={setSort} options={[{ value: 'newest', label: 'Newest' }, { value: 'oldest', label: 'Oldest' }, { value: 'cost', label: 'Cost' }]} />
        </div>
        {layout === 'grid' ? <InlineSlider label="Tile size" value={tile} min={TILE_MIN} max={TILE_MAX} step={10} unit="px" onChange={(v) => setUi({ tileSize: v })} /> : null}
        <InlineToggle label="Favorites only" checked={starred} onChange={setStarred} />
        <InlineToggle label="Show failed" checked={showFailed} onChange={setShowFailed} />
        <Button size="sm" variant="ghost" disabled={!viewChanged} onClick={reset}>Clear filters</Button>
      </div>
    </Popover>

    <div className={`space-done ${doneOpen ? '' : 'is-folded'}`} aria-label="Done">
      {/* Studio with nothing done or running: just the one empty line (ADR 0024 M). */}
      {studioEmpty || studioFoldInHead ? null : <button type="button" className="space-sub space-fold" aria-expanded={doneOpen} onClick={() => setUserDone(!doneOpen)}>
        <ChevronDown size={12} className={doneOpen ? '' : 'is-closed'} />Done <span className="num">{rows.done.length}</span>
      </button>}
      {!doneOpen ? null : shown.length ? <div className={layout === 'list' ? 'space-list' : 'space-grid'} style={layout === 'list' ? undefined : { '--tile': `${tile}px` } as CSSProperties}>
        {shown.map((c) => c.type === 'text' ? <TextTile key={c.generationId} g={generations[c.generationId]} /> : <div key={c.assetId} className={layout === 'list' ? 'space-list-row attach-host' : 'attach-host'}><AssetTile assetId={c.assetId} asset={assets[c.assetId]} lightboxIds={doneAssets} selecting={selecting} selected={selected} setSelected={setSelected} showFavorite /><AgentAttachToggle assetId={c.assetId} />{!studio ? <ReuseButton g={generations[c.generationId]} /> : null}
          {layout === 'list' ? <ListInfo g={generations[c.generationId]} /> : null}</div>)}
      </div> : studioEmpty ? null : <p className="space-empty">{starred ? 'No favorites yet.' : empty}</p>}
      {mode === 'batch' && shown.length > 0 && shown.length < rows.done.length ? <button type="button" className="space-show-all" onClick={() => setUserDone(true)}>Show all {rows.done.length}</button> : null}
    </div>

    {showFailed || rows.failed.length > 0 ? <div className="space-failed" aria-label="Failed">
      <div className="space-sub">Failed</div>
      {rows.failed.length ? <div className="space-failed-row">{rows.failed.map((g) => {
        const interrupted = isReloadInterrupted(g);
        const freeRetry = isFreeGeneration(g) && !g.planId && !retriedIds.has(g.id);
        return <div key={g.id} className="space-fail" title={g.error}>
          <CircleAlert size={14} />
          <div className="space-fail-body">
            <span className="space-run-title">{generationTitle(g)}</span>
            <span className="faint">{interrupted ? 'Interrupted' : STATUS_LABEL[g.status]}</span>
          </div>
          {freeRetry ? <Button size="sm" variant="secondary" icon={RotateCw} onClick={() => void retryGeneration(g.id).catch((e) => { if (!isAbort(e)) toast((e as Error).message, 'error'); })}>Retry · Free</Button> : null}
        </div>;
      })}</div> : <p className="space-empty">Nothing failed.</p>}
    </div> : null}

    {studio && !rows.ongoing.length ? null : <div className={lowerClass}>
      <div className="space-ongoing" aria-label="Ongoing">
        <div className="space-sub">Ongoing</div>
        {rows.ongoing.length ? rows.ongoing.map((g) => studio ? <OngoingTiles key={g.id} g={g} layout={layout} selecting={selecting} selected={selected} setSelected={setSelected} /> : <OngoingRow key={g.id} g={g} />) : <p className="space-empty">Nothing running.</p>}
      </div>
      {studio ? null : <div className="space-actions" aria-label="Actions suggested">
        <div className="space-sub">Actions suggested</div>
        {ops.length && target ? <div className="space-ops">
          {ops.map((id) => <Chip key={id} icon={OP_ICONS[id]} active={chosen === id} aria-pressed={chosen === id} data-tip={OPS[id].description} onClick={() => choose(id)}>{QUICK_LABEL[id] ?? OPS[id].label}</Chip>)}
          {picked && chosen ? <IconButton icon={ArrowRight} label="Go" size="sm" className="space-go" onClick={() => void goWithAction(chosen, picked)} /> : null}
        </div> : <p className="space-empty">No {kind_ === 'model3d' ? '3D model' : kind_} yet: generate one to see its actions.</p>}
        {hint ? <p className="space-empty space-hint-note" role="status">Pick {nounOf(kind_)} from your generations first (use Select), then press → to use it here.</p> : null}
      </div>}
    </div>}
  </section>;
}

export function OngoingRow({ g }: { g: Generation }) {
  const Icon = KIND_ICON[g.kind];
  const eta = useEta(g);
  const p = g.progress == null ? null : Math.min(1, Math.max(0, g.progress > 1 ? g.progress / 100 : g.progress));
  return <div className="space-run">
    <Icon size={14} aria-hidden />
    <div className="space-run-body">
      <div className="space-run-title" title={generationTitle(g)}>{generationTitle(g)}</div>
      <div className="space-run-meta faint">{g.statusText || STATUS_LABEL[g.status]}{eta ? ` · ${eta}` : ''}</div>
      <div className="space-run-bar" role="progressbar" aria-valuenow={p == null ? undefined : Math.round(p * 100)}><span style={{ width: p == null ? '30%' : `${p * 100}%` }} className={p == null ? 'is-indeterminate' : ''} /></div>
    </div>
  </div>;
}

/** Studio's Ongoing: a running generation as tiles like Done's: arrived outputs as media, shimmer for the pending ones. */
/** List layout's text beside the thumbnail: prompt, model · time, status. */
function ListInfo({ g }: { g?: Generation }) {
  if (!g) return null;
  return <div className="space-list-body">
    <div className="space-run-title" title={g.prompt}>{g.prompt || generationTitle(g)}</div>
    <div className="space-run-meta faint">{g.modelName} · {new Date(g.createdAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })} · {STATUS_LABEL[g.status]}</div>
  </div>;
}

/** The detailed status of a running generation (phase, N/M, ETA, progress bar), shown on the board's pending tile. */
export function PendingStatus({ g }: { g: Generation }) {
  const eta = useEta(g);
  const total = g.op ? 1 : g.settings.count;
  const p = g.progress == null ? null : Math.min(1, Math.max(0, g.progress > 1 ? g.progress / 100 : g.progress));
  return <>
    <div className="studio-pending-text"><span className="studio-spinner" aria-hidden /><span className="studio-pending-label">{g.status === 'queued' ? 'Queued' : g.statusText ?? 'Creating'}</span><span className="faint">{g.assetIds.length}/{total}</span>{eta ? <span className="faint">{eta}</span> : null}</div>
    {p != null ? <div className="space-run-bar" role="progressbar" aria-valuenow={Math.round(p * 100)}><span style={{ width: `${p * 100}%` }} /></div> : null}
  </>;
}

function AssetTile({ assetId, asset, lightboxIds, selecting, selected, setSelected, showFavorite }: {
  assetId: string;
  asset: { kind?: import('../../engine/types').MediaKind; name?: string; favorite?: boolean } | undefined;
  lightboxIds: string[];
  selecting: boolean;
  selected: string[];
  setSelected: (fn: (s: string[]) => string[]) => void;
  showFavorite?: boolean;
}) {
  const isSelected = selected.includes(assetId);
  return <button type="button" className={`space-tile t-${asset?.kind ?? 'image'} ${isSelected ? 'is-selected' : ''}`} aria-label={asset?.name || 'Open asset'} aria-pressed={selecting ? isSelected : undefined}
    onClick={() => selecting
      ? setSelected((s) => (s.includes(assetId) ? s.filter((x) => x !== assetId) : [...s, assetId]))
      : setUi({ lightbox: { assetIds: lightboxIds, index: lightboxIds.indexOf(assetId) } })}>
    <KindBackdrop kind={asset?.kind} />
    <AssetMedia assetId={assetId} hoverPlay={false} autoPlay={false} draggable={false} />
    {showFavorite && asset?.favorite ? <Star size={12} fill="currentColor" className="space-tile-star" aria-label="Favorite" /> : null}
  </button>;
}

function OngoingTiles({ g, layout, selecting, selected, setSelected }: { g: Generation; layout: Layout; selecting: boolean; selected: string[]; setSelected: (fn: (s: string[]) => string[]) => void }) {
  const assets = useStore((s) => s.assets);
  const tile = useStore((s) => s.ui.tileSize) ?? TILE_DEFAULT;
  const slots = Math.max(0, (g.op ? 1 : g.settings.count) - g.assetIds.length);
  const arrived = (id: string) => <AssetTile assetId={id} asset={assets[id]} lightboxIds={g.assetIds} selecting={selecting} selected={selected} setSelected={setSelected} />;
  if (layout === 'list') return <div className="space-list" aria-label="Running generation">
    {g.assetIds.map((id) => <div key={id} className="space-list-row attach-host">{arrived(id)}<AgentAttachToggle assetId={id} /><ListInfo g={g} /></div>)}
    {Array.from({ length: slots }, (_, i) => <div key={`p${i}`} className="space-list-row"><div className="space-tile is-pending"><div className="shimmer" /><PendingStatus g={g} /></div><ListInfo g={g} /></div>)}
  </div>;
  return <div className="space-grid" style={{ '--tile': `${tile}px` } as CSSProperties} aria-label="Running generation">
    {g.assetIds.map((id) => <div key={id} className="attach-host">{arrived(id)}<AgentAttachToggle assetId={id} /></div>)}
    {Array.from({ length: slots }, (_, i) => <div key={`p${i}`} className="space-tile is-pending"><div className="shimmer" /><PendingStatus g={g} /></div>)}
  </div>;
}
