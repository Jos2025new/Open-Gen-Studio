import { useEffect, useState } from 'react';
import type { DesignDoc, Page } from '../../engine/types';
import {
  PRESET_CATEGORIES,
  presetsByCategory,
  recordRecentPreset,
  type PresetCategory,
} from '../../engine/design/pagePresets';
import { DEFAULT_DPI, pxToUnit, unitToPx, type PageUnit } from '../../engine/design/pageUnits';
import { activePageOf, pagesOf } from '../../engine/design/pages';
import { isPageVectorOnly, movePageAction, resizePageAction, selectPageAction } from '../../engine/design/pageOps';
import type { View } from '../../engine/design/viewCoordinates';
import { setUi } from '../../store/store';
import { AspectGlyph } from '../composer/MediaControls';
import { ChevronDown, Info } from '../ui/icons';
import { Popover, usePopover } from '../ui/Popover';
import { Button } from '../ui/primitives';
import './NewDocumentDialog.css';

type Corner = 'nw' | 'ne' | 'sw' | 'se';
interface DragState {
  page: Page;
  kind: 'move' | Corner;
  startX: number;
  startY: number;
  dx: number;
  dy: number;
}

function previewRect(pg: Page, drag: DragState | null): { x: number; y: number; w: number; h: number } {
  if (!drag || drag.page.id !== pg.id) return { x: pg.x, y: pg.y, w: pg.width, h: pg.height };
  const { dx, dy, kind } = drag;
  if (kind === 'move') return { x: Math.round(pg.x + dx), y: Math.round(pg.y + dy), w: pg.width, h: pg.height };
  let x = pg.x, y = pg.y, w = pg.width, h = pg.height;
  if (kind === 'nw' || kind === 'sw') { const nw = Math.max(32, Math.round(w - dx)); x += w - nw; w = nw; }
  if (kind === 'ne' || kind === 'se') { w = Math.max(32, Math.round(w + dx)); }
  if (kind === 'nw' || kind === 'ne') { const nh = Math.max(32, Math.round(h - dy)); y += h - nh; h = nh; }
  if (kind === 'sw' || kind === 'se') { h = Math.max(32, Math.round(h + dy)); }
  return { x, y, w, h };
}

/**
 * Interactive Page tool overlay: drag a page's top handle to move it (optionally with its objects)
 * or drag any corner handle to resize it. Commits one undo step on pointer up.
 */
