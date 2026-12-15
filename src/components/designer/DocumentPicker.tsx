import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronDown, ChevronUp, RotateCcw, Trash } from '../ui/icons';
import type { DesignDoc } from '../../engine/types';
import { emptyDocTrash, purgeTrashedDoc, restoreTrashedDoc, selectDoc } from '../../engine/design/actions';
import { isDesignerDoc } from '../../engine/design/docActions';
import { drawDoc } from '../../engine/design/render';
import { ensureBuffers, rasterVersion, subscribeRaster } from '../../engine/design/raster';
import { useStore } from '../../store/store';
import { usePref } from '../ui/hooks';
import { Button } from '../ui/primitives';

function Thumbnail({ doc }: { doc: DesignDoc }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const version = useSyncExternalStore(subscribeRaster, rasterVersion);
  useEffect(() => {
    void ensureBuffers(doc.layers);
  }, [doc.layers]);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 144, 96);
    const scale = Math.min(144 / doc.width, 96 / doc.height);
    ctx.save();
    ctx.translate((144 - doc.width * scale) / 2, (96 - doc.height * scale) / 2);
    ctx.scale(scale, scale);
    drawDoc(ctx, doc, { origin: 'thumbnail' });
    ctx.restore();
  }, [doc, version]);
  return <canvas ref={ref} width={144} height={96} className="document-thumb" aria-hidden="true" />;
}

const EMPTY_DOCS: DesignDoc[] = [];

/** The thumbnails of the session's designs: click one to open it. Includes soft-deleted Trash when non-empty. */
export function DocumentChoices({ sessionId, docs, active }: { sessionId: string; docs: DesignDoc[]; active: DesignDoc }) {
  const visible = docs.filter((d) => d.view !== 'studio' && d.library?.view !== 'studio');
  const rawTrashed = useStore((s) => s.sessions[sessionId]?.trashedDocs ?? EMPTY_DOCS);
  const trashed = rawTrashed.filter(isDesignerDoc);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [confirmPurgeId, setConfirmPurgeId] = useState<string | null>(null);

  return <div className="document-thumbnails document-picker-panel" role="listbox" aria-label="Canvases">
    {visible.map((doc) => <button type="button" key={doc.id} className={`document-choice ${doc.id === active.id ? 'is-active' : ''}`} aria-pressed={doc.id === active.id} onClick={() => selectDoc(sessionId, doc.id)}>
      <Thumbnail doc={doc} /><span>{doc.name}</span><small>{doc.width} × {doc.height}</small>
    </button>)}
    {trashed.length > 0 && (
      <div className="document-trash" style={{ gridColumn: '1 / -1', borderTop: '1px solid var(--border, rgba(255,255,255,0.1))', paddingTop: '0.5rem', marginTop: '0.25rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem', fontSize: '0.75rem' }}>
          <span>Trash ({trashed.length})</span>
          {confirmEmpty ? (
            <span style={{ display: 'inline-flex', gap: '0.25rem' }}>
              <Button size="sm" variant="ghost" onClick={() => setConfirmEmpty(false)}>Cancel</Button>
              <Button size="sm" variant="danger" onClick={() => { emptyDocTrash(sessionId); setConfirmEmpty(false); }}>Empty</Button>
            </span>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => setConfirmEmpty(true)}>Empty trash</Button>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          {trashed.map((doc) => (
            <div key={doc.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', fontSize: '0.75rem', padding: '0.2rem 0.35rem', borderRadius: '0.25rem', background: 'var(--surface-2, rgba(255,255,255,0.04))' }}>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{doc.name}</span>
              <span style={{ display: 'inline-flex', gap: '0.25rem', flexShrink: 0 }}>
                <button type="button" className="icon-btn icon-btn-sm" aria-label={`Restore ${doc.name}`} data-tip="Restore" onClick={() => restoreTrashedDoc(sessionId, doc.id)}><RotateCcw size={12} aria-hidden="true" /></button>
                {confirmPurgeId === doc.id ? (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmPurgeId(null)}>Cancel</Button>
                    <Button size="sm" variant="danger" onClick={() => { purgeTrashedDoc(sessionId, doc.id); setConfirmPurgeId(null); }}>Delete</Button>
                  </>
                ) : (
                  <button type="button" className="icon-btn icon-btn-sm" aria-label={`Delete ${doc.name} permanently`} data-tip="Delete permanently" onClick={() => setConfirmPurgeId(doc.id)}><Trash size={12} aria-hidden="true" /></button>
                )}
              </span>
            </div>
          ))}
        </div>
      </div>
    )}
  </div>;
}

export function DocumentPicker({ sessionId, docs, active }: { sessionId: string; docs: DesignDoc[]; active: DesignDoc }) {
  // Stays open until its own button closes it (remembered in this browser), so canvases can be switched freely.
  const [open, setOpen] = usePref('ogs:canvas-picker-open', false);
  return <div className="document-picker">
    <button type="button" className="document-picker-toggle" aria-label="Choose canvas" aria-expanded={open} onClick={() => setOpen(!open)}><span>{active.name}</span>{open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</button>
    {open ? <DocumentChoices sessionId={sessionId} docs={docs} active={active} /> : null}
  </div>;
}
