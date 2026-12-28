import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Folder,
  FolderInput,
  FolderOutput,
  Grid2x2,
  Image,
  Lock,
  Merge,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Shapes,
  Trash,
  Type,
  Unlock,
  Wrench,
} from '../ui/icons';
import type { DesignDoc, Layer, OpId } from '../../engine/types';
import { activeLayer, dropIndex } from '../../engine/design/doc';
import {
  addEmptyLayer,
  deleteLayers,
  duplicateLayer,
  mergeDown,
  moveLayer,
  patchLayer,
  rasterizeLayer,
  reorderLayer,
  setActiveLayer,
} from '../../engine/design/actions';
import { OPS } from '../../engine/ops';
import { BLEND_MODES } from '../../engine/design/render';
import { layerSelection, pickLayer, pickLayerRange, useLayerSelection } from '../../engine/design/selection';
import { ensureBuffers, rasterVersion, subscribeRaster } from '../../engine/design/raster';
import { groupLayers, groupLayersByPage, groupMembers, liveGroups, patchGroup, selectGroup, setGroupFlag, ungroup } from '../../engine/design/groups';
import { pagesOf } from '../../engine/design/pages';
import { fxTarget } from '../../engine/fx/plan';
import { hasEditableStrokes, paintModeOf } from '../../engine/design/paintMode';
import { toast } from '../../store/store';
import { IconButton, MenuItem } from '../ui/primitives';
import { MenuConfirm } from '../ui/PanelControls';
import { Popover, usePopover } from '../ui/Popover';
import { OpForm } from '../assets/OpForm';
import { InlineSelect, InlineSlider } from './InlineControls';
import { LayerObjects, LayerObjectsToggle } from './LayerObjects';
import { LayerUnreadable } from './LayerUnreadable';
import { FxEditorPopover, FxMenu, fxIcon } from './FxPanel';
import { RasterLimitControls } from './RasterLimitControls';
import { cancelRedraw, redrawWhenReleased } from './pointerGesture';
import { paintThumb, type SlicedPaint } from './thumbSlices';
import { OutlinePanel } from './OutlinePanel';
import { extractDocumentOutline } from '../../engine/design/richText';

const BLENDS: Layer['blend'][] = BLEND_MODES;

function LayerThumb({ doc, layer }: { doc: DesignDoc; layer: Layer }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const version = useSyncExternalStore(subscribeRaster, rasterVersion);
  useEffect(() => { void ensureBuffers([layer]); }, [layer]);
  const painting = useRef<SlicedPaint | null>(null);
  useEffect(() => () => { cancelRedraw(ref); painting.current?.cancel(); }, []);
  // During a drag the thumbnail waits for the release (pointerGesture.ts); a large layer then paints in slices.
  useEffect(() => redrawWhenReleased(ref, () => {
    if (!ref.current) return;
    painting.current?.cancel();
    painting.current = paintThumb(ref.current, layer, doc.width, doc.height);
  }), [doc.width, doc.height, layer, version]);
  return <canvas ref={ref} width={64} height={40} className="layer-thumb" aria-hidden="true" />;
}

function LayerName({ name, onRename }: { name: string; onRename: (n: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft != null) {
    return (
      <input
        autoFocus
        className="layer-name-edit"
        value={draft}
        aria-label="Layer name"
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value)}
        onClick={(e) => e.stopPropagation()}
        onBlur={() => { if (draft.trim() && draft.trim() !== name) onRename(draft.trim()); setDraft(null); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') setDraft(null);
          e.stopPropagation();
        }}
      />
    );
  }
  return <span className="layer-name" title="Double-click to rename" onDoubleClick={(e) => { e.stopPropagation(); setDraft(name); }}>{name}</span>;
}

