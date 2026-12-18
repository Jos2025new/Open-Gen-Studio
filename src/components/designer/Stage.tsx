import { hasCameraTransform, normalizeAngle, stageCanvasPadding, unprojectViewportPoint } from '../../engine/design/viewCoordinates';
import { canDragGuides } from './drawGuides';
import { useEffect, useRef, useState } from 'react';
import type { Layer, TextLayer } from '../../engine/types';
import { ContextualActionStrip } from './ContextualActionStrip';
import { StageContextMenu } from './StageContextMenu';
import { endDragPreview } from '../../engine/design/render';
import { activeLayer } from '../../engine/design/doc';
import { snapIdleStop } from './snapIdle';
import { SnapIndicator } from './SnapIndicator';
import { AgentGlow } from './AgentGlow';
import { StageEditHint, StageHint } from './StageEditHint';
import { StrokeRulerOverlay } from './StrokeRulerOverlay';
import { ShapeKnots } from './ShapeKnots';
import { handleCursor } from './stageSprites';
import { GradientKnots } from './ShapeHandles';
import { TextEditor } from './TextEditor';
import type { DesignTool } from '../../engine/design/rules';
import { getDoc, patchLayer, placeAsset, redoDoc, undoDoc } from '../../engine/design/actions';
import { canRedo, canUndo } from '../../engine/design/history';
import { createTouchGestureTracker } from './touchGestures';
import { setUi, toast, useStore } from '../../store/store';
import { SampleLoupe } from './SampleLoupe';
import { guideAt, type GuideAxis } from '../../engine/design/guides';
import { GuideContextMenu } from './GuideContextMenu';
import { DocPageActions } from './DocPageActions';
import { PageEditOverlay } from './PageEditOverlay';
import { PagesStrip } from './PagesStrip';
import { activePageOf, hasMultiplePages, pageAtPoint } from '../../engine/design/pages';
import { selectPageAction } from '../../engine/design/pageOps';
import { getSelection } from '../../engine/design/pixelSelection';
import { SelectCursor } from './SelectCursor';
import { markDown } from '../../engine/design/modifierGate';
import { BrushCursor } from './BrushCursor';
import { useStageState, type StageProps } from './stageState';
import { useStageCanvas } from './stageCanvas';
import { getDesignerTool, moveGesture, releaseGesture } from './tools/registry';
import { beginPan } from './tools/hand';
import { trySample } from './tools/eyedropper';
import { Ruler } from './StageRuler';
import { pickUnderPointer } from './stageContextPick';
import { CropOverlay } from './CropOverlay';
import { useViewportDisplay } from '../../lib/viewportDisplay';

