import { useEffect, useState, type CSSProperties } from 'react';
import { Crop, Eraser, Pin, PinOff, SlidersHorizontal, Sparkles } from '../ui/icons';
import type { DesignDoc, Layer, OpId, RasterLayer, TextLayer, VectorShape } from '../../engine/types';
import { patchLayer } from '../../engine/design/actions';
import { cornerRadii } from '../../engine/design/shapeLook';
import { editShape } from '../../engine/design/objectSelection';
import { tokenOf, tokenPatch } from '../../engine/design/tokenBind';
import { hasCameraTransform, normalizeAngle, type View } from '../../engine/design/viewCoordinates';
import { setUi } from '../../store/store';
import { InlineColor, InlineSelect, InlineSlider } from './InlineControls';
import { FontField } from './TokenFields';
import { PaintSwatch } from './ShapePaint';
import { patchShape } from './ShapeLookFields';
import { BooleanOps } from './BooleanOps';
import { EditOps } from './ToolSettings';
import { requestInspectorFocus } from './inspectorBus';
import { useDesignerSelectionSummary } from './useDesignerSelectionSummary';

export interface StripBox { x: number; y: number; w: number; h: number }
export interface StripPos { left: number; top: number; placement: 'above' | 'below' | 'pinned' }

const PIN_KEY = 'ogs:contextual-strip-pinned';
const GAP_PX = 12; // 0.75rem
const STRIP_H = 38;
const TOP_GUARD = 52;
const BOTTOM_GUARD = 108;

function readPinned(): boolean {
  try { return localStorage.getItem(PIN_KEY) === '1'; } catch { return false; }
}

function projectPoint(x: number, y: number, view: View, size: { w: number; h: number }): { x: number; y: number } {
  const lx = view.x + x * view.zoom;
  const ly = view.y + y * view.zoom;
  if (!hasCameraTransform(view)) return { x: lx, y: ly };
  const cx = size.w / 2;
  const cy = size.h / 2;
  const dx = (lx - cx) * (view.flipX ? -1 : 1);
  const dy = (ly - cy) * (view.flipY ? -1 : 1);
  const rad = (normalizeAngle(view.rotate ?? 0) * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c };
}

/** Compute non-occluding `.stage`-local position (`0.75rem` above or below the projected AABB, or pinned at top). */
export function computeContextualStripPos(
  box: StripBox,
  view: View,
  size: { w: number; h: number },
  pinned: boolean,
): StripPos {
  if (pinned) return { left: Math.round(size.w / 2), top: GAP_PX, placement: 'pinned' };
  const corners = [
    projectPoint(box.x, box.y, view, size),
    projectPoint(box.x + box.w, box.y, view, size),
    projectPoint(box.x + box.w, box.y + box.h, view, size),
    projectPoint(box.x, box.y + box.h, view, size),
  ];
  const minX = Math.min(...corners.map((p) => p.x));
  const maxX = Math.max(...corners.map((p) => p.x));
  const minY = Math.min(...corners.map((p) => p.y));
  const maxY = Math.max(...corners.map((p) => p.y));
  const marginX = Math.min(140, Math.max(24, size.w * 0.18));
  const left = size.w < 560
    ? Math.round(size.w / 2)
    : Math.round(Math.max(marginX, Math.min(size.w - marginX, (minX + maxX) / 2)));
  const aboveY = Math.round(minY - STRIP_H - GAP_PX);
  if (aboveY >= TOP_GUARD) return { left, top: aboveY, placement: 'above' };
  const belowY = Math.round(maxY + GAP_PX);
  if (belowY + STRIP_H <= size.h - BOTTOM_GUARD) return { left, top: belowY, placement: 'below' };
  return { left, top: GAP_PX, placement: 'pinned' };
}

const WEIGHT_OPTIONS = [100, 200, 300, 400, 500, 600, 700, 800, 900].map((w) => ({ value: String(w), label: String(w) }));
const ALIGN_OPTIONS: Array<{ value: TextLayer['align']; label: string }> = [
  { value: 'left', label: 'Left' },
  { value: 'center', label: 'Center' },
  { value: 'right', label: 'Right' },
];

