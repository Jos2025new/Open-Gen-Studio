import { useEffect, useState, useSyncExternalStore } from 'react';
import { Frame } from '../ui/icons';
import type { DesignDoc } from '../../engine/types';
import { ANCHORS, MAX_SIDE, measureTrimBox, resizeCanvas, trimRasterKey, trimToContent, type Anchor, type TrimMeasurement } from '../../engine/design/canvasSize';
import { FORMAT_PRESETS, PAGE_UNITS, DEFAULT_DPI, orientationOf, presetPx, pxToUnit, unitToPx, type Orientation, type PageUnit } from '../../engine/design/pageUnits';
import { getDoc, mutateDoc } from '../../engine/design/actions';
import { activePageOf, hasMultiplePages } from '../../engine/design/pages';
import { setPageBackgroundAction } from '../../engine/design/pageOps';
import { rasterVersion, subscribeRaster } from '../../engine/design/raster';
import { setUi, toast, useStore } from '../../store/store';
import { Button, IconButton, Segmented } from '../ui/primitives';
import { TokenModeField } from './TokenFields';
import { tokenOf, tokenPatch } from '../../engine/design/tokenBind';
import type { TokenRef } from '../../engine/libraryTypes';
import { InlineColor, InlineSelect } from './InlineControls';
import { TransparentSwatch } from './DocBackgroundChoice';
import { Popover, usePopover } from '../ui/Popover';

const WORKSPACE_PRESETS: Array<{ label: string; color: string | null; swatch: string }> = [
  { label: 'Theme default', color: null, swatch: 'var(--bg-canvas)' },
  { label: 'Dark', color: '#18181b', swatch: '#18181b' },
  { label: 'Slate', color: '#32343a', swatch: '#32343a' },
  { label: 'Mid gray', color: '#6b7280', swatch: '#6b7280' },
  { label: 'Light', color: '#e5e5e7', swatch: '#e5e5e7' },
];

