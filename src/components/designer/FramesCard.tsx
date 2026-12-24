import { useState } from 'react';
import type { DesignDoc, LayoutGrid } from '../../engine/types';
import { DOC_PRESETS, presetSizeIn } from '../../engine/design/doc';
import { resizeCanvas } from '../../engine/design/canvasSize';
import { activePageOf } from '../../engine/design/pages';
import { mutateDoc } from '../../engine/design/actions';
import { addLayoutGrid, DEFAULT_LAYOUT_GRID_COLOR, layoutGridBands, removeLayoutGrid, updateLayoutGrid } from '../../engine/design/layoutGrid';
import { guidesLocked, guideCount } from '../../engine/design/guides';
import { guideSetsOf, applyGuideSet, removeGuideSet, saveGuideSet } from '../../engine/design/guideTemplates';
import { gridSetsOf, applyGridSet, removeGridSet, saveGridSet } from '../../engine/design/gridTemplates';
import { applyLayoutSet, applyLayoutSlots, clearLayoutSlots, LAYOUT_PRESETS, layoutSetsOf, removeLayoutSet, saveLayoutSet, sliceGridToLayout, sliceGuidesToLayout, type LayoutSlot } from '../../engine/design/layoutTemplates';
import { newDocFromTemplate, saveDocAsTemplate, templatesOf } from '../../engine/libraryTemplate';
import { deleteItem } from '../../engine/libraryVersions';
import { toast, useStore } from '../../store/store';
import { Button, IconButton, Segmented } from '../ui/primitives';
import { Eye, EyeOff, Trash2 } from '../ui/icons';
import { TemplateMenuThumb } from '../gallery/EntryThumb';
import { CanvasSize } from './CanvasSize';
import { GuidesCard } from './GuidesCard';
import { InlineSlider } from './InlineControls';
import './FramesCard.css';

export type FramesTab = 'sizes' | 'layouts' | 'grids' | 'guides' | 'library';
type SaveCategory = 'document' | 'layout' | 'grid' | 'guides';

type GridSpec = Omit<LayoutGrid, 'id'>;
const GRID_PRESETS: Array<{ id: string; label: string; sub: string; specs: GridSpec[] }> = [
  { id: '2col', label: '2 Cols', sub: '2 columns', specs: [{ kind: 'columns', count: 2, gutter: 24, margin: 48, color: DEFAULT_LAYOUT_GRID_COLOR }] },
  { id: '3col', label: '3 Cols', sub: '3 columns', specs: [{ kind: 'columns', count: 3, gutter: 24, margin: 48, color: DEFAULT_LAYOUT_GRID_COLOR }] },
  { id: '4col', label: '4 Cols', sub: '4 columns', specs: [{ kind: 'columns', count: 4, gutter: 20, margin: 48, color: DEFAULT_LAYOUT_GRID_COLOR }] },
  { id: '12col', label: '12 Cols', sub: '12 columns', specs: [{ kind: 'columns', count: 12, gutter: 16, margin: 64, color: DEFAULT_LAYOUT_GRID_COLOR }] },
  { id: '2x2', label: '2×2', sub: 'Modular', specs: [{ kind: 'columns', count: 2, gutter: 24, margin: 48, color: DEFAULT_LAYOUT_GRID_COLOR }, { kind: 'rows', count: 2, gutter: 24, margin: 48, color: DEFAULT_LAYOUT_GRID_COLOR }] },
  { id: '3x3', label: '3×3', sub: 'Modular', specs: [{ kind: 'columns', count: 3, gutter: 24, margin: 48, color: DEFAULT_LAYOUT_GRID_COLOR }, { kind: 'rows', count: 3, gutter: 24, margin: 48, color: DEFAULT_LAYOUT_GRID_COLOR }] },
  { id: '3row', label: '3 Rows', sub: '3 rows', specs: [{ kind: 'rows', count: 3, gutter: 24, margin: 48, color: DEFAULT_LAYOUT_GRID_COLOR }] },
  { id: 'sidebar', label: 'Sidebar', sub: '3 col + row', specs: [{ kind: 'columns', count: 3, gutter: 16, margin: 32, color: DEFAULT_LAYOUT_GRID_COLOR }, { kind: 'rows', count: 2, gutter: 16, margin: 32, color: DEFAULT_LAYOUT_GRID_COLOR }] },
  { id: 'none', label: 'None', sub: 'Clear grids', specs: [] },
];