/** `board`: Studio's embedded Designer: the box whose focus gates the keys, and the room the fit leaves at the bottom. */
export function Stage(props: StageProps) {
  const tool = useStore((s) => s.ui.tool);
  const cropActive = useStore((s) => Boolean(s.ui.designerCropActive));
  const beforeAfter = useStore((s) => Boolean(s.ui.designerBeforeAfter));
  const editingPages = useStore((s) => Boolean(s.ui.editingPages));
  const stageBg = useStore((s) => s.ui.stageBg ?? null);
  const vpDisplay = useViewportDisplay();
  const overlays = props.board || vpDisplay.overlays;
  const descriptor = getDesignerTool(tool);
  const { objectEditing, overlay: ToolOverlay } = descriptor;
  const state = useStageState(props, tool, !!objectEditing);
  const touchGestures = useRef(createTouchGestureTracker());
  const {
    sessionId, doc, wrapRef, canvasRef, view, size, wheel, cursor, drag, spaceDown,
    editingText, setEditingText, ctrlAtDown, rulers, guidesShown, guidesLocked, guideHover, setGuideHover,
    guidePreview, setGuidePreview, hoverHandle, setHoverHandle, loupe, guideLines, active, blocked, tBox,
    selectedCurve, shapeEditing, editLayers, editMarquee, handleMode, toDoc, lineartMode, altDown, scrubbingZoom, bezier,
  } = state;
  useStageCanvas(state, descriptor);
  useEffect(() => {
    if (!props.board && beforeAfter && !doc.layers.some((l) => l.type === 'raster' && Boolean(l.develop))) {
      setUi({ designerBeforeAfter: false });
    }
  }, [props.board, beforeAfter, doc.layers]);
  const [dragging, setDragging] = useState(false);
  // ---------------------------------------------------------------------------
  // ---------------------------------------------------------------------------
  const onPointerDown = (e: React.PointerEvent) => {
    touchGestures.current.onDown(e, Boolean(drag.current));
    if (e.pointerType === 'touch' && (touchGestures.current.shouldRejectTouchPaint(e.pointerType, e.timeStamp) || touchGestures.current.touchCount() >= 2)) {
      return;
    }
    ctrlAtDown.current = e.ctrlKey || e.metaKey;
    markDown(e);
    if (editingText) return;
    cursor.move(e);
    const p = toDoc(e.clientX, e.clientY);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    if (descriptor.pan || spaceDown || e.button === 1) return beginPan(state, e);
    if (e.button !== 0) return;
    let current = getDoc(sessionId, doc.id);
    if (!current) return;
    if (hasMultiplePages(current) && touchGestures.current.touchCount() < 2) {
      const hitPage = pageAtPoint(current, p.x, p.y);
      if (hitPage && hitPage.id !== activePageOf(current).id) {
        selectPageAction(sessionId, doc.id, hitPage.id);
        current = getDoc(sessionId, doc.id) ?? current;
      }
    }

    if (trySample(state, current, p, e)) return;
    // Edit tool on a guide: drag it (back onto its ruler removes it).
    if (canDragGuides(tool, guidesShown, guidesLocked)) {
      const r = (wrapRef.current ?? canvasRef.current)!.getBoundingClientRect();
      const local = unprojectViewportPoint({ x: e.clientX, y: e.clientY }, r, view);
      const px = local.x, py = local.y;
      for (const axis of ['x', 'y'] as const) {
        const index = (current.guides?.[axis] ?? []).findIndex((at) => Math.abs((axis === 'x' ? view.x + at * view.zoom - px : view.y + at * view.zoom - py)) <= 4);
        if (index >= 0) {
          drag.current = { kind: 'guide', axis, index, at: current.guides![axis][index] };
          setGuidePreview({ axis, index, at: current.guides![axis][index] });
          return;
        }
      }
    }

    descriptor.down?.({ state, current, act: activeLayer(current), p, e });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    touchGestures.current.onMove(e);
    const p = toDoc(e.clientX, e.clientY);
    cursor.move(e);
    const d = drag.current;
    if (!d) descriptor.hover?.({ state, p, e });
    if (!d && canDragGuides(tool, guidesShown, guidesLocked)) {
      const near = (axis: GuideAxis) => (doc.guides?.[axis] ?? []).some((at) => Math.abs((axis === 'x' ? p.x : p.y) - at) * view.zoom <= 4);
      const over = near('x') ? 'x' : near('y') ? 'y' : null;
      if (over !== guideHover) setGuideHover(over);
    }
    if (!d) return;
    if (!dragging) setDragging(true);
    moveGesture(state, d, p, e, onPointerMove);
  };

  const onPointerUp = (e?: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (dragging) setDragging(false);
    snapIdleStop();
    endDragPreview();
    if (e) {
      const gesture = touchGestures.current.onUp(e, Boolean(d));
      if (gesture === 'undo' && canUndo(doc.id)) {
        undoDoc(sessionId, doc.id);
        toast('Undo', 'info');
      } else if (gesture === 'redo' && canRedo(doc.id)) {
        redoDoc(sessionId, doc.id);
        toast('Redo', 'info');
      }
    }
    if (!d) return;

    releaseGesture(state, d, e);
  };

  const onPointerCancel = (e?: React.PointerEvent) => {
    if (drag.current?.kind === 'bezier') bezier.cancel();
    if (e) touchGestures.current.onCancel(e);
    onPointerUp(undefined);
  };

  const onWheel = (e: React.WheelEvent) => wheel.wheel(e, (wrapRef.current ?? canvasRef.current)!.getBoundingClientRect());

  // Native listener on the untransformed stage wrapper so rotated corner zones also prevent browser page zoom.
  useEffect(() => {
    const el = wrapRef.current ?? canvasRef.current;
    if (!el) return;
    const stop = (e: Event) => e.preventDefault();
    el.addEventListener('wheel', stop, { passive: false });
    return () => el.removeEventListener('wheel', stop);
  }, []);


  const onDoubleClick = (e: React.MouseEvent) => descriptor.doubleClick?.(state, e);
  const cursorStyle = drag.current?.kind === 'xform' && drag.current.op === 'rotate' ? 'grabbing'
    : scrubbingZoom ? 'ns-resize'
    : hoverHandle && objectEditing ? handleCursor(hoverHandle)
    : guidePreview || (guideHover && objectEditing) ? ((guidePreview?.axis ?? guideHover) === 'x' ? 'col-resize' : 'row-resize')
    : spaceDown ? 'grab'
    : descriptor.cursor?.(blocked, altDown) ?? 'crosshair';
  const editingLayer = editingText ? (doc.layers.find((l) => l.id === editingText) as TextLayer | undefined) : undefined;

  const cameraActive = hasCameraTransform(view);
  const canvasPad = stageCanvasPadding(size, view);
  const viewportStyle = cameraActive
    ? { transform: `rotate(${normalizeAngle(view.rotate)}deg) scale(${view.flipX ? -1 : 1}, ${view.flipY ? -1 : 1})` }
    : undefined;

  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; object?: boolean } | null>(null);
  const [guideMenu, setGuideMenu] = useState<{ x: number; y: number; guide: { axis: GuideAxis; index: number } | null } | null>(null);
  useEffect(() => { setCtxMenu(null); setGuideMenu(null); }, [doc.id, active?.id]);

  return (
    <div
      ref={wrapRef}
      className="stage"
      style={{ cursor: cursorStyle, ...(stageBg ? { background: stageBg } : {}) }}
      onWheel={onWheel}
      onContextMenu={(e) => {
        if (props.board || editingText || cropActive) return;
        const g = guidesShown && !cameraActive ? guideAt(doc.guides, toDoc(e.clientX, e.clientY), view.zoom) : null;
        if (g) { e.preventDefault(); setGuideMenu({ x: e.clientX, y: e.clientY, guide: g }); return; }
        if (!active) return;
        e.preventDefault();
        setCtxMenu({ x: e.clientX, y: e.clientY, object: pickUnderPointer(doc, toDoc(e.clientX, e.clientY)) });
      }}
      onPointerDown={(e) => { if (e.target === wrapRef.current) onPointerDown(e); }}
      onPointerMove={(e) => { if (e.target === wrapRef.current) onPointerMove(e); }}
      onPointerUp={(e) => { if (e.target === wrapRef.current) onPointerUp(e); }}
      onPointerCancel={(e) => { if (e.target === wrapRef.current) onPointerCancel(e); }}
      onPointerLeave={() => { cursor.leave(); setHoverHandle(null); }}
      onDoubleClick={(e) => { if (e.target === wrapRef.current) onDoubleClick(e); }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('application/x-ogs-asset')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={(e) => {
        const assetId = e.dataTransfer.getData('application/x-ogs-asset');
        if (!assetId) return;
        e.preventDefault();
        void placeAsset(sessionId, doc.id, assetId, doc.layers.length ? 'new' : 'base');
      }}
    >
      <div className="stage-viewport" style={viewportStyle}>
      <canvas
        ref={canvasRef}
        className="stage-canvas"
        style={{
          position: canvasPad ? 'absolute' : undefined,
          left: canvasPad ? -canvasPad : undefined,
          top: canvasPad ? -canvasPad : undefined,
          width: size.w + canvasPad * 2,
          height: size.h + canvasPad * 2,
          cursor: cursorStyle,
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={() => { cursor.leave(); setHoverHandle(null); }}
        onDoubleClick={onDoubleClick}
      />
      {overlays && (
        <>
          <BrushCursor point={cursor.point} view={view} indicator={cursor.indicator} />
          <SelectCursor tool={tool} point={cursor.point} view={view} mods={cursor.mods} />
          <SampleLoupe ref={loupe} />
          <StrokeRulerOverlay view={view} docId={doc.id} placing={descriptor.placeStrokeRuler} />
          {objectEditing && (!editLayers || shapeEditing) && <ShapeKnots view={view} sessionId={sessionId} doc={doc} />}
          {ToolOverlay && <ToolOverlay view={view} sessionId={sessionId} doc={doc} state={state} />}
          {objectEditing && !editLayers && <GradientKnots view={view} sessionId={sessionId} doc={doc} />}
          <SnapIndicator view={view} measures={guideLines.m} alignments={guideLines.a} />
          <AgentGlow view={view} doc={doc} />
          {cropActive && !props.board ? <CropOverlay sessionId={sessionId} doc={doc} view={view} /> : null}
        </>
      )}
      {beforeAfter && !props.board ? <div className="stage-before-badge" role="status" aria-live="polite">Original (Before)</div> : null}
      {editingLayer ? (
        <TextEditor
          layer={editingLayer}
          view={view}
          onDone={(text) => {
            setEditingText(null);
            if (text !== editingLayer.text) patchLayer(sessionId, doc.id, editingLayer.id, { text } as Partial<Layer>);
          }}
        />
      ) : null}
      </div>
      {overlays && !props.board && !editingText && !editMarquee && !cropActive && (
        <ContextualActionStrip
          sessionId={sessionId}
          doc={doc}
          view={view}
          size={size}
          tBox={tBox}
          dragging={dragging}
        />
      )}
      {overlays && rulers && !cameraActive && (['top', 'left'] as const).map((side) => (
        <Ruler key={side} side={side} view={view} size={size} guides={doc.guides} pageOrigin={side === 'top' ? activePageOf(doc).x : activePageOf(doc).y}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            const p = toDoc(e.clientX, e.clientY);
            // The top ruler makes horizontal guides (y), the left one vertical guides (x).
            const axis: GuideAxis = side === 'top' ? 'y' : 'x';
            drag.current = { kind: 'guide', axis, at: axis === 'x' ? p.x : p.y };
            setGuidePreview({ axis, at: drag.current.at });
          }}
          onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
          onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setGuideMenu({ x: e.clientX, y: e.clientY, guide: null }); }}
        />
      ))}
      {overlays && !props.board && !cameraActive && <DocPageActions sessionId={sessionId} doc={doc} view={view} size={size} />}
      {overlays && !props.board && !cameraActive && !editingPages && hasMultiplePages(doc) && (
        <div className={`stage-pages-bar${rulers ? ' is-with-rulers' : ''}`} onPointerDown={(e) => e.stopPropagation()}>
          <PagesStrip sessionId={sessionId} doc={doc} />
        </div>
      )}
      {overlays && !props.board && !cameraActive && editingPages && <PageEditOverlay sessionId={sessionId} doc={doc} view={view} />}
      {objectEditing && getSelection(doc.id) ? <StageHint id="move-region">Drag inside the pixel selection to extract and move it · vectors stay editable</StageHint> : objectEditing && selectedCurve ? <StageHint id="curve-points">Drag points to edit · Click away to move again</StageHint> : descriptor.curveHandles === 'edit' && lineartMode === 'edit' ? <StageHint id="lineart-edit">Select a stroke · Drag its points · Influence controls the bend</StageHint> : null}
      {objectEditing ? <StageEditHint doc={doc} shapeEditing={shapeEditing} marquee={Boolean(editMarquee)}
        layersEmpty={editLayers && !tBox} canShowHandles={!getSelection(doc.id) && !selectedCurve && Boolean(tBox) && drag.current?.kind !== 'xform'}
        handleMode={handleMode} canShowObjects={!getSelection(doc.id) && drag.current?.kind !== 'xform' && !editLayers} active={active} /> : null}
      {blocked && descriptor.showBlockReason ? <div className="stage-hint">{blocked}</div> : null}
      {guideMenu && !props.board && <GuideContextMenu sessionId={sessionId} doc={doc} at={guideMenu} guide={guideMenu.guide} onClose={() => setGuideMenu(null)} />}
      {ctxMenu && active && !props.board && (
        <StageContextMenu
          sessionId={sessionId}
          doc={doc}
          layer={active}
          at={ctxMenu}
          object={ctxMenu.object}
          onClose={() => setCtxMenu(null)}
        />
      )}
    </div>
  );
}

export type { DesignTool };
