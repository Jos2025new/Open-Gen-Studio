import { useRef, useState, type ChangeEvent } from 'react';
import type { DesignDoc, VectorShape } from '../../engine/types';
import {
  addSelectedToCollection,
  BASIC_SHAPES,
  createElementCollection,
  DECORATIVE_ELEMENTS,
  deleteElementCollection,
  elementSetsOf,
  importElementPack,
  importLibraryCollectionToDoc,
  insertElementItem,
  removeElementCollectionFromLibrary,
  removeItemFromCollection,
  saveElementCollectionToLibrary,
  type ElementCollection,
  type ElementItem,
} from '../../engine/design/elementPacks';
import { toast, useStore } from '../../store/store';
import { Button, Segmented } from '../ui/primitives';
import { Plus, Trash2, Upload, X } from '../ui/icons';
import './ElementsCard.css';

export type ElementsTab = 'shapes' | 'collections' | 'more';

function shapeTransform(s: VectorShape): string | undefined {
  if (!s.box0) return undefined;
  const b = s.box0;
  const sx = b.w ? s.w / b.w : 1;
  const sy = b.h ? s.h / b.h : 1;
  return `translate(${s.x} ${s.y}) scale(${sx} ${sy}) translate(${-b.x} ${-b.y})`;
}

function ElementThumb({ item, mono = false }: { item: ElementItem; mono?: boolean }) {
  const vb = item.viewBox ?? { w: 100, h: 100 };
  return (
    <svg viewBox={`0 0 ${vb.w} ${vb.h}`} aria-hidden="true">
      {item.shapes.map((s) => {
        const hasFill = Boolean(s.fill);
        const hasStroke = Boolean(s.stroke && s.strokeWidth > 0) || (mono && !hasFill);
        const fillClass = mono && hasFill ? 'elements-mono-fill' : undefined;
        const strokeClass = mono && hasStroke ? 'elements-mono-stroke' : undefined;
        const fill = mono ? (hasFill ? undefined : 'none') : (s.fill ?? 'none');
        const stroke = mono ? (hasStroke ? undefined : 'none') : (s.stroke ?? 'none');
        const sw = mono ? (hasStroke ? 1.75 : 0) : s.strokeWidth;

        if (s.type === 'rect') {
          return (
            <rect
              key={s.id}
              x={s.x}
              y={s.y}
              width={Math.max(1, s.w)}
              height={Math.max(1, s.h)}
              rx={s.rx ?? s.radius}
              ry={s.ry ?? s.radius}
              className={[fillClass, strokeClass].filter(Boolean).join(' ') || undefined}
              fill={fill}
              stroke={stroke}
              strokeWidth={sw}
            />
          );
        }
        if (s.type === 'ellipse') {
          return (
            <ellipse
              key={s.id}
              cx={s.x + s.w / 2}
              cy={s.y + s.h / 2}
              rx={Math.max(1, s.w / 2)}
              ry={Math.max(1, s.h / 2)}
              className={[fillClass, strokeClass].filter(Boolean).join(' ') || undefined}
              fill={fill}
              stroke={stroke}
              strokeWidth={sw}
            />
          );
        }
        if (s.type === 'line') {
          const x2 = s.x + s.w;
          const y2 = s.y + s.h;
          const angle = Math.atan2(s.h, s.w);
          const head = s.markerEnd && s.markerEnd !== 'none' ? 12 : 0;
          return (
            <g key={s.id}>
              <line
                x1={s.x}
                y1={s.y}
                x2={head ? x2 - Math.cos(angle) * 6 : x2}
                y2={head ? y2 - Math.sin(angle) * 6 : y2}
                className={strokeClass}
                stroke={stroke}
                strokeWidth={mono ? 2 : Math.max(1.5, sw)}
                strokeLinecap="round"
              />
              {head > 0 && (
                <polygon
                  points={`${x2},${y2} ${x2 - Math.cos(angle - 0.45) * head},${y2 - Math.sin(angle - 0.45) * head} ${x2 - Math.cos(angle + 0.45) * head},${y2 - Math.sin(angle + 0.45) * head}`}
                  className={mono ? 'elements-mono-stroke' : undefined}
                  fill={mono ? 'color-mix(in srgb, var(--text) 72%, transparent)' : (s.stroke ?? '#475569')}
                />
              )}
            </g>
          );
        }
        return (
          <path
            key={s.id}
            d={s.d ?? ''}
            transform={shapeTransform(s)}
            className={[fillClass, strokeClass].filter(Boolean).join(' ') || undefined}
            fill={fill}
            stroke={stroke}
            strokeWidth={sw}
            fillRule={s.fillRule}
          />
        );
      })}
    </svg>
  );
}