type GuidePreset = { id: string; label: string; sub: string; build: (w: number, h: number) => { x: number[]; y: number[] } };
const GUIDE_PRESETS: GuidePreset[] = [
  { id: 'center', label: 'Center', sub: 'Crosshair', build: (w, h) => ({ x: [w / 2], y: [h / 2] }) },
  { id: 'thirds', label: 'Thirds', sub: 'Rule of 3rds', build: (w, h) => ({ x: [w / 3, (w * 2) / 3], y: [h / 3, (h * 2) / 3] }) },
  { id: '4x4', label: '4×4', sub: 'Quarters', build: (w, h) => ({ x: [w / 4, w / 2, (w * 3) / 4], y: [h / 4, h / 2, (h * 3) / 4] }) },
  { id: 'margins', label: 'Margins', sub: '8% inset', build: (w, h) => ({ x: [w * 0.08, w * 0.92], y: [h * 0.08, h * 0.92] }) },
  { id: 'safe', label: 'Safe area', sub: '12% inset', build: (w, h) => ({ x: [w * 0.12, w * 0.88], y: [h * 0.12, h * 0.88] }) },
  { id: 'none', label: 'None', sub: 'Clear guides', build: () => ({ x: [], y: [] }) },
];

function SizeThumb({ w, h }: { w: number; h: number }) {
  const maxW = 36, maxH = 26;
  const k = Math.min(maxW / Math.max(1, w), maxH / Math.max(1, h));
  const rw = Math.max(6, w * k), rh = Math.max(6, h * k);
  return (
    <svg viewBox="0 0 48 36" aria-hidden="true">
      <rect className="frames-size-rect" x={(48 - rw) / 2} y={(36 - rh) / 2} width={rw} height={rh} rx={3} />
    </svg>
  );
}

function GridThumb({ specs }: { specs: GridSpec[] }) {
  const frame = { x: 6, y: 4, width: 36, height: 28 };
  const bands = specs.flatMap((s) => layoutGridBands({ id: 'p', kind: s.kind, count: s.count, gutter: Math.max(1, s.gutter / 24), margin: Math.max(1, s.margin / 24), color: s.color }, frame));
  return (
    <svg viewBox="0 0 48 36" aria-hidden="true">
      <rect className="frames-frame-rect" x={frame.x} y={frame.y} width={frame.width} height={frame.height} rx={3} />
      {bands.map((b, i) => <rect key={i} className="frames-grid-band" x={b.x} y={b.y} width={b.w} height={b.h} rx={1} />)}
    </svg>
  );
}

function GuideThumb({ preset }: { preset: GuidePreset }) {
  const w = 36, h = 28, ox = 6, oy = 4;
  const g = preset.build(w, h);
  return (
    <svg viewBox="0 0 48 36" aria-hidden="true">
      <rect className="frames-frame-rect" x={ox} y={oy} width={w} height={h} rx={3} />
      {g.x.map((x, i) => <line key={`x${i}`} className="frames-guide-line" x1={ox + x} y1={oy} x2={ox + x} y2={oy + h} />)}
      {g.y.map((y, i) => <line key={`y${i}`} className="frames-guide-line" x1={ox} y1={oy + y} x2={ox + w} y2={oy + y} />)}
    </svg>
  );
}

function LayoutThumb({ slots }: { slots: readonly LayoutSlot[] }) {
  const ox = 5, oy = 3, W = 38, H = 30, g = 1.8;
  return (
    <svg viewBox="0 0 48 36" aria-hidden="true">
      {slots.map((s, i) => {
        const x = ox + (s.x > 0 ? s.x * W + g / 2 : 0);
        const x2 = ox + (s.x + s.w < 1 ? (s.x + s.w) * W - g / 2 : W);
        const y = oy + (s.y > 0 ? s.y * H + g / 2 : 0);
        const y2 = oy + (s.y + s.h < 1 ? (s.y + s.h) * H - g / 2 : H);
        const w = Math.max(4, x2 - x), h = Math.max(4, y2 - y);
        const cx = x + w / 2, cy = y + h / 2;
        return (
          <g key={i}>
            <rect className="frames-layout-cell" x={x} y={y} width={w} height={h} rx={2} />
            {w >= 7 && h >= 6 && (
              <path className="frames-layout-hill" d={`M${cx - 3.2},${cy + 2} L${cx - 1},${cy - 0.8} L${cx + 0.6},${cy + 0.8} L${cx + 2},${cy - 0.2} L${cx + 3.4},${cy + 2} Z`} />
            )}
          </g>
        );
      })}
    </svg>
  );
}