function GroupRow({
  sessionId,
  doc,
  group,
  onSelect,
}: {
  sessionId: string;
  doc: DesignDoc;
  group: NonNullable<DesignDoc['groups']>[number];
  onSelect: () => void;
}) {
  const members = groupMembers(doc, group.id);
  const visible = members.some((l) => l.visible);
  const locked = members.every((l) => l.locked);
  return (
    <div className={`layer-row layer-group-row ${visible ? '' : 'is-hidden'} ${locked ? 'is-locked' : ''}`}>
      <IconButton
        className="layer-toggle"
        icon={group.collapsed ? ChevronRight : ChevronDown}
        label={group.collapsed ? 'Expand folder' : 'Collapse folder'}
        size="sm"
        onClick={() => patchGroup(sessionId, doc.id, group.id, { collapsed: !group.collapsed }, false)}
      />
      <button className="layer-select" onClick={onSelect} title="Click to select every layer in the folder">
        <Folder size={14} className="layer-group-icon" />
        <LayerName name={group.name} onRename={(name) => patchGroup(sessionId, doc.id, group.id, { name })} />
        <span className="faint num">{members.length}</span>
      </button>
      <IconButton
        className={`layer-toggle ${visible ? '' : 'is-on'}`}
        icon={visible ? Eye : EyeOff}
        label={`${visible ? 'Hide' : 'Show'} ${group.name}`}
        size="sm"
        onClick={() => setGroupFlag(sessionId, doc.id, group.id, 'visible', !visible)}
      />
      <IconButton
        className={`layer-toggle ${locked ? 'is-on' : ''}`}
        icon={locked ? Lock : Unlock}
        label={`${locked ? 'Unlock' : 'Lock'} ${group.name}`}
        size="sm"
        onClick={() => setGroupFlag(sessionId, doc.id, group.id, 'locked', !locked)}
      />
    </div>
  );
}