export function PageEditOverlay({ sessionId, doc, view }: { sessionId: string; doc: DesignDoc; view: View }) {
  const [drag, setDrag] = useState<DragState | null>(null);
  const [moveObjects, setMoveObjects] = useState(true);
  const [scaleContent, setScaleContent] = useState(false);
  const [unit, setUnit] = useState<PageUnit>('px');
  const [presetCat, setPresetCat] = useState<PresetCategory>('recent');
  const [recentRev, setRecentRev] = useState(0);
  const presetPop = usePopover();
  const pages = pagesOf(doc);
  const activePage = activePageOf(doc);
  const activeId = activePage.id;
  const vectorOnly = isPageVectorOnly(doc, activeId);
  const docDpi = doc.dpi ?? DEFAULT_DPI;
  const [wStr, setWStr] = useState(() => String(activePage.width));
  const [hStr, setHStr] = useState(() => String(activePage.height));

  useEffect(() => {
    setWStr(String(pxToUnit(activePage.width, unit, docDpi)));
    setHStr(String(pxToUnit(activePage.height, unit, docDpi)));
  }, [activeId, activePage.width, activePage.height, unit, docDpi]);

  const applyCustomSize = () => {
    const w = Math.round(unitToPx(Number(wStr), unit, docDpi));
    const h = Math.round(unitToPx(Number(hStr), unit, docDpi));
    if (!Number.isFinite(w) || !Number.isFinite(h) || w < 1 || h < 1) return;
    resizePageAction(sessionId, doc.id, activeId, w, h, undefined, undefined, scaleContent && vectorOnly);
    presetPop.close();
  };

  const begin = (e: React.PointerEvent, page: Page, kind: 'move' | Corner) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    selectPageAction(sessionId, doc.id, page.id);
    setDrag({ page, kind, startX: e.clientX, startY: e.clientY, dx: 0, dy: 0 });
  };

  const move = (e: React.PointerEvent) => {
    if (!drag) return;
    e.stopPropagation();
    const z = Math.max(0.05, view.zoom);
    setDrag({ ...drag, dx: (e.clientX - drag.startX) / z, dy: (e.clientY - drag.startY) / z });
  };

  const end = (e: React.PointerEvent) => {
    if (!drag) return;
    e.stopPropagation();
    const next = previewRect(drag.page, drag);
    if (drag.kind === 'move') {
      if (next.x !== drag.page.x || next.y !== drag.page.y) {
        movePageAction(sessionId, doc.id, drag.page.id, next.x, next.y, moveObjects);
      }
    } else if (next.w !== drag.page.width || next.h !== drag.page.height || next.x !== drag.page.x || next.y !== drag.page.y) {
      resizePageAction(sessionId, doc.id, drag.page.id, next.w, next.h, next.x, next.y, scaleContent && isPageVectorOnly(doc, drag.page.id));
    }
    setDrag(null);
  };

  const corners: Array<{ k: Corner; left: string; top: string; cursor: string }> = [
    { k: 'nw', left: '-5px', top: '-5px', cursor: 'nwse-resize' },
    { k: 'ne', left: 'calc(100% - 5px)', top: '-5px', cursor: 'nesw-resize' },
    { k: 'sw', left: '-5px', top: 'calc(100% - 5px)', cursor: 'nesw-resize' },
    { k: 'se', left: 'calc(100% - 5px)', top: 'calc(100% - 5px)', cursor: 'nwse-resize' },
  ];

  return (
    <div
      className="page-edit-overlay"
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 12 }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={() => setDrag(null)}
    >
      <div
        style={{
          position: 'absolute', top: '0.75rem', left: '50%', transform: 'translateX(-50%)',
          display: 'flex', alignItems: 'center', gap: '0.65rem', padding: '0.35rem 0.65rem',
          borderRadius: '0.5rem', background: 'var(--surface-2, #1f1f24)', border: '1px solid var(--border, rgba(255,255,255,0.14))',
          pointerEvents: 'auto', fontSize: '0.75rem', boxShadow: '0 4px 16px rgba(0,0,0,0.35)',
        }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontWeight: 600 }}>
          Edit pages
          <span
            role="img"
            aria-label="Drag page header to move, drag corners to resize"
            data-tip="Drag page header to move · drag corners to resize"
            style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--text-3)', cursor: 'help' }}
          >
            <Info size={13} aria-hidden="true" />
          </span>
        </span>
        <button
          ref={presetPop.ref}
          type="button"
          className="opt opt-pick"
          aria-haspopup="menu"
          aria-expanded={presetPop.open}
          data-tip="Resize active page to a preset"
          onClick={presetPop.toggle}
          style={{ height: '1.625rem', padding: '0 0.45rem', gap: '0.25rem', fontSize: '0.75rem' }}
        >
          <span>{`${activePage.width}×${activePage.height}`}</span>
          <ChevronDown size={12} aria-hidden="true" />
        </button>
        <Popover open={presetPop.open} anchor={presetPop.ref} onClose={presetPop.close} placement="bottom-start" width={300} label="Page size presets">
          <div className="menu" role="menu">
            <form className="doc-create-size" aria-label="Custom page size" onSubmit={(e) => { e.preventDefault(); applyCustomSize(); }}>
              <label>W <input aria-label="Page width" type="number" min="0.01" step="any" value={wStr} onChange={(e) => setWStr(e.target.value)} /></label>
              <label>H <input aria-label="Page height" type="number" min="0.01" step="any" value={hStr} onChange={(e) => setHStr(e.target.value)} /></label>
              <select aria-label="Page unit" value={unit} onChange={(e) => setUnit(e.target.value as PageUnit)}>
                <option value="px">px</option>
                <option value="mm">mm</option>
                <option value="in">in</option>
              </select>
              <button type="submit" disabled={!Number.isFinite(Number(wStr)) || !Number.isFinite(Number(hStr)) || Number(wStr) <= 0 || Number(hStr) <= 0}>Apply</button>
            </form>
            <div className="page-preset-tabs" role="tablist" aria-label="Page preset categories">
              {PRESET_CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={presetCat === c.id}
                  className={`page-preset-tab ${presetCat === c.id ? 'is-active' : ''}`}
                  onClick={() => setPresetCat(c.id)}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <div className="page-preset-list" data-rev={recentRev}>
              {presetsByCategory(presetCat).map((p) => {
                const active = activePage.width === p.width && activePage.height === p.height;
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="menuitem"
                    className={`page-preset-item ${active ? 'is-active' : ''}`}
                    onClick={() => {
                      resizePageAction(sessionId, doc.id, activeId, p.width, p.height, undefined, undefined, scaleContent && vectorOnly);
                      recordRecentPreset({ label: p.label, width: p.width, height: p.height, dpi: p.dpi, unit: p.unit });
                      setRecentRev((r) => r + 1);
                      presetPop.close();
                    }}
                  >
                    <span className="preset-menu-glyph"><AspectGlyph value={`${p.width}:${p.height}`} size={16} /></span>
                    <span className="page-preset-item-text">
                      <span className="page-preset-item-name">{p.label}</span>
                      <span className="page-preset-item-dims num">{p.width} × {p.height}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </Popover>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', cursor: 'pointer' }}>
          <input type="checkbox" checked={moveObjects} onChange={(e) => setMoveObjects(e.target.checked)} />
          Move objects
        </label>
        <label
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', cursor: vectorOnly ? 'pointer' : 'not-allowed', opacity: vectorOnly ? 1 : 0.45 }}
          data-tip={vectorOnly ? 'Scale vector & text content proportionally to fit the new page size' : 'Available only on vector/text pages (this page contains a raster layer)'}
        >
          <input type="checkbox" checked={vectorOnly && scaleContent} disabled={!vectorOnly} onChange={(e) => setScaleContent(e.target.checked)} />
          Scale content
        </label>
        <Button size="sm" variant="primary" onClick={() => setUi({ editingPages: false })}>Done</Button>
      </div>

      {pages.map((pg) => {
        const r = previewRect(pg, drag);
        const left = view.x + r.x * view.zoom;
        const top = view.y + r.y * view.zoom;
        const width = r.w * view.zoom;
        const height = r.h * view.zoom;
        const isActive = pg.id === activeId;
        return (
          <div
            key={pg.id}
            style={{
              position: 'absolute', left, top, width, height,
              border: `2px solid ${isActive ? 'var(--accent-ui, #60a5fa)' : 'rgba(148,163,184,0.65)'}`,
              boxSizing: 'border-box', pointerEvents: 'none',
            }}
          >
            <div
              role="button"
              tabIndex={0}
              aria-label={`Move ${pg.name}`}
              onPointerDown={(e) => begin(e, pg, 'move')}
              style={{
                position: 'absolute', left: 0, top: '-1.5rem', height: '1.35rem', padding: '0 0.45rem',
                display: 'inline-flex', alignItems: 'center', gap: '0.35rem', cursor: 'grab',
                borderRadius: '0.25rem', fontSize: '0.7rem', fontWeight: 600, pointerEvents: 'auto',
                background: isActive ? 'var(--accent-ui, #60a5fa)' : 'var(--surface-2, #27272d)',
                color: isActive ? '#0b0b0e' : 'var(--text-1, #f4f4f6)',
                whiteSpace: 'nowrap',
              }}
            >
              <span>{pg.name}</span>
              <span style={{ opacity: 0.75 }}>{`${r.w}×${r.h}`}</span>
            </div>
            {corners.map((c) => (
              <div
                key={c.k}
                role="slider"
                aria-label={`Resize ${pg.name} ${c.k}`}
                aria-valuenow={r.w}
                onPointerDown={(e) => begin(e, pg, c.k)}
                style={{
                  position: 'absolute', left: c.left, top: c.top, width: '10px', height: '10px',
                  borderRadius: '2px', background: '#ffffff', border: '2px solid var(--accent-ui, #60a5fa)',
                  cursor: c.cursor, pointerEvents: 'auto',
                }}
              />
            ))}
          </div>
        );
      })}
    </div>
  );
}
