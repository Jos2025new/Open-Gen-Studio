import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Copy,
  Eraser,
  Eye,
  EyeOff,
  Layers as LayersIcon,
  Lock,
  SlidersHorizontal,
  Sparkles,
  Trash,
  Unlock,
  Upload,
} from '../ui/icons';
import type { DesignDoc, Layer } from '../../engine/types';
import { deleteLayer, duplicateLayer, moveLayer, patchLayer, reorderLayer } from '../../engine/design/actions';
import { MenuItem } from '../ui/primitives';
import { requestInspectorFocus } from './inspectorBus';
import { ObjectMenuItems } from './ObjectContextMenu';

/**
 * Right-click canvas context menu for the active layer (or, on a picked shape, the object menu: ObjectContextMenu.tsx) (Photoroom-inspired):
 * Duplicate, Delete, Layers order (Front/Back/Forward/Backward), Replace, Remove BG, Adjust & Fx.
 */
export function StageContextMenu({
  sessionId,
  doc,
  layer,
  at,
  object = false,
  onClose,
}: {
  sessionId: string;
  doc: DesignDoc;
  layer: Layer;
  at: { x: number; y: number };
  /** The right-click landed on a picked object: show the object menu instead of the layer one. */
  object?: boolean;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);
  const [subLeft, setSubLeft] = useState(false);
  const [orderOpen, setOrderOpen] = useState(false);

  const idx = doc.layers.findIndex((l) => l.id === layer.id);
  const canForward = idx >= 0 && idx < doc.layers.length - 1;
  const canBackward = idx > 0;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = Math.min(Math.max(8, at.x), Math.max(8, window.innerWidth - r.width - 8));
    const y = Math.min(Math.max(8, at.y), Math.max(8, window.innerHeight - r.height - 8));
    setPos({ x, y });
    setSubLeft(x + r.width + 190 > window.innerWidth);
  }, [at]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [onClose]);

  const run = (fn: () => void) => { fn(); onClose(); };

  return (
    <div
      ref={ref}
      className="stage-ctx-menu"
      role="menu"
      aria-label={object ? 'Object actions' : `Layer actions for ${layer.name}`}
      style={{ left: pos.x, top: pos.y }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="menu">
        {object ? <ObjectMenuItems sessionId={sessionId} doc={doc} subLeft={subLeft} run={run} /> : <>
        <MenuItem
          icon={Copy}
          label="Duplicate"
          disabled={layer.locked}
          onClick={() => run(() => duplicateLayer(sessionId, doc.id, layer.id))}
        />
        <MenuItem
          icon={Trash}
          label="Delete"
          danger
          disabled={layer.locked}
          onClick={() => run(() => deleteLayer(sessionId, doc.id, layer.id))}
        />
        <MenuItem
          icon={layer.visible ? EyeOff : Eye}
          label={layer.visible ? 'Hide layer' : 'Show layer'}
          onClick={() => run(() => patchLayer(sessionId, doc.id, layer.id, { visible: !layer.visible }))}
        />
        <MenuItem
          icon={layer.locked ? Unlock : Lock}
          label={layer.locked ? 'Unlock layer' : 'Lock layer'}
          onClick={() => run(() => patchLayer(sessionId, doc.id, layer.id, { locked: !layer.locked }))}
        />
        <hr className="pc-menu-sep" />
        <div
          className="stage-ctx-sub-wrap"
          onMouseEnter={() => setOrderOpen(true)}
          onMouseLeave={() => setOrderOpen(false)}
        >
          <MenuItem
            icon={LayersIcon}
            label="Layers order"
            disabled={doc.layers.length < 2}
            right={<ChevronRight size={13} />}
            onClick={() => setOrderOpen((v) => !v)}
          />
          {orderOpen && doc.layers.length >= 2 && (
            <div className={`stage-ctx-submenu${subLeft ? ' is-left' : ''}`} role="menu" aria-label="Layers order">
              <div className="menu">
                <MenuItem
                  icon={ArrowUp}
                  label="Bring to front"
                  disabled={!canForward}
                  onClick={() => run(() => reorderLayer(sessionId, doc.id, layer.id, doc.layers.length - 1))}
                />
                <MenuItem
                  icon={ArrowUp}
                  label="Bring forward"
                  disabled={!canForward}
                  onClick={() => run(() => moveLayer(sessionId, doc.id, layer.id, 1))}
                />
                <MenuItem
                  icon={ArrowDown}
                  label="Send backward"
                  disabled={!canBackward}
                  onClick={() => run(() => moveLayer(sessionId, doc.id, layer.id, -1))}
                />
                <MenuItem
                  icon={ArrowDown}
                  label="Send to back"
                  disabled={!canBackward}
                  onClick={() => run(() => reorderLayer(sessionId, doc.id, layer.id, 0))}
                />
              </div>
            </div>
          )}
        </div>
        {layer.type === 'raster' && (
          <>
            <hr className="pc-menu-sep" />
            <MenuItem
              icon={Upload}
              label="Replace / Insert image"
              onClick={() => run(() => requestInspectorFocus('uploads'))}
            />
            <MenuItem
              icon={Eraser}
              label="Remove background"
              disabled={layer.locked}
              onClick={() => run(() => requestInspectorFocus('ai', { aiOp: 'remove_bg' }))}
            />
            <MenuItem
              icon={SlidersHorizontal}
              label="Adjust"
              onClick={() => run(() => requestInspectorFocus('adjust'))}
            />
            <MenuItem
              icon={Sparkles}
              label="Effects (Fx)"
              onClick={() => run(() => requestInspectorFocus('fx'))}
            />
          </>
        )}
        </>}
      </div>
    </div>
  );
}
