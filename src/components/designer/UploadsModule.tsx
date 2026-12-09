import { useMemo, useRef, useState } from 'react';
import { Search, Upload, X } from '../ui/icons';
import type { DesignDoc } from '../../engine/types';
import { placeAsset } from '../../engine/design/actions';
import { toast, useStore } from '../../store/store';
import { isListed } from '../../lib/assetFilter';
import { Button } from '../ui/primitives';
import { AssetMedia } from '../ui/AssetMedia';
import { IMPORT_ACCEPT, importDesignFiles } from './designerFile';

/**
 * Uploads module: drag-and-drop file upload and quick 1-click placement
 * of recent images from the current session or library onto the canvas.
 */
export function UploadsModule({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const assets = useStore((s) => s.assets);
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [scope, setScope] = useState<'session' | 'all'>('all');

  const images = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return Object.values(assets)
      .filter((a) => a.kind === 'image' && isListed(a) && (scope === 'all' || a.sessionId === sessionId))
      .filter((a) => !needle || (a.name ?? a.id).toLowerCase().includes(needle))
      .sort((a, b) => {
        if (scope === 'all' && (a.sessionId === sessionId) !== (b.sessionId === sessionId)) {
          return a.sessionId === sessionId ? -1 : 1;
        }
        return b.createdAt - a.createdAt;
      })
      .slice(0, 48);
  }, [assets, sessionId, scope, q]);

  const handleFiles = async (files: File[]) => {
    if (!files.length || busy) return;
    setBusy(true);
    try {
      await importDesignFiles(sessionId, doc.id, files);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Upload failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const insert = async (assetId: string) => {
    try {
      await placeAsset(sessionId, doc.id, assetId, doc.layers.length ? 'new' : 'base');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not insert image.', 'error');
    }
  };

  return (
    <div className="panel-uploads-module">
      <input
        ref={inputRef}
        type="file"
        accept={IMPORT_ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = '';
          void handleFiles(files);
        }}
      />
      <div
        className={`uploads-dropzone${dragging ? ' is-dragging' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const files = [...(e.dataTransfer?.files ?? [])];
          void handleFiles(files);
        }}
      >
        <Button size="sm" variant="secondary" icon={Upload} disabled={busy} onClick={() => inputRef.current?.click()}>
          {busy ? 'Importing…' : 'Upload files'}
        </Button>
        <span className="uploads-drop-hint">Drop images, SVG, RAW, or PSD here</span>
      </div>

      <div className="uploads-toolbar">
        <div className="uploads-scope" role="group" aria-label="Image source">
          <button type="button" className={`uploads-tab${scope === 'all' ? ' is-active' : ''}`} aria-pressed={scope === 'all'} onClick={() => setScope('all')}>All</button>
          <button type="button" className={`uploads-tab${scope === 'session' ? ' is-active' : ''}`} aria-pressed={scope === 'session'} onClick={() => setScope('session')}>This session</button>
        </div>
        <div className="uploads-search">
          <Search size={12} aria-hidden="true" />
          <input
            type="search"
            value={q}
            placeholder="Filter…"
            aria-label="Filter uploaded images"
            onChange={(e) => setQ(e.target.value)}
          />
          {q && (
            <button type="button" className="uploads-search-clear" aria-label="Clear filter" onClick={() => setQ('')}>
              <X size={11} />
            </button>
          )}
        </div>
      </div>

      {images.length > 0 ? (
        <div className="uploads-grid" role="list" aria-label="Available images">
          {images.map((asset) => (
            <button
              key={asset.id}
              type="button"
              role="listitem"
              className="uploads-thumb"
              title={`Insert ${asset.name || 'image'} as layer`}
              aria-label={`Insert ${asset.name || 'image'} as layer`}
              onClick={() => void insert(asset.id)}
            >
              <AssetMedia assetId={asset.id} hoverPlay={false} autoPlay={false} draggable={false} />
            </button>
          ))}
        </div>
      ) : (
        <p className="empty-block">{q ? 'No images match this filter.' : 'Uploaded and generated images will appear here for 1-click placement.'}</p>
      )}
    </div>
  );
}