function openPanel(module: 'ai' | 'transform' | 'props', aiOp?: OpId) {
  requestInspectorFocus(module, { mode: 'panel', ...(aiOp ? { aiOp } : {}) });
}

export function ContextualActionStrip({
  sessionId,
  doc,
  view,
  size,
  tBox,
  dragging,
}: {
  sessionId: string;
  doc: DesignDoc;
  view: View;
  size: { w: number; h: number };
  tBox: StripBox | null;
  dragging: boolean;
}) {
  const {
    tool,
    selectMode,
    shapeEdit,
    pickedShape,
    editCount,
    active,
    pickedShapes,
    multiLayerCount,
  } = useDesignerSelectionSummary(doc);
  const [pinned, setPinned] = useState(readPinned);
  const [frozenPos, setFrozenPos] = useState<StripPos | null>(null);

  useEffect(() => {
    if (!frozenPos) return;
    const release = () => setFrozenPos(null);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('blur', release);
    };
  }, [frozenPos]);

  if (tool !== 'move' || !tBox || shapeEdit) return null;

  const multiShapeCount = selectMode === 'objects' ? pickedShapes.length : 0;
  const isMulti = multiShapeCount > 1 || editCount > 1 || multiLayerCount > 1;
  const selectedVector: { layerId: string; shape: VectorShape } | null = !isMulti && selectMode === 'objects' ? pickedShape : null;
  const selectedText: TextLayer | null = !isMulti && !selectedVector && active?.type === 'text' && active.visible !== false && !active.locked ? active : null;
  const selectedRaster: RasterLayer | null = !isMulti && !selectedText && !selectedVector && active?.type === 'raster' && active.visible !== false && !active.locked ? active : null;

  if (!selectedText && !selectedVector && !selectedRaster && !isMulti) return null;

  const computedPos = computeContextualStripPos(tBox, view, size, pinned);
  const pos = frozenPos ?? computedPos;
  const togglePin = () => {
    setFrozenPos(null);
    setPinned((cur) => {
      const next = !cur;
      try { localStorage.setItem(PIN_KEY, next ? '1' : '0'); } catch { /* ignore */ }
      return next;
    });
  };

  const patchText = (patch: Partial<TextLayer>) => {
    if (selectedText) patchLayer(sessionId, doc.id, selectedText.id, patch as Partial<Layer>);
  };

  const shape = selectedVector?.shape;
  const isRect = shape?.type === 'rect';
  const rectRadius = shape && isRect
    ? Math.round(cornerRadii({ w: shape.w, h: shape.h, radius: shape.radius ?? 0, rx: shape.rx, ry: shape.ry }).rx * 10) / 10
    : 0;

  const style: CSSProperties = {
    left: `${pos.left}px`,
    top: `${pos.top}px`,
  };

  return (
    <div
      className={`contextual-action-strip${dragging ? ' is-hidden' : ''}${pinned ? ' is-pinned' : ''}`}
      data-placement={pos.placement}
      role="toolbar"
      aria-label="Contextual object actions"
      style={style}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (!pinned) setFrozenPos(computedPos);
      }}
      onWheel={(e) => {
        const el = e.currentTarget;
        if (el.scrollWidth <= el.clientWidth) return;
        if ((e.target as HTMLElement).closest('.opt-slider')) return;
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (delta !== 0) {
          el.scrollLeft += delta;
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      {selectedText && (
        <>
          <FontField value={selectedText} onChange={patchText} />
          <InlineSelect
            label="Weight"
            value={String(selectedText.fontWeight)}
            options={WEIGHT_OPTIONS}
            onChange={(v) => patchText({ fontWeight: Number(v) })}
          />
          <InlineSlider
            label="Size"
            unit="px"
            min={4}
            max={500}
            allowManualOverflow
            value={selectedText.fontSize}
            onChange={(fontSize) => patchText({ fontSize: Math.max(4, Math.min(1000, Math.round(fontSize))) })}
          />
          <InlineColor
            label="Color"
            iconOnly
            value={selectedText.color}
            token={tokenOf(selectedText, 'color')}
            alpha={{ value: selectedText.colorOpacity ?? 1, onChange: (o) => patchText({ colorOpacity: o < 1 ? o : undefined }) }}
            onChange={(c, t, p) => patchText({ ...tokenPatch('color', c, t, p), colorValue: undefined })}
          />
          <InlineSelect
            label="Align"
            value={selectedText.align}
            options={ALIGN_OPTIONS}
            onChange={(align) => patchText({ align })}
          />
        </>
      )}

      {selectedVector && shape && (
        <>
          <PaintSwatch sessionId={sessionId} docId={doc.id} layerId={selectedVector.layerId} shape={shape} side="fill" />
          <PaintSwatch sessionId={sessionId} docId={doc.id} layerId={selectedVector.layerId} shape={shape} side="stroke" />
          <InlineSlider
            label="Width"
            unit="px"
            min={0}
            max={40}
            allowManualOverflow
            value={shape.stroke ? shape.strokeWidth : 0}
            onChange={(v) => patchShape(sessionId, doc.id, selectedVector.layerId, shape.id, v > 0 ? { strokeWidth: v, ...(shape.stroke ? {} : { stroke: '#ffffff' }) } : { stroke: null, strokeWidth: 0 })}
          />
          {isRect ? (
            <InlineSlider
              label="Radius"
              unit="px"
              min={0}
              max={Math.max(1, Math.round(Math.min(Math.abs(shape.w), Math.abs(shape.h)) / 2) || 200)}
              allowManualOverflow
              value={rectRadius}
              onChange={(rx) => patchShape(sessionId, doc.id, selectedVector.layerId, shape.id, { rx, ry: rx, radius: rx })}
            />
          ) : (
            <button
              type="button"
              className="opt"
              onClick={() => editShape(doc.id, selectedVector.layerId, shape.id)}
              data-tip="Edit vector nodes and handles"
            >
              Edit nodes
            </button>
          )}
        </>
      )}

      {isMulti && (
        <>
          <EditOps sessionId={sessionId} doc={doc} alignOnly />
          <BooleanOps sessionId={sessionId} doc={doc} />
        </>
      )}

      {selectedRaster && (
        <>
          <button
            type="button"
            className="opt ctx-act-primary"
            onClick={() => openPanel('props')}
            data-tip="Open Photo Develop adjustments"
          >
            <SlidersHorizontal size={13} aria-hidden="true" />
            <span>Develop</span>
          </button>
          <button
            type="button"
            className="opt"
            onClick={() => setUi({ designerCropActive: true, designerBeforeAfter: false })}
            data-tip="Live crop on canvas (C)"
          >
            <Crop size={13} aria-hidden="true" />
            <span>Crop</span>
          </button>
          <button
            type="button"
            className="opt"
            onClick={() => openPanel('ai', 'remove_bg')}
            data-tip="Remove background via AI Operations"
          >
            <Sparkles size={13} aria-hidden="true" />
            <span>Remove BG</span>
          </button>
          <button
            type="button"
            className="opt"
            onClick={() => openPanel('ai', 'remove_object')}
            data-tip="Remove object via AI Operations"
          >
            <Eraser size={13} aria-hidden="true" />
            <span>Remove object</span>
          </button>
        </>
      )}

      <span className="ctx-strip-sep" aria-hidden="true" />
      <button
        type="button"
        className={`opt ctx-strip-pin${pinned ? ' is-pinned' : ''}`}
        aria-label={pinned ? 'Unpin contextual strip' : 'Pin contextual strip'}
        aria-pressed={pinned}
        data-tip={pinned ? 'Unpin · follow selection' : 'Pin strip at top (anti-palm)'}
        onClick={togglePin}
      >
        {pinned ? <PinOff size={13} aria-hidden="true" /> : <Pin size={13} aria-hidden="true" />}
      </button>
    </div>
  );
}
