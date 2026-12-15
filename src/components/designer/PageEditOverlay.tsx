import { useState } from 'react';
import type { DesignDoc, Page } from '../../engine/types';
import { activePageOf, pagesOf } from '../../engine/design/pages';
import { movePageAction, resizePageAction, selectPageAction } from '../../engine/design/pageOps';
import type { View } from '../../engine/design/viewCoordinates';
import { setUi } from '../../store/store';
import { Button } from '../ui/primitives';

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
  const pages = pagesOf(doc);
  const activeId = activePageOf(doc).id;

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
      resizePageAction(sessionId, doc.id, drag.page.id, next.w, next.h, next.x, next.y);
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
        <span>Edit pages: drag header to move, corners to resize</span>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', cursor: 'pointer' }}>
          <input type="checkbox" checked={moveObjects} onChange={(e) => setMoveObjects(e.target.checked)} />
          Move objects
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
