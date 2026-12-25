import { useEffect, useRef, useState, type ChangeEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import type { DesignDoc, VectorShape } from '../../engine/types';
import { screenToDocument, stageOriginRect } from '../../engine/design/viewCoordinates';
import { getStageViewSnapshot } from './stageViewBus';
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
import { DIAGRAM_COLLECTIONS } from '../../engine/design/elementDiagrams';
import { setUi, toast, useStore } from '../../store/store';
import type { DesignTool } from '../../engine/design/rules';
import { Button, Segmented } from '../ui/primitives';
import { ChevronLeft, Plus, Trash2, Upload, X } from '../ui/icons';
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

type DragGhost = { item: ElementItem; mono: boolean; x: number; y: number; touch: boolean };

function activateBasicShapeTool(itemId: string): boolean {
  const cur = useStore.getState().ui.shape;
  const pick = (tool: DesignTool, patch?: Partial<typeof cur>) => {
    setUi(patch ? { tool, shape: { ...cur, ...patch } } : { tool });
    return true;
  };
  switch (itemId) {
    case 'basic-rect': return pick('rect', { radius: 0, rx: undefined, ry: undefined });
    case 'basic-rounded': return pick('rect', { radius: Math.max(cur.radius || 0, 14), rx: undefined, ry: undefined });
    case 'basic-circle': return pick('ellipse');
    case 'basic-triangle': return pick('polygon', { sides: 3 });
    case 'basic-pentagon': return pick('polygon', { sides: 5 });
    case 'basic-hexagon': return pick('polygon', { sides: 6 });
    case 'basic-star': return pick('star', { sides: 5, primParams: { ...cur.primParams, inner: 0.45 } });
    case 'basic-line': return pick('line');
    case 'basic-arrow': return pick('arrow');
    default: return false;
  }
}

export function ElementsCard({ sessionId, doc, onDone }: { sessionId: string; doc: DesignDoc; onDone?: () => void }) {
  const [tab, setTab] = useState<ElementsTab>('shapes');
  const [openColId, setOpenColId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [saveDirectToLib, setSaveDirectToLib] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDeleteDocCol, setConfirmDeleteDocCol] = useState<string | null>(null);
  const [confirmDeleteLibId, setConfirmDeleteLibId] = useState<string | null>(null);
  const [ghost, setGhost] = useState<DragGhost | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const suppressClickRef = useRef(false);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => { dragCleanupRef.current?.(); }, []);

  const library = useStore((s) => s.library);
  const docCollections = doc.elementPacks ?? [];
  const savedCollections = elementSetsOf(library);

  const onInsert = (el: ElementItem, at?: { x: number; y: number }) => {
    const id = insertElementItem(sessionId, doc.id, el, at);
    if (!id) {
      toast('Could not insert element.', 'error');
      return;
    }
    setUi({ tool: 'move' });
    onDone?.();
  };

  const onTileClick = (el: ElementItem) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    if (activateBasicShapeTool(el.id)) {
      onDone?.();
      return;
    }
    onInsert(el);
  };

  const startElementDrag = (e: ReactPointerEvent<HTMLButtonElement>, item: ElementItem, mono: boolean) => {
    if (e.button !== 0 && e.pointerType !== 'touch') return;
    suppressClickRef.current = false;
    dragCleanupRef.current?.();
    const isTouch = e.pointerType === 'touch';
    const pointerId = e.pointerId;
    const startX = e.clientX;
    const startY = e.clientY;
    let lastX = startX;
    let lastY = startY;
    let active = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const activate = () => {
      if (active) return;
      active = true;
      suppressClickRef.current = true;
      document.body.classList.add('is-dragging-element');
      if (isTouch) navigator.vibrate?.(12);
      setGhost({ item, mono, x: lastX, y: lastY, touch: isTouch });
    };

    const cleanup = () => {
      if (timer) { clearTimeout(timer); timer = null; }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('blur', onCancel);
      document.body.classList.remove('is-dragging-element');
      setGhost(null);
      if (active) setTimeout(() => { suppressClickRef.current = false; }, 0);
      if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
    };

    const onTouchMove = (ev: TouchEvent) => {
      if (active) ev.preventDefault();
    };

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      lastX = ev.clientX;
      lastY = ev.clientY;
      const dist = Math.hypot(lastX - startX, lastY - startY);
      if (!active) {
        if (isTouch) {
          if (dist > 8) cleanup();
        } else if (dist > 6) {
          activate();
        }
        return;
      }
      setGhost({ item, mono, x: lastX, y: lastY, touch: isTouch });
    };

    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const wasActive = active;
      const dropX = ev.clientX;
      const dropY = ev.clientY - (isTouch ? 28 : 0);
      cleanup();
      if (!wasActive) return;
      const stageEl = document.querySelector<HTMLElement>('.ws-designer .stage, .studio-designer .stage');
      if (!stageEl) {
        onInsert(item);
        return;
      }
      const rect = stageEl.getBoundingClientRect();
      const overStage = dropX >= rect.left && dropX <= rect.right && dropY >= rect.top && dropY <= rect.bottom;
      if (!overStage) return;
      const snap = getStageViewSnapshot();
      const pt = screenToDocument({ x: dropX, y: dropY }, snap.view, stageOriginRect(stageEl));
      onInsert(item, pt);
    };

    const onCancel = () => { cleanup(); };

    if (isTouch) timer = setTimeout(activate, 220);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('blur', onCancel);
    dragCleanupRef.current = cleanup;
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
      setOpenColId(col.id);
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
      setOpenColId(res.collection.id);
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
          value={tab === 'more' ? '' : tab}
          onChange={(next) => { if (next) { setTab(next as ElementsTab); setOpenColId(null); } }}
          options={[
            { value: 'shapes', label: 'Shapes' },
            { value: 'collections', label: 'Collections' },
          ]}
        />
        <button
          type="button"
          className={`elements-more-btn${tab === 'more' ? ' is-active' : ''}`}
          aria-label="New or import collection"
          aria-pressed={tab === 'more'}
          title="New or import collection"
          onClick={() => { setTab(tab === 'more' ? 'collections' : 'more'); setOpenColId(null); }}
        >
          <Plus size={14} />
        </button>
      </div>

      {tab === 'shapes' && (
        <div className="elements-grid is-glyph" role="list" aria-label="Basic shapes">
          {BASIC_SHAPES.map((el) => (
            <div key={el.id} className="elements-tile-wrap" role="listitem">
              <button
                type="button"
                className="elements-tile"
                aria-label={el.name}
                title={el.name}
                onPointerDown={(e) => startElementDrag(e, el, true)}
                onClick={() => onTileClick(el)}
              >
                <span className="elements-preview">
                  <ElementThumb item={el} mono />
                </span>
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === 'collections' && (() => {
        const builtinCols: Array<{ col: ElementCollection; mono: boolean; kind: 'builtin' | 'doc' }> = [
          ...DIAGRAM_COLLECTIONS.map((col) => ({ col, mono: true, kind: 'builtin' as const })),
          { col: { id: 'builtin-decorative', name: 'Decorative', items: [...DECORATIVE_ELEMENTS] }, mono: true, kind: 'builtin' as const },
          ...docCollections.map((col) => ({ col, mono: false, kind: 'doc' as const })),
        ];
        const opened = openColId ? builtinCols.find((c) => c.col.id === openColId) ?? null : null;
        return (
          <div className="elements-section">
            {opened ? (
              <>
                <div className="elements-collection-nav">
                  <button type="button" className="elements-back-btn" onClick={() => setOpenColId(null)}>
                    <ChevronLeft size={14} /> Collections
                  </button>
                  <span className="elements-section-title">{opened.col.name}</span>
                  <span className="elements-section-count">{opened.col.items.length}</span>
                </div>
                {opened.col.items.length > 0 ? (
                  <div className="elements-grid" role="list" aria-label={`${opened.col.name} elements`}>
                    {opened.col.items.map((el) => (
                      <div key={el.id} className="elements-tile-wrap" role="listitem">
                        <button type="button" className="elements-tile" onPointerDown={(e) => startElementDrag(e, el, opened.mono)} onClick={() => onTileClick(el)}>
                          <span className="elements-preview">
                            <ElementThumb item={el} mono={opened.mono} />
                          </span>
                          <span className="elements-tile-label">{el.name}</span>
                        </button>
                        {opened.kind === 'doc' && (
                          <button
                            type="button"
                            className="elements-item-del"
                            aria-label={`Remove ${el.name}`}
                            onClick={() => removeItemFromCollection(sessionId, doc.id, opened.col.id, el.id)}
                          >
                            <X size={11} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="elements-empty-hint">Empty collection — select a vector shape and add it below.</div>
                )}
                {opened.kind === 'doc' && (
                  <div className="elements-collection-actions">
                    <Button size="sm" variant="ghost" onClick={() => onAddSelected(opened.col)}>
                      <Plus size={12} /> Add selected
                    </Button>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => onSaveCollectionToLib(opened.col)}>
                      Save to Library
                    </Button>
                    {confirmDeleteDocCol === opened.col.id ? (
                      <>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => {
                            deleteElementCollection(sessionId, doc.id, opened.col.id);
                            setConfirmDeleteDocCol(null);
                            setOpenColId(null);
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
                        aria-label={`Delete ${opened.col.name}`}
                        onClick={() => setConfirmDeleteDocCol(opened.col.id)}
                      >
                        <Trash2 size={12} />
                      </Button>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="elements-grid" role="list" aria-label="Element collections">
                {builtinCols.map(({ col, mono }) => (
                  <div key={col.id} className="elements-tile-wrap" role="listitem">
                    <button type="button" className="elements-tile elements-folder-tile" onClick={() => setOpenColId(col.id)}>
                      <span className="elements-preview elements-folder-mosaic" aria-hidden="true">
                        {col.items.length > 0 ? col.items.slice(0, 4).map((el) => (
                          <span key={el.id} className="elements-folder-cell">
                            <ElementThumb item={el} mono={mono} />
                          </span>
                        )) : <span className="elements-folder-empty">Empty</span>}
                      </span>
                      <span className="elements-tile-label">{col.name}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}

          {!opened && savedCollections.length > 0 && (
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
        );
      })()}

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
      {ghost && createPortal(
        <div
          className={`elements-drag-ghost${ghost.touch ? ' is-touch' : ''}`}
          style={{ left: `${ghost.x}px`, top: `${ghost.y}px` }}
          aria-hidden="true"
        >
          <ElementThumb item={ghost.item} mono={ghost.mono} />
        </div>,
        document.body,
      )}
    </div>
  );
}