export function LayersModule({
  sessionId,
  doc,
  onOpenFx,
  onRestoreLayout,
}: {
  sessionId: string;
  doc: DesignDoc;
  onOpenFx: () => void;
  onRestoreLayout: () => void;
}) {
  const layer = activeLayer(doc);
  const pop = usePopover();
  const morePop = usePopover();
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [op, setOp] = useState<OpId | null>(null);
  const [fxEdit, setFxEdit] = useState<string | null>(null);
  useEffect(() => { setFxEdit(null); setOp(null); }, [doc.id]);
  const fxRow = useRef<HTMLElement | null>(null);
  const patch = (value: Partial<Layer>) => { if (layer && !layer.locked) patchLayer(sessionId, doc.id, layer.id, value); };
  const index = doc.layers.findIndex((l) => l.id === layer?.id);
  useLayerSelection((st) => st.byDoc[doc.id]);
  const picked = layerSelection(doc.id, doc.activeLayerId, doc.layers.map((l) => l.id));
  const groups = liveGroups(doc);
  const rows = useRef<Array<HTMLDivElement | null>>([]);
  const [drag, setDrag] = useState<{ id: string; from: number; y: number; active: boolean; slot: number; locked?: boolean } | null>(null);
  const lockedNote = (name: string) => toast(`"${name}" is locked. Unlock it to move it.`, 'error');

  const slotAt = (y: number) => {
    const els = rows.current.slice(0, doc.layers.length);
    const i = els.findIndex((el) => el && y < el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2);
    return i < 0 ? doc.layers.length : i;
  };
  const suppressClickRef = useRef(false);
  const endDrag = () => {
    if (drag?.active) {
      suppressClickRef.current = true;
      requestAnimationFrame(() => { suppressClickRef.current = false; });
      const to = dropIndex(doc.layers.length, drag.from, drag.slot);
      if (to != null) reorderLayer(sessionId, doc.id, drag.id, to);
    }
    setDrag(null);
  };

  const [viewTab, setViewTab] = useState<'layers' | 'outline'>('layers');
  const addPop = usePopover();
  const outlineCount = extractDocumentOutline(doc).length;

  const onTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next = viewTab === 'layers' ? 'outline' : 'layers';
    setViewTab(next);
    const tabs = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    tabs[next === 'layers' ? 0 : 1]?.focus();
  };

  return (
    <div className="layers-module-wrap">
      <div className="layers-view-tabs" role="tablist" aria-label="Layers or Outline" onKeyDown={onTabKeyDown}>
        <button type="button" role="tab" tabIndex={viewTab === 'layers' ? 0 : -1} aria-selected={viewTab === 'layers'} className={`layers-view-tab${viewTab === 'layers' ? ' is-active' : ''}`} onClick={() => setViewTab('layers')}>Layers</button>
        <button type="button" role="tab" tabIndex={viewTab === 'outline' ? 0 : -1} aria-selected={viewTab === 'outline'} className={`layers-view-tab${viewTab === 'outline' ? ' is-active' : ''}`} onClick={() => setViewTab('outline')}>
          Outline{outlineCount > 0 ? <span className="layers-view-count">{outlineCount}</span> : null}
        </button>
      </div>
      {viewTab === 'outline' ? <OutlinePanel sessionId={sessionId} doc={doc} /> : <>
      {layer && (
        <fieldset className="layer-appearance" disabled={layer.locked} aria-label="Selected layer appearance">
          <div className="prop-row">
            <InlineSlider label="Opacity" unit="%" scale={100} min={0} max={1} step={0.01} value={layer.opacity} onChange={(v) => patch({ opacity: v })} />
            <InlineSelect
              label="Blend"
              value={layer.blend}
              options={BLENDS.map((b) => ({ value: b, label: b.replace('-', ' ') }))}
              onChange={(blend) => patch({ blend })}
            />
          </div>
        </fieldset>
      )}
      {picked.length > 1 && (
        <div className="layers-picked-bar">
          <span className="layers-picked num">
            <span className="layers-picked-n">{picked.length} selected</span>
            <button type="button" onClick={() => pickLayer(doc.id, doc.activeLayerId ?? picked[picked.length - 1], false, picked)}>clear</button>
          </span>
        </div>
      )}
      <div className="layer-list">
        {[...doc.layers].reverse().map((l, d, shown) => {
          const Icon = l.type === 'fx' ? fxIcon(l.group) : l.type === 'raster' ? Image : l.type === 'text' ? Type : Shapes;
          const group = l.groupId ? groups.find((g) => g.id === l.groupId) : undefined;
          const header = group && shown.findIndex((x) => x.groupId === group.id) === d
            ? <GroupRow key={`g:${group.id}`} sessionId={sessionId} doc={doc} group={group} onSelect={() => { const top = selectGroup(doc, group.id); if (top) setActiveLayer(sessionId, doc.id, top); }} />
            : null;
          if (group?.collapsed) { rows.current[d] = null; return header; }
          return (
            <Fragment key={l.id}>
              {header}
              <div
                ref={(el) => { rows.current[d] = el; }}
                className={`layer-row ${group ? 'in-group' : ''} ${layer?.id === l.id ? 'is-active' : ''} ${l.visible ? '' : 'is-hidden'} ${l.locked ? 'is-locked' : ''} ${picked.length > 1 && picked.includes(l.id) ? 'is-picked' : ''} ${drag?.active && drag.id === l.id ? 'is-dragging' : ''} ${drag?.active && drag.slot === d ? 'drop-before' : ''} ${drag?.active && drag.slot === doc.layers.length && d === doc.layers.length - 1 ? 'drop-after' : ''}`}
                onPointerDown={(e) => { if (e.button !== 0 || (e.target as HTMLElement).closest('input, .layer-toggle')) return; setDrag({ id: l.id, from: d, y: e.clientY, active: false, slot: d, locked: l.locked }); }}
                onPointerMove={(e) => {
                  if (!drag || drag.id !== l.id) return;
                  if (!(e.buttons & 1)) { setDrag(null); return; }
                  if (!drag.active && Math.abs(e.clientY - drag.y) < 5) return;
                  if (drag.locked) { lockedNote(l.name); setDrag(null); return; }
                  if (!drag.active) { try { e.currentTarget.setPointerCapture(e.pointerId); } catch {} }
                  setDrag({ ...drag, active: true, slot: slotAt(e.clientY) });
                }}
                onPointerUp={endDrag}
                onPointerCancel={() => setDrag(null)}
                onLostPointerCapture={() => setDrag(null)}
                onDoubleClick={l.type === 'fx' ? (e) => { if ((e.target as HTMLElement).closest('input, .layer-name, .layer-toggle')) return; fxRow.current = e.currentTarget; setFxEdit(l.id); } : undefined}
              >
                <LayerObjectsToggle layer={l} />
                <button
                  className="layer-select"
                  aria-label={`Select ${l.name}`}
                  aria-pressed={layer?.id === l.id}
                  onClick={(e) => {
                    if (drag?.active || suppressClickRef.current) { suppressClickRef.current = false; return; }
                    if (e.shiftKey && !(e.ctrlKey || e.metaKey)) { pickLayerRange(doc.id, doc.activeLayerId, l.id, doc.layers.map((x) => x.id)); pop.close(); return; }
                    pickLayer(doc.id, l.id, e.ctrlKey || e.metaKey, picked);
                    setActiveLayer(sessionId, doc.id, l.id);
                    pop.close();
                    if (l.type === 'fx') onOpenFx();
                  }}
                  title="Ctrl-click to add or remove a layer · Shift-click to select range"
                >
                  <span className={`layer-thumb-wrap${l.type === 'fx' ? ' is-fx' : ''}`} title={l.type === 'fx' ? 'Double-click to edit' : undefined}>
                    {l.type === 'fx' ? <Icon size={16} /> : <LayerThumb doc={doc} layer={l} />}
                  </span>
                  {l.type === 'fx' && <span className="layer-fx-target" data-tip="What this FX layer acts on">→ {l.scope === 'layer' ? fxTarget(doc.layers, l.id)?.name ?? 'no layer under it' : 'everything below'}</span>}
                  {layer?.id !== l.id && (
                    <span className="layer-info">
                      <LayerName name={l.name} onRename={(name) => { if (!l.locked) patchLayer(sessionId, doc.id, l.id, { name }); }} />
                      <span className="layer-meta num">{Math.round((l.opacity ?? 1) * 100)}% · {(l.blend ?? 'normal').replace('-', ' ')}</span>
                    </span>
                  )}
                </button>
                {layer?.id === l.id && (
                  <span className="layer-info is-active">
                    <input
                      key={l.id + l.name}
                      className="layer-name-inline"
                      aria-label="Name"
                      defaultValue={l.name}
                      disabled={l.locked}
                      onBlur={(e) => { if (e.target.value.trim() && e.target.value !== l.name && !l.locked) patchLayer(sessionId, doc.id, l.id, { name: e.target.value.trim() }); }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                        if (e.key === 'Escape') { e.currentTarget.value = l.name; e.currentTarget.blur(); }
                        e.stopPropagation();
                      }}
                    />
                    <span className="layer-meta num">{Math.round((l.opacity ?? 1) * 100)}% · {(l.blend ?? 'normal').replace('-', ' ')}</span>
                  </span>
                )}
                <span className="layer-kind" data-tip={l.type === 'fx' ? `${l.group} layer` : `${l.type} layer`} aria-label={l.type === 'fx' ? `${l.group} layer` : `${l.type} layer`}><Icon size={13} /></span>
                <LayerUnreadable layer={l} />
                <IconButton className={`layer-toggle ${l.visible ? '' : 'is-on'}`} icon={l.visible ? Eye : EyeOff} label={`${l.visible ? 'Hide' : 'Show'} ${l.name}`} size="sm" onClick={() => patchLayer(sessionId, doc.id, l.id, { visible: !l.visible })} />
                <IconButton className={`layer-toggle ${l.locked ? 'is-on' : ''}`} icon={l.locked ? Lock : Unlock} label={`${l.locked ? 'Unlock' : 'Lock'} ${l.name}`} size="sm" onClick={() => patchLayer(sessionId, doc.id, l.id, { locked: !l.locked })} />
              </div>
              <LayerObjects sessionId={sessionId} doc={doc} layer={l} />
              {l.type === 'raster' && (paintModeOf(doc) === 'design' || hasEditableStrokes(l) || l.paintFlattened) && (
                <RasterLimitControls sessionId={sessionId} docId={doc.id} layer={l} />
              )}
            </Fragment>
          );
        })}
        {!doc.layers.length && <p className="empty-block">Add a layer, draw a shape, or drag an image here.</p>}
      </div>
      <div className="layer-actions" role="toolbar" aria-label="Layer actions">
        <div className="layer-actions-group">
          <button
            ref={addPop.ref}
            type="button"
            className={`layer-add-trigger${addPop.open ? ' is-open' : ''}`}
            aria-label="Add layer"
            aria-haspopup="menu"
            aria-expanded={addPop.open}
            onClick={addPop.toggle}
          >
            <Plus size={14} aria-hidden="true" />
            <span className="layer-add-label">Add</span>
            <ChevronDown size={12} className="layer-add-caret" aria-hidden="true" />
          </button>
          <Popover open={addPop.open} anchor={addPop.ref} onClose={addPop.close} placement="top-start" width={205} label="Add layer">
            <div className="menu" role="menu">
              <MenuItem icon={Image} label="Raster layer" detail="Pixels, paint & images" onClick={() => { addEmptyLayer(sessionId, doc.id, 'raster'); addPop.close(); }} />
              <MenuItem icon={Shapes} label="Vector layer" detail="Shapes & lineart" onClick={() => { addEmptyLayer(sessionId, doc.id, 'vector'); addPop.close(); }} />
              <MenuItem icon={Type} label="Text layer" detail="Headings, lists & rich text" onClick={() => { addEmptyLayer(sessionId, doc.id, 'text'); addPop.close(); }} />
            </div>
          </Popover>
          <FxMenu sessionId={sessionId} doc={doc} layer={layer} />
          {layer && (
            <>
              <span className="layer-actions-sep" aria-hidden="true" />
              <IconButton icon={Copy} label="Duplicate layer" size="sm" onClick={() => duplicateLayer(sessionId, doc.id, layer.id)} />
              {layer.type === 'raster' && (
                <IconButton ref={pop.ref} size="sm" icon={Wrench} label="Operations" className="layer-ops-btn" disabled={layer.locked} data-tip="Operations · relight, upscale, remove background…" onClick={() => { setOp(null); pop.toggle(); }} />
              )}
              <IconButton icon={ArrowUp} label="Move layer up" size="sm" disabled={index === doc.layers.length - 1} onClick={() => { if (layer.locked) lockedNote(layer.name); else moveLayer(sessionId, doc.id, layer.id, 1); }} />
              <IconButton icon={ArrowDown} label="Move layer down" size="sm" disabled={index === 0} onClick={() => { if (layer.locked) lockedNote(layer.name); else moveLayer(sessionId, doc.id, layer.id, -1); }} />
              <IconButton icon={Merge} label="Merge down (Ctrl+E)" size="sm" disabled={index === 0 || layer.locked} onClick={() => { void mergeDown(sessionId, doc.id, layer.id); }} />
              {layer.groupId && picked.every((id) => doc.layers.find((l) => l.id === id)?.groupId === layer.groupId) ? (
                <IconButton icon={FolderOutput} label="Ungroup layers" size="sm" onClick={() => ungroup(sessionId, doc.id, layer.groupId!)} />
              ) : (
                <IconButton
                  icon={FolderInput}
                  label={picked.length >= 2 ? 'Group layers (Ctrl+G)' : 'Group layers by page'}
                  size="sm"
                  disabled={picked.length < 2 && pagesOf(doc).length <= 1}
                  data-tip={picked.length >= 2 ? 'Group selected layers (Ctrl+G)' : 'Group all layers into folders by page'}
                  onClick={() => (picked.length >= 2 ? groupLayers(sessionId, doc.id, picked) : groupLayersByPage(sessionId, doc.id))}
                />
              )}
            </>
          )}
        </div>
        {layer && (
          <div className="layer-actions-end">
            <IconButton ref={morePop.ref} icon={MoreHorizontal} label="More layer actions" size="sm" aria-haspopup="menu" aria-expanded={morePop.open} data-tip="Rasterize, panel layout" onClick={morePop.toggle} />
            <IconButton icon={Trash} label={picked.length > 1 ? `Delete ${picked.length} layers` : 'Delete layer'} size="sm" tone="danger" disabled={picked.every((id) => doc.layers.find((l) => l.id === id)?.locked)} onClick={() => deleteLayers(sessionId, doc.id, picked)} />
          </div>
        )}
        {layer && (
          <Popover open={morePop.open} anchor={morePop.ref} onClose={() => { setConfirmRestore(false); morePop.close(); }} placement="top-start" align="end" width={230} label="More layer actions">
              <div className="menu" role="menu">
                {confirmRestore ? (
                  <MenuConfirm
                    text="Restore default panel layout? Your custom module order, rail order, side, and floating dialogs will be reset."
                    action="Restore"
                    onCancel={() => setConfirmRestore(false)}
                    onConfirm={() => { setConfirmRestore(false); onRestoreLayout(); morePop.close(); }}
                  />
                ) : (
                  <>
                    <MenuItem icon={Merge} label="Merge down" right={<span className="kbd">Ctrl+E</span>} detail="This layer and the one under it become one raster layer" disabled={index === 0 || layer.locked} onClick={() => { void mergeDown(sessionId, doc.id, layer.id); morePop.close(); }} />
                    {layer.type !== 'raster' && layer.type !== 'fx' && <MenuItem icon={Grid2x2} label="Rasterize layer" detail="Turn it into pixels you can paint on" disabled={layer.locked} onClick={() => { void rasterizeLayer(sessionId, doc.id, layer.id); morePop.close(); }} />}
                    {layer.groupId && picked.every((id) => doc.layers.find((l) => l.id === id)?.groupId === layer.groupId)
                      ? <MenuItem icon={FolderOutput} label="Ungroup this folder" onClick={() => { ungroup(sessionId, doc.id, layer.groupId!); morePop.close(); }} />
                      : <MenuItem icon={FolderInput} label="Group layers" right={<span className="kbd">Ctrl+G</span>} disabled={picked.length < 2} onClick={() => { groupLayers(sessionId, doc.id, picked); morePop.close(); }} />}
                    {pagesOf(doc).length > 1 && (
                      <MenuItem
                        icon={FolderInput}
                        label="Group layers by page"
                        detail="Create one folder per page"
                        onClick={() => { groupLayersByPage(sessionId, doc.id); morePop.close(); }}
                      />
                    )}
                    <MenuItem icon={RotateCcw} label="Restore panel layout" detail={`Width, modules & rail · page ${doc.width} × ${doc.height}`} onClick={() => setConfirmRestore(true)} />
                  </>
                )}
              </div>
          </Popover>
        )}
      </div>
      {layer && (
        <Popover open={pop.open && layer.type === 'raster' && !layer.locked} anchor={pop.ref} onClose={pop.close} label="Layer operations" width={320}>
          {op ? <OpForm key={`${layer.id}:${op}`} op={op} target={{ kind: 'layer', sessionId, docId: doc.id, layerId: layer.id }} onClose={pop.close} onBack={() => setOp(null)} /> : Object.values(OPS).filter((o) => o.input === 'image' && o.output === 'image' && o.id !== 'fx').map((o) => <MenuItem key={o.id} label={o.label} tip={o.description} onClick={() => setOp(o.id)} />)}
        </Popover>
      )}
      {(() => { const f = doc.layers.find((l) => l.id === fxEdit); return f?.type === 'fx' ? <FxEditorPopover sessionId={sessionId} doc={doc} layer={f} anchor={fxRow} onClose={() => setFxEdit(null)} /> : null; })()}
      </>}
    </div>
  );
}