function sameSpecs(current: LayoutGrid[] | undefined, specs: GridSpec[]): boolean {
  const cur = current ?? [];
  if (cur.length !== specs.length) return false;
  return specs.every((s, i) => cur[i].kind === s.kind && cur[i].count === s.count);
}

export function FramesCard({ sessionId, doc, initialTab = 'sizes', onClose }: { sessionId: string; doc: DesignDoc; initialTab?: FramesTab; onClose?: () => void }) {
  const [tab, setTab] = useState<FramesTab>(initialTab);
  const [saving, setSaving] = useState(false);
  const defaultSaveCat = (t: FramesTab): SaveCategory => (t === 'guides' ? 'guides' : t === 'grids' ? 'grid' : t === 'layouts' ? 'layout' : 'document');
  const [saveCat, setSaveCat] = useState<SaveCategory>(defaultSaveCat(initialTab));
  const [saveName, setSaveName] = useState(doc.name);
  const [spacingPx, setSpacingPx] = useState(12);
  const [activeLayoutId, setActiveLayoutId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const library = useStore((s) => s.library);
  const ap = activePageOf(doc);

  const templates = templatesOf(library);
  const savedLayouts = layoutSetsOf(library);
  const savedGrids = gridSetsOf(library);
  const savedGuides = guideSetsOf(library);

  const openSave = () => {
    setSaveCat(defaultSaveCat(tab));
    setSaveName(doc.name);
    setSaving(true);
  };

  const applyPresetSize = (w: number, h: number) => {
    const err = resizeCanvas(sessionId, doc.id, w, h, 'middle-center');
    if (err) toast(err, 'error');
  };

  const applyGridPreset = (specs: GridSpec[]) => {
    mutateDoc(sessionId, doc.id, (d) => {
      let next: DesignDoc = { ...d, layoutGrids: undefined };
      for (const spec of specs) next = addLayoutGrid(next, spec).doc;
      return next;
    });
  };

  const applyGuidePreset = (preset: GuidePreset) => {
    if (guidesLocked()) { toast('Guides are locked.', 'info'); return; }
    const g = preset.build(ap.width, ap.height);
    mutateDoc(sessionId, doc.id, (d) => ({ ...d, guides: { x: g.x, y: g.y, ...(d.guides?.color ? { color: d.guides.color } : {}) } }));
  };

  const submitSave = async () => {
    const name = saveName.trim();
    if (!name) { toast('Enter a name first.', 'error'); return; }
    setBusy(true);
    try {
      if (saveCat === 'layout') {
        const ok = await saveLayoutSet(sessionId, doc, name);
        toast(ok ? `Saved layout "${name}"` : 'Add a layout or placeholder slot first.', ok ? 'info' : 'error');
        if (ok) setSaving(false);
      } else if (saveCat === 'grid') {
        const ok = await saveGridSet(sessionId, doc, name);
        toast(ok ? `Saved grid "${name}"` : 'Add a layout grid or document grid first.', ok ? 'info' : 'error');
        if (ok) setSaving(false);
      } else if (saveCat === 'guides') {
        const ok = await saveGuideSet(sessionId, doc, name);
        toast(ok ? `Saved guides "${name}"` : 'Add at least one guide first.', ok ? 'info' : 'error');
        if (ok) setSaving(false);
      } else {
        await saveDocAsTemplate(sessionId, doc.id, name);
        toast(`Saved template "${name}"`, 'info');
        setSaving(false);
      }
    } finally {
      setBusy(false);
    }
  };

  const renderSavedTile = (
    item: (typeof templates)[number],
    sub: string,
    guidesThumb: boolean,
    onApply: () => void,
    onDelete: () => Promise<void>,
  ) => (
    <div key={item.id} className="frames-tile-wrap">
      <button type="button" className="frames-tile" onClick={onApply}>
        <span className="frames-preview"><TemplateMenuThumb item={item} guides={guidesThumb} /></span>
        <span className="frames-tile-label">{item.name}</span>
        <span className="frames-tile-sub">{sub}</span>
      </button>
      {confirmDeleteId !== item.id ? (
        <IconButton icon={Trash2} label={`Delete ${item.name}`} size="sm" className="frames-tile-del" onClick={() => setConfirmDeleteId(item.id)} />
      ) : (
        <div className="frames-tile-confirm" role="group" aria-label={`Confirm delete ${item.name}`}>
          <button type="button" className="frames-tile-confirm-yes" onClick={() => { setConfirmDeleteId(null); void onDelete(); }}>Delete</button>
          <button type="button" className="frames-tile-confirm-no" onClick={() => setConfirmDeleteId(null)}>Cancel</button>
        </div>
      )}
    </div>
  );

  return (
    <div className="frames-card" aria-label="Frames">
      <div className="frames-tabs">
        <Segmented
          size="sm"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'sizes', label: 'Sizes' },
            { value: 'layouts', label: 'Layouts' },
            { value: 'grids', label: 'Grids' },
            { value: 'guides', label: 'Guides' },
            { value: 'library', label: 'Library' },
          ]}
        />
      </div>

      {tab === 'sizes' && <>
        <div className="frames-grid">
          {DOC_PRESETS.map((p) => ({ ...p, ...presetSizeIn(doc, p) })).map((p) => (
            <button key={p.id} type="button" className={`frames-tile${ap.width === p.width && ap.height === p.height ? ' is-active' : ''}`} onClick={() => applyPresetSize(p.width, p.height)}>
              <span className="frames-preview"><SizeThumb w={p.width} h={p.height} /></span>
              <span className="frames-tile-label">{p.label}</span>
              <span className="frames-tile-sub num">{p.width}×{p.height}</span>
            </button>
          ))}
        </div>
        {guideCount(doc) > 0 && (
          <div className="frames-context-actions">
            <Button variant="secondary" size="sm" onClick={() => { if (sliceGuidesToLayout(sessionId, doc.id)) { setActiveLayoutId(null); setTab('layouts'); } else toast('Add an inner guide first.', 'info'); }}>Slice to layout</Button>
            <Button variant="secondary" size="sm" onClick={() => { if (sliceGuidesToLayout(sessionId, doc.id)) { setActiveLayoutId(null); setTab('layouts'); setSaveCat('layout'); setSaveName(doc.name); setSaving(true); } else toast('Add an inner guide first.', 'info'); }}>Save as layout…</Button>
          </div>
        )}
        <details className="frames-details">
          <summary>Custom size…</summary>
          <CanvasSize sessionId={sessionId} doc={doc} inline />
        </details>
      </>}

      {tab === 'layouts' && <>
        <div className="frames-spacing-row">
          <InlineSlider
            label="Spacing"
            value={spacingPx}
            min={0}
            max={40}
            step={2}
            unit="px"
            onChange={(next) => {
              setSpacingPx(next);
              const preset = LAYOUT_PRESETS.find((p) => p.id === activeLayoutId);
              if (preset) applyLayoutSlots(sessionId, doc.id, preset.slots, next, 0);
            }}
          />
          <Button variant="ghost" size="sm" onClick={() => { setActiveLayoutId(null); clearLayoutSlots(sessionId, doc.id); }}>Clear</Button>
        </div>
        <div className="frames-grid">
          {LAYOUT_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`frames-tile${activeLayoutId === p.id ? ' is-active' : ''}`}
              onClick={() => { setActiveLayoutId(p.id); applyLayoutSlots(sessionId, doc.id, p.slots, spacingPx, 0); }}
            >
              <span className="frames-preview"><LayoutThumb slots={p.slots} /></span>
              <span className="frames-tile-label">{p.label}</span>
              <span className="frames-tile-sub">{p.slots.length} {p.slots.length === 1 ? 'slot' : 'slots'}</span>
            </button>
          ))}
        </div>
        {savedLayouts.length > 0 && <>
          <div className="frames-section-label">Saved in Library</div>
          <div className="frames-grid">
            {savedLayouts.map((s) => renderSavedTile(s, 'Saved layout', false, () => { setActiveLayoutId(null); void applyLayoutSet(sessionId, doc.id, s.id, spacingPx); }, () => removeLayoutSet(s.id)))}
          </div>
        </>}
      </>}

      {tab === 'grids' && <>
        <div className="frames-grid">
          {GRID_PRESETS.map((g) => (
            <button key={g.id} type="button" className={`frames-tile${sameSpecs(doc.layoutGrids, g.specs) ? ' is-active' : ''}`} onClick={() => applyGridPreset(g.specs)}>
              <span className="frames-preview"><GridThumb specs={g.specs} /></span>
              <span className="frames-tile-label">{g.label}</span>
              <span className="frames-tile-sub">{g.sub}</span>
            </button>
          ))}
        </div>
        {savedGrids.length > 0 && <>
          <div className="frames-section-label">Saved in Library</div>
          <div className="frames-grid">
            {savedGrids.map((s) => renderSavedTile(s, 'Saved grid', false, () => void applyGridSet(sessionId, doc.id, s.id), () => removeGridSet(s.id)))}
          </div>
        </>}
        {doc.layoutGrids && doc.layoutGrids.length > 0 && <>
          <div className="frames-section-label">Active</div>
          <div className="frames-active-list">
            {doc.layoutGrids.map((lg) => (
              <div key={lg.id} className="frames-active-row">
                <span className="frames-active-row-name">{lg.count} {lg.kind}</span>
                <IconButton icon={lg.visible === false ? EyeOff : Eye} label={lg.visible === false ? 'Show grid' : 'Hide grid'} size="sm" onClick={() => mutateDoc(sessionId, doc.id, (d) => updateLayoutGrid(d, lg.id, { visible: lg.visible === false }))} />
                <IconButton icon={Trash2} label="Remove grid" size="sm" onClick={() => mutateDoc(sessionId, doc.id, (d) => removeLayoutGrid(d, lg.id))} />
              </div>
            ))}
          </div>
          <div className="frames-context-actions">
            <Button variant="secondary" size="sm" onClick={() => { if (sliceGridToLayout(sessionId, doc.id)) { setActiveLayoutId(null); setTab('layouts'); } else toast('Show at least one layout grid first.', 'info'); }}>Convert to layout</Button>
            <Button variant="secondary" size="sm" onClick={() => { if (sliceGridToLayout(sessionId, doc.id)) { setActiveLayoutId(null); setTab('layouts'); setSaveCat('layout'); setSaveName(doc.name); setSaving(true); } else toast('Show at least one layout grid first.', 'info'); }}>Save as layout…</Button>
          </div>
        </>}
      </>}

      {tab === 'guides' && <>
        <div className="frames-grid">
          {GUIDE_PRESETS.map((g) => (
            <button key={g.id} type="button" className="frames-tile" onClick={() => applyGuidePreset(g)}>
              <span className="frames-preview"><GuideThumb preset={g} /></span>
              <span className="frames-tile-label">{g.label}</span>
              <span className="frames-tile-sub">{g.sub}</span>
            </button>
          ))}
        </div>
        {savedGuides.length > 0 && <>
          <div className="frames-section-label">Saved in Library</div>
          <div className="frames-grid">
            {savedGuides.map((s) => renderSavedTile(s, 'Saved guides', true, () => void applyGuideSet(sessionId, doc.id, s.id), () => removeGuideSet(s.id)))}
          </div>
        </>}
        {guideCount(doc) > 0 && (
          <div className="frames-context-actions">
            <Button variant="secondary" size="sm" onClick={() => { if (sliceGuidesToLayout(sessionId, doc.id)) { setActiveLayoutId(null); setTab('layouts'); } else toast('Add an inner guide first.', 'info'); }}>Slice to layout</Button>
            <Button variant="secondary" size="sm" onClick={() => { if (sliceGuidesToLayout(sessionId, doc.id)) { setActiveLayoutId(null); setTab('layouts'); setSaveCat('layout'); setSaveName(doc.name); setSaving(true); } else toast('Add an inner guide first.', 'info'); }}>Save as layout…</Button>
          </div>
        )}
        <details className="frames-details">
          <summary>All guides &amp; rulers…</summary>
          <GuidesCard sessionId={sessionId} doc={doc} />
        </details>
      </>}

      {tab === 'library' && (templates.length > 0 ? (
        <div className="frames-grid">
          {templates.map((t) => renderSavedTile(t, 'Template', false, () => { void newDocFromTemplate(sessionId, t.id); onClose?.(); }, () => deleteItem(t.id)))}
        </div>
      ) : (
        <div className="frames-empty">No saved templates yet. Use Save as template… below to save this document.</div>
      ))}

      <div className="frames-save-bar">
        {!saving ? (
          <button type="button" className="frames-save-trigger" onClick={openSave}>Save as template…</button>
        ) : (
          <div className="frames-save-form">
            <Segmented size="sm" value={saveCat} onChange={setSaveCat} options={[{ value: 'document', label: 'Document' }, { value: 'layout', label: 'Layout' }, { value: 'grid', label: 'Grid' }, { value: 'guides', label: 'Guides' }]} />
            <div className="frames-save-row">
              <input type="text" value={saveName} aria-label="Template name" placeholder="Template name" onChange={(e) => setSaveName(e.target.value)} />
              <Button variant="primary" size="sm" disabled={busy || !saveName.trim()} onClick={() => void submitSave()}>Save</Button>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => setSaving(false)}>Cancel</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