export function ElementsCard({ sessionId, doc, onDone }: { sessionId: string; doc: DesignDoc; onDone?: () => void }) {
  const [tab, setTab] = useState<ElementsTab>('shapes');
  const [newName, setNewName] = useState('');
  const [saveDirectToLib, setSaveDirectToLib] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDeleteDocCol, setConfirmDeleteDocCol] = useState<string | null>(null);
  const [confirmDeleteLibId, setConfirmDeleteLibId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const library = useStore((s) => s.library);
  const docCollections = doc.elementPacks ?? [];
  const savedCollections = elementSetsOf(library);

  const onInsert = (el: ElementItem) => {
    const id = insertElementItem(sessionId, doc.id, el);
    if (!id) toast('Could not insert element.', 'error');
    else onDone?.();
  };

  const onCreateCollection = async () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      const col = createElementCollection(sessionId, doc.id, trimmed);
      if (!col) return;
      if (saveDirectToLib) {
        const saved = await saveElementCollectionToLibrary(sessionId, col);
        if (saved) toast(`Created "${col.name}" and saved to Library.`, 'info');
        else toast(`Created "${col.name}", but could not save to Library.`, 'error');
      } else {
        toast(`Created "${col.name}".`, 'info');
      }
      setNewName('');
      setTab('collections');
    } finally {
      setBusy(false);
    }
  };

  const onAddSelected = (col: ElementCollection) => {
    const ok = addSelectedToCollection(sessionId, doc.id, col.id);
    if (!ok) {
      toast('Select a vector shape on the canvas first.', 'info');
      return;
    }
    toast(`Added selection to "${col.name}".`, 'info');
  };

  const onSaveCollectionToLib = async (col: ElementCollection) => {
    setBusy(true);
    try {
      const saved = await saveElementCollectionToLibrary(sessionId, col);
      if (saved) toast(`Saved "${col.name}" to Library.`, 'info');
      else toast('Could not save collection.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const onImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || busy) return;
    setBusy(true);
    try {
      const text = await file.text();
      const res = importElementPack(sessionId, doc.id, file.name, text);
      if (!res.ok) {
        toast(res.error, 'error');
        return;
      }
      toast(`Imported "${res.collection.name}" (${res.collection.items.length} ${res.collection.items.length === 1 ? 'element' : 'elements'}).`, 'info');
      setTab('collections');
    } catch {
      toast('Could not read file.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="elements-card" aria-label="Elements">
      <div className="elements-tabs">
        <Segmented
          size="sm"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'shapes', label: 'Shapes' },
            { value: 'collections', label: 'Collections' },
            { value: 'more', label: '+ More' },
          ]}
        />
      </div>

      {tab === 'shapes' && (
        <div className="elements-grid" role="list" aria-label="Basic shapes">
          {BASIC_SHAPES.map((el) => (
            <div key={el.id} className="elements-tile-wrap" role="listitem">
              <button type="button" className="elements-tile" onClick={() => onInsert(el)}>
                <span className="elements-preview">
                  <ElementThumb item={el} mono />
                </span>
                <span className="elements-tile-label">{el.name}</span>
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === 'collections' && (
        <div className="elements-section">
          <div className="elements-section-head">
            <span className="elements-section-title">Decorative</span>
            <span className="elements-section-count">{DECORATIVE_ELEMENTS.length}</span>
          </div>
          <div className="elements-grid" role="list" aria-label="Decorative elements">
            {DECORATIVE_ELEMENTS.map((el) => (
              <div key={el.id} className="elements-tile-wrap" role="listitem">
                <button type="button" className="elements-tile" onClick={() => onInsert(el)}>
                  <span className="elements-preview">
                    <ElementThumb item={el} mono />
                  </span>
                  <span className="elements-tile-label">{el.name}</span>
                </button>
              </div>
            ))}
          </div>

          {docCollections.map((col) => (
            <div key={col.id} className="elements-collection-card" aria-label={`Collection ${col.name}`}>
              <div className="elements-section-head">
                <span className="elements-section-title">{col.name}</span>
                <span className="elements-section-count">{col.items.length}</span>
              </div>
              {col.items.length > 0 ? (
                <div className="elements-grid" role="list">
                  {col.items.map((el) => (
                    <div key={el.id} className="elements-tile-wrap" role="listitem">
                      <button type="button" className="elements-tile" onClick={() => onInsert(el)}>
                        <span className="elements-preview">
                          <ElementThumb item={el} />
                        </span>
                        <span className="elements-tile-label">{el.name}</span>
                      </button>
                      <button
                        type="button"
                        className="elements-item-del"
                        aria-label={`Remove ${el.name}`}
                        onClick={() => removeItemFromCollection(sessionId, doc.id, col.id, el.id)}
                      >
                        <X size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="elements-empty-hint">Empty collection — select a vector shape and add it below.</div>
              )}
              <div className="elements-collection-actions">
                <Button size="sm" variant="ghost" onClick={() => onAddSelected(col)}>
                  <Plus size={12} /> Add selected
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => onSaveCollectionToLib(col)}>
                  Save to Library
                </Button>
                {confirmDeleteDocCol === col.id ? (
                  <>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        deleteElementCollection(sessionId, doc.id, col.id);
                        setConfirmDeleteDocCol(null);
                      }}
                    >
                      Delete
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmDeleteDocCol(null)}>
                      Cancel
                    </Button>
                  </>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Delete ${col.name}`}
                    onClick={() => setConfirmDeleteDocCol(col.id)}
                  >
                    <Trash2 size={12} />
                  </Button>
                )}
              </div>
            </div>
          ))}

          {savedCollections.length > 0 && (
            <div className="elements-section">
              <div className="elements-section-head">
                <span className="elements-section-title">Saved in Library</span>
                <span className="elements-section-count">{savedCollections.length}</span>
              </div>
              {savedCollections.map((entry) => (
                <div key={entry.id} className="elements-library-row">
                  <div className="elements-library-meta">
                    <span className="elements-library-name">{entry.name}</span>
                    {entry.description && <span className="elements-library-sub">{entry.description}</span>}
                  </div>
                  <div className="elements-library-btns">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          const ok = await importLibraryCollectionToDoc(sessionId, doc.id, entry.id);
                          if (ok) toast(`Loaded "${entry.name}".`, 'info');
                          else toast('Could not load collection.', 'error');
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Load
                    </Button>
                    {confirmDeleteLibId === entry.id ? (
                      <>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              await removeElementCollectionFromLibrary(entry.id);
                              setConfirmDeleteLibId(null);
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          Delete
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setConfirmDeleteLibId(null)}>
                          Cancel
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Delete saved ${entry.name}`}
                        onClick={() => setConfirmDeleteLibId(entry.id)}
                      >
                        <Trash2 size={12} />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'more' && (
        <div className="elements-more-panel">
          <div className="elements-more-block">
            <div className="elements-more-title">New empty collection</div>
            <div className="elements-more-desc">Create a collection in this document, then add shapes from the canvas.</div>
            <div className="elements-more-row">
              <input
                type="text"
                className="elements-input"
                placeholder="Collection name"
                aria-label="Collection name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newName.trim() && !busy) void onCreateCollection();
                }}
              />
              <Button size="sm" variant="primary" disabled={!newName.trim() || busy} onClick={() => void onCreateCollection()}>
                Create
              </Button>
            </div>
            <label className="elements-more-desc elements-check-row">
              <input
                type="checkbox"
                checked={saveDirectToLib}
                onChange={(e) => setSaveDirectToLib(e.target.checked)}
              />
              Save directly to Library
            </label>
          </div>

          <div className="elements-more-block">
            <div className="elements-more-title">Import pack (.svg / .json)</div>
            <div className="elements-more-desc">Import vector artwork or a JSON element pack into this document.</div>
            <input
              ref={fileRef}
              type="file"
              accept=".svg,.json"
              className="elements-file-input"
              aria-label="Import element pack file"
              onChange={(e) => void onImportFile(e)}
            />
            <Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()}>
              <Upload size={13} /> Choose .svg or .json
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