/** Page size: width and height with an anchor (where the current page stays), or trim to what is drawn. `inline` shows the form without the popover (the toolbox card). */
export function CanvasSize({ sessionId, doc, inline = false }: { sessionId: string; doc: DesignDoc; inline?: boolean }) {
  const pop = usePopover();
  const stageBg = useStore((s) => s.ui.stageBg ?? null);
  const ap = activePageOf(doc);
  const multi = hasMultiplePages(doc);
  const [w, setW] = useState(ap.width);
  const [h, setH] = useState(ap.height);
  const [lock, setLock] = useState(false);
  const [anchor, setAnchor] = useState<Anchor>('middle-center');
  const unit = useStore((s) => s.ui.pageUnit ?? 'px'), dpi = useStore((s) => s.ui.pageDpi ?? DEFAULT_DPI);
  const setUnit = (v: PageUnit) => setUi({ pageUnit: v });
  const [bgEdit, setBgEdit] = useState<{ background: string | null; backgroundToken?: TokenRef } | null>(null);
  const curBg = multi ? ap.background : doc.background;
  const transparentOn = bgEdit ? bgEdit.background === null : !curBg;
  const bg = bgEdit?.background ?? curBg ?? '#ffffff';
  const [ratio, setRatio] = useState(ap.height ? ap.width / ap.height : 1);
  const dp = Math.max(1, dpi || DEFAULT_DPI);
  /** The preset whose size (either orientation) is the current one at this DPI; otherwise Custom. */
  const presetAt = (pw: number, ph: number, d: number) => FORMAT_PRESETS.find((f) => { const px = presetPx(f, d); return (px.w === pw && px.h === ph) || (px.w === ph && px.h === pw); });
  const preset = presetAt(w, h, dp)?.id ?? 'custom';
  /** A paper preset keeps its size in mm: a new DPI recalculates its px, same orientation; other sizes keep their px. */
  const setDpi = (v: number) => {
    const active = FORMAT_PRESETS.find((f) => f.id === preset);
    if (active?.mm) {
      const px = presetPx(active, Math.max(1, v || DEFAULT_DPI));
      const land = orientationOf(w, h) === 'landscape';
      const nw = land ? px.h : px.w, nh = land ? px.w : px.h;
      setW(nw); setH(nh); setRatio(nw / nh);
    }
    setUi({ pageDpi: v });
  };
  const rv = useSyncExternalStore(subscribeRaster, rasterVersion);
  const [trimPreview, setTrimPreview] = useState<{ doc: DesignDoc; rasterKey: string; box: Extract<TrimMeasurement, { ok: true }> } | null>(null);
  const step = unit === 'px' ? 1 : unit === 'in' ? 0.01 : 0.1;
  const open = () => { setW(ap.width); setH(ap.height); setRatio(ap.height ? ap.width / ap.height : 1); setBgEdit(null); setTrimPreview(null); pop.toggle(); };
  const done = (err: string | null) => { if (err) toast(err, 'error'); else pop.close(); };
  useEffect(() => { if (inline) { setW(ap.width); setH(ap.height); setRatio(ap.height ? ap.width / ap.height : 1); } }, [inline, ap.id, ap.width, ap.height]);
  useEffect(() => { setTrimPreview(null); }, [doc.id, ap.id, ap.width, ap.height, doc.updatedAt, doc.layers, rv]);
  useEffect(() => { setBgEdit(null); }, [doc.id, ap.id, curBg, doc.backgroundToken]);
  const requestTrim = () => {
    const m = measureTrimBox(doc);
    if (!m.ok) { toast(m.error, 'error'); return; }
    if (!m.changed) { toast('Page already fits the visible content.', 'info'); return; }
    setTrimPreview({ doc, rasterKey: trimRasterKey(doc), box: m });
  };
  const confirmTrim = () => {
    const target = trimPreview;
    setTrimPreview(null);
    const err = trimToContent(sessionId, doc.id, target ?? undefined);
    if (err) { toast(err, 'error'); return; }
    const updated = getDoc(sessionId, doc.id);
    const tw = updated?.width ?? target?.box.width ?? doc.width;
    const th = updated?.height ?? target?.box.height ?? doc.height;
    toast(`Trimmed to ${tw}×${th} px · Ctrl+Z to undo`, 'info');
    pop.close();
  };
  const setWidth = (v: number) => { setW(v); if (lock) setH(Math.round(v / ratio)); };
  const setHeight = (v: number) => { setH(v); if (lock) setW(Math.round(v * ratio)); };
  const pickPreset = (id: string) => {
    const p = FORMAT_PRESETS.find((f) => f.id === id);
    if (!p) return;
    const px = presetPx(p, dp);
    // Match the page's orientation by comparing the preset's own W and H (HD/4K are landscape, Story is portrait); a square page takes the preset as is.
    const swap = w !== h && orientationOf(px.w, px.h) !== orientationOf(w, h);
    const nw = swap ? px.h : px.w, nh = swap ? px.w : px.h;
    setW(nw); setH(nh); setRatio(nw / nh);
  };
  const orient = (o: Orientation) => { if (o !== orientationOf(w, h)) { setW(h); setH(w); setRatio(h / w); } };
  const apply = () => {
    const err = resizeCanvas(sessionId, doc.id, w, h, anchor);
    if (!err && bgEdit && (bgEdit.background !== curBg || (!multi && bgEdit.backgroundToken !== doc.backgroundToken))) {
      if (multi) setPageBackgroundAction(sessionId, doc.id, ap.id, bgEdit.background);
      else mutateDoc(sessionId, doc.id, (d) => ({ ...d, ...bgEdit }));
    }
    done(err);
  };
  const form = <div className="canvas-size">
      <div className="canvas-size-dims">
        <InlineSelect label="Format" value={preset} options={[{ value: 'custom', label: 'Custom' }, ...FORMAT_PRESETS.map((f) => ({ value: f.id, label: f.label }))]} onChange={pickPreset} />
        <Segmented size="sm" value={orientationOf(w, h)} options={[{ value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }]} onChange={orient} />
        <label>W<input type="number" min={step} step={step} value={pxToUnit(w, unit, dp)} onChange={(e) => setWidth(Math.min(MAX_SIDE, unitToPx(+e.target.value, unit, dp)))} /></label>
        <label>H<input type="number" min={step} step={step} value={pxToUnit(h, unit, dp)} onChange={(e) => setHeight(Math.min(MAX_SIDE, unitToPx(+e.target.value, unit, dp)))} /></label>
        <Segmented size="sm" value={unit} options={PAGE_UNITS.map((u) => ({ value: u, label: u }))} onChange={setUnit} />
        {unit !== 'px' && <label>DPI<input type="number" min={1} max={1200} value={dpi} onChange={(e) => setDpi(+e.target.value)} /></label>}
        <InlineColor label="Page color" opaque value={bg} token={bgEdit ? bgEdit.backgroundToken : tokenOf(doc, 'background')} onChange={(c, t, p) => setBgEdit(tokenPatch('background', c, t, p))} />
        <TokenModeField sessionId={sessionId} doc={doc} />
        <TransparentSwatch
          on={transparentOn}
          onClick={() => {
            const next = transparentOn ? '#ffffff' : null;
            setBgEdit({ background: next, backgroundToken: undefined });
            if (multi) setPageBackgroundAction(sessionId, doc.id, ap.id, next);
            else mutateDoc(sessionId, doc.id, (d) => ({ ...d, background: next, backgroundToken: undefined }));
          }}
        />
        <div className="workspace-bg-row" role="group" aria-label="Workspace background" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
          <InlineColor label="Workspace" opaque value={stageBg ?? '#131314'} onChange={(c) => setUi({ stageBg: c })} />
          {WORKSPACE_PRESETS.map((p) => {
            const on = (stageBg ?? null) === p.color;
            return (
              <button
                key={p.label}
                type="button"
                aria-label={`Workspace ${p.label}`}
                aria-pressed={on}
                data-tip={p.label}
                onClick={() => setUi({ stageBg: p.color })}
                style={{
                  width: '1.25rem', height: '1.25rem', borderRadius: '0.25rem', padding: 0, cursor: 'pointer',
                  background: p.swatch,
                  border: on ? '2px solid var(--accent-ui, var(--accent))' : '1px solid var(--border-strong, rgba(255,255,255,0.2))',
                }}
              />
            );
          })}
        </div>
        <label className="check-row"><input type="checkbox" checked={lock} onChange={(e) => { setLock(e.target.checked); if (e.target.checked && h) setRatio(w / h); }} />Keep ratio</label>
      </div>
      <span className="field-label">Anchor · where the current page stays</span>
      <div className="anchor-grid" role="radiogroup" aria-label="Anchor">
        {ANCHORS.map((a) => <button key={a} type="button" role="radio" aria-checked={anchor === a} aria-label={a} className={anchor === a ? 'is-on' : ''} onClick={() => setAnchor(a)} />)}
      </div>
      <button type="button" className="opt anchor-center" onClick={() => setAnchor('middle-center')} disabled={anchor === 'middle-center'}>Center</button>
      <div className="confirm-pop-actions">
        {trimPreview ? (
          <div className="canvas-size-trim-confirm" role="group" aria-label="Confirm trim to content">
            <span className="canvas-size-trim-msg num">Trim to {trimPreview.box.width}×{trimPreview.box.height} px?</span>
            <div className="canvas-size-trim-btns">
              <Button size="sm" variant="ghost" onClick={() => setTrimPreview(null)}>Cancel</Button>
              <Button size="sm" variant="primary" onClick={confirmTrim}>Trim</Button>
            </div>
          </div>
        ) : (
          <>
            <Button size="sm" variant="ghost" onClick={requestTrim} data-tip="The page shrinks to the visible layers">Trim to content</Button>
            <Button size="sm" variant="primary" onClick={apply}>Apply</Button>
          </>
        )}
      </div>
  </div>;
  if (inline) return form;
  return <>
    <IconButton ref={pop.ref} icon={Frame} label={`Canvas size · ${doc.width} × ${doc.height}`} size="sm" active={pop.open} onClick={open} />
    <Popover open={pop.open} anchor={pop.ref} onClose={() => { setTrimPreview(null); pop.close(); }} width={250} label="Canvas size">
      {form}
    </Popover>
  </>;
}
