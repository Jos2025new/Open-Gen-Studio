import { objectGroupKey } from './objectGroupKeys';
import { toast, saveNow, setUi, useStore } from '../../store/store';
import type { DesignDoc } from '../../engine/types';
import type { DesignTool } from '../../engine/design/rules';
import { deletePicks, lockedPickLayer, pickGroups } from '../../engine/design/multiObjectOps';
import { objectPicks, setObjectPick, useShapeEdit } from '../../engine/design/objectSelection';
import { nudgePicks } from '../../engine/design/nudge';
import { groupLayers } from '../../engine/design/groups';
import { layerSelection } from '../../engine/design/selection';
import { clearSelected, getSelection, invertSelection, selectAll, selectionToLayer, setSelection } from '../../engine/design/pixelSelection';
import { deletePickedNode } from './PathNodes';
import { boardKey } from './boardKey';
import { colorKey } from './colorKeys';
import { SELECT_SHAPES } from '../../engine/design/selectShape';
import { sizeRangeFor, stepBrushSize } from '../../engine/design/brushSizeStep';
import { showValueNotice } from '../../engine/design/valueNotice';
import { deleteLayers, duplicateLayer, mergeDown, redoDoc, undoDoc } from '../../engine/design/actions';
import { duplicateObjects, hasCopiedStyle, pasteStyle } from '../../engine/design/objectClipboard';
import { activeLayer } from '../../engine/design/doc';
import { record } from '../../engine/design/history';
import { toolBlockReason } from '../../engine/design/rules';
import { DESIGN_EXPORT_KEY, DESIGN_TOOL_KEYS } from '../../engine/shortcuts';
import { applyBoolean } from '../../engine/design/shapeBuilder';
import { applyClipMask } from '../../engine/design/clipMask';
import type { BoolOp } from '../../engine/design/shapeBoolean';
import type { UiState } from '../../store/store';
import { STACK_OPS, type StackOp } from '../../engine/design/stackOrder';
import { restackSelection } from '../../engine/design/stackOrderActions';

const BOOLEAN_KEYS: Record<string, BoolOp> = { u: 'union', s: 'subtract', i: 'intersect', e: 'exclude' };

const STACK_KEYS: Record<string, StackOp> = Object.fromEntries(STACK_OPS.map((s) => [s.key, s.op]));

const SHAPE_NAMES: Record<string, string> = { rect: 'Rectangle', ellipse: 'Ellipse', lasso: 'Lasso', polygon: 'Polygon', wand: 'Magic wand' };

const ARROW_STEP: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** Objects picked on the canvas in a layer that still has them. */
function pickedHere(doc: DesignDoc): boolean {
  return pickGroups(doc, objectPicks(doc.id)).length > 0;
}

/**
 * The Designer's keyboard shortcuts (undo, delete, nudge, tool keys…). The full workspace listens on the window;
 * Studio's embedded Designer calls it only while focus is inside the board and passes `tools`: the tool keys it
 * may switch to (and no ruler toggle), so a key never opens a tool its board does not show.
 */
export function designerKey(e: KeyboardEvent, sessionId: string, doc: DesignDoc | undefined, tools?: ReadonlySet<DesignTool>): void {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); void saveNow().catch(() => undefined); return; }
  if (!doc || !boardKey(e)) return;
  const layer = activeLayer(doc);
  const k = e.key.toLowerCase();
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.shiftKey && !e.altKey && k === DESIGN_EXPORT_KEY) {
    e.preventDefault();
    window.dispatchEvent(new Event('ogs:designer-export'));
    return;
  }
  // `[` and `]` (AltGr on a Spanish keyboard, which Windows reports as Ctrl+Alt): the brush or eraser size, read from `key`, not `code`.
  const altGr = Boolean(e.getModifierState?.('AltGraph'));
  const ui = useStore.getState().ui;
  if ((e.key === '[' || e.key === ']') && (altGr || (!mod && !e.altKey)) && (ui.tool === 'brush' || ui.tool === 'eraser') && (!tools || tools.has(ui.tool))) {
    e.preventDefault();
    const size = stepBrushSize(ui.brush.size, e.key === ']' ? 1 : -1);
    setUi({ brush: { ...ui.brush, size, sizeRange: sizeRangeFor(size, ui.brush.sizeRange) } });
    showValueNotice(`${ui.tool === 'eraser' ? 'Eraser' : 'Brush'} size ${size} px`);
    return;
  }
  if (!tools && !mod && !e.altKey && !e.shiftKey && k === 'c') {
    e.preventDefault();
    if (e.repeat) return;
    setUi({ designerCropActive: !ui.designerCropActive, designerBeforeAfter: false });
    return;
  }
  if (!tools && !mod && !e.altKey && !e.shiftKey && e.key === '\\') {
    if (ui.designerBeforeAfter) {
      e.preventDefault();
      if (e.repeat) return;
      setUi({ designerBeforeAfter: false });
      return;
    }
    if (layer?.type === 'raster' && Boolean(layer.develop)) {
      e.preventDefault();
      if (e.repeat) return;
      setUi({ designerBeforeAfter: true, designerCropActive: false });
      return;
    }
  }
  // Ctrl/Cmd + `=` / `+` zoom in, `-` zoom out, `0` fit (the buttons' events); numpad keys by `code`. Always cancelled: the browser would zoom the page.
  const zoomKey = e.code === 'NumpadAdd' ? '+' : e.code === 'NumpadSubtract' ? '-' : e.code === 'Numpad0' ? '0' : e.key;
  if (mod && !e.altKey && (zoomKey === '=' || zoomKey === '+' || zoomKey === '-' || zoomKey === '0')) {
    e.preventDefault();
    if (zoomKey === '0') window.dispatchEvent(new Event('ogs:designer-fit'));
    else window.dispatchEvent(new CustomEvent('ogs:designer-zoom', { detail: zoomKey === '-' ? 0.8 : 1.25 }));
    return;
  }
  // While Live crop is active, keep canvas shortcuts (undo, delete, arrows, tool switches) from mutating the layer behind the overlay.
  if (!tools && ui.designerCropActive) return;
  if (mod && (k === 'z' || k === 'y')) {
    // Ctrl+Z undo; Ctrl+Shift+Z and Ctrl+Y redo.
    e.preventDefault();
    (e.shiftKey || k === 'y' ? redoDoc : undoDoc)(sessionId, doc.id);
  } else if (mod && e.altKey && !e.shiftKey && BOOLEAN_KEYS[e.code?.startsWith('Key') ? e.code.slice(3).toLowerCase() : k]) {
    // Ctrl+Alt+U / S / I / E: Union, Subtract, Intersect, Exclude on the picked shapes (Ctrl+E, merge down, has no Alt).
    e.preventDefault();
    applyBoolean(sessionId, doc.id, BOOLEAN_KEYS[e.code?.startsWith('Key') ? e.code.slice(3).toLowerCase() : k]);
  } else if (mod && !e.shiftKey && !altGr && (e.code === 'Digit7' || e.code === 'Numpad7')) {
    // Ctrl+7 makes a clipping mask of the picked shapes (the top one clips), Ctrl+Alt+7 releases it (Illustrator).
    // By the physical key; AltGr+7 (a «{» on a Spanish keyboard) is typing, never a release.
    e.preventDefault();
    applyClipMask(sessionId, doc.id, e.altKey ? 'release' : 'top');   // says why when it cannot
  } else if (!mod && !e.altKey && e.shiftKey && k === 'm' && (!tools || tools.has('shapeBuilder'))) {
    e.preventDefault();
    setUi({ tool: 'shapeBuilder' });
  } else if (!mod && !e.altKey && e.shiftKey && k === 'k' && (!tools || tools.has('knife'))) {
    e.preventDefault();
    setUi({ tool: 'knife' });
  } else if (!tools && !mod && !e.altKey && e.shiftKey && k === 'r') {
    e.preventDefault();
    setUi({ rulers: !useStore.getState().ui.rulers });
  } else if (!mod && !e.altKey && !e.shiftKey && STACK_KEYS[e.key] && ui.tool === 'move') {
    // Home / PageUp / PageDown / End: the selection to front, one place forward, one place backward, to back.
    // Cancelled even when nothing can move: the key must never scroll a panel instead.
    e.preventDefault();
    restackSelection(sessionId, doc.id, STACK_KEYS[e.key]);
  } else if (mod && k === 'g' && objectGroupKey(sessionId, doc, e.shiftKey)) {
    // Ctrl+G / Ctrl+Shift+G on picked shapes: group / ungroup them inside their layer (SVG <g>).
    e.preventDefault();
  } else if (mod && k === 'g') {
    // Ctrl+G: the selected layers into a folder.
    e.preventDefault();
    const ids = layerSelection(doc.id, doc.activeLayerId, doc.layers.map((l) => l.id));
    if (ids.length < 2) toast('Select two or more layers (Ctrl or Shift-click) to group them.', 'info');
    else groupLayers(sessionId, doc.id, ids);
  } else if (mod && k === 'e' && !e.shiftKey && doc.activeLayerId) {
    // Ctrl+E: merge the active layer down, as in Photoshop, Krita and SAI.
    e.preventDefault();
    void mergeDown(sessionId, doc.id, doc.activeLayerId);
  } else if (mod && e.altKey && !e.shiftKey && !altGr && (e.code === 'KeyV' || k === 'v')) {
    // Ctrl+Alt+V: paste all the copied properties on the picked shapes (Figma).
    e.preventDefault();
    if (hasCopiedStyle()) pasteStyle(sessionId, doc.id);
  } else if (mod && !e.altKey && !e.shiftKey && k === 'd') {
    // Ctrl+D: duplicate the picked shapes, repeating the last duplicate's move (Illustrator, Figma, Affinity); none picked: the active layer.
    e.preventDefault();
    if (pickedHere(doc)) { if (!duplicateObjects(sessionId, doc.id)) toast('The picked shapes are locked.', 'info'); }
    else if (doc.activeLayerId) duplicateLayer(sessionId, doc.id, doc.activeLayerId);
  } else if ((mod && e.shiftKey && !e.altKey && k === 'a') || (!mod && !e.altKey && e.key === 'Escape' && !e.defaultPrevented && !useShapeEdit.getState().byDoc[doc.id] && (getSelection(doc.id) || pickedHere(doc)))) {
    // Ctrl+Shift+A or Esc: deselect the pixel selection and the picked shapes. Esc is not cancelled: the other Esc
    // listeners (a drawer, a menu) still take it.
    if (mod) e.preventDefault();
    if (getSelection(doc.id)) { record(doc); setSelection(doc.id, null); }
    setObjectPick(doc.id, null);
  } else if (mod && (k === 'a' || k === 'j' || (k === 'i' && e.shiftKey))) {
    // Pixel selection: all, to a new layer, invert.
    e.preventDefault();
    if (k !== 'j') record(doc);
    if (k === 'a') selectAll(doc);
    else if (k === 'i') invertSelection(doc);
    else { const err = selectionToLayer(sessionId, doc); if (err) toast(err, 'error'); }
  } else if (!e.altKey && !e.shiftKey && (e.key === 'Delete' || e.key === 'Backspace') && deletePickedNode(sessionId, doc.id, mod ? 'line' : 'auto')) {
    // Editing a path with a node picked: Delete removes that node keeping the shape, Ctrl+Delete joins its
    // neighbours straight (Inkscape); never the layer (PathNodes.tsx).
    e.preventDefault();
  } else if (!e.altKey && ((!mod && (e.key === 'Delete' || e.key === 'Backspace')) || (mod && k === 'x')) && getSelection(doc.id)) {
    // With a selection, Delete (or Ctrl+X, handled by cut) erases its pixels instead of deleting the layer.
    if (mod) return;
    e.preventDefault();
    const err = clearSelected(sessionId, doc);
    if (err) toast(err, 'error');
  } else if (!e.altKey && ((!mod && (e.key === 'Delete' || e.key === 'Backspace')) || (mod && k === 'x')) && pickedHere(doc)) {
    // Objects picked on the canvas (strokes, shapes): Delete, Backspace or Ctrl+X remove just them, not the layer.
    e.preventDefault();
    // Picks may span layers: each object goes from its own layer, in one undo step.
    deletePicks(sessionId, doc.id, doc, objectPicks(doc.id));
    setObjectPick(doc.id, null);
  } else if (!mod && !e.altKey && ARROW_STEP[e.key] && !useShapeEdit.getState().byDoc[doc.id] && layer) {
    // Arrow keys move the picked objects (strokes, shapes; 1 px, Shift 10 px). Nothing picked: they pan the view.
    // Path-node editing keeps its own arrows (PathNodes.tsx).
    e.preventDefault();
    const [ux, uy] = ARROW_STEP[e.key];
    const k = e.shiftKey ? 10 : 1;
    if (pickedHere(doc)) { if (!nudgePicks(sessionId, doc.id, objectPicks(doc.id), ux * k, uy * k)) toast(`"${lockedPickLayer(doc, objectPicks(doc.id))?.name ?? layer.name}" is locked. Unlock it to move it.`, 'info'); }
    else window.dispatchEvent(new CustomEvent('ogs:pan', { detail: { ux, uy, shift: e.shiftKey } }));
  } else if (!mod && !e.altKey && (e.key === 'Delete' || e.key === 'Backspace') && layer) {
    // Delete or Backspace: every picked layer at once (one undo step); locked ones stay. Holding the key does not
    // repeat it: each repeat took the next layer, and one undo then brought back only the last one deleted.
    e.preventDefault();
    if (e.repeat) return;
    const ids = layerSelection(doc.id, doc.activeLayerId, doc.layers.map((l) => l.id));
    const kept = deleteLayers(sessionId, doc.id, ids);
    if (kept) toast(kept === ids.length ? `"${layer.name}" is locked. Unlock it to delete it.` : `${kept} locked layer${kept === 1 ? '' : 's'} kept.`, 'info');
  } else if (!tools && !mod && !e.altKey && !e.shiftKey && k === 'n') {
    e.preventDefault();
    if (e.repeat) return;
    window.dispatchEvent(new Event('ogs:designer-toggle-n-panel'));
  } else if (!mod && !e.altKey && !e.shiftKey && DESIGN_TOOL_KEYS[e.key.toLowerCase()]) {
    const tool = e.key.toLowerCase() === 'p' && tools && !tools.has('bezier') ? 'lineart' : DESIGN_TOOL_KEYS[e.key.toLowerCase()];
    if (tool === 'select' && ui.tool === 'select' && (!tools || tools.has('select'))) {
      // M while already in Select cycles its shape: rectangle, ellipse, lasso, polygon, magic wand.
      e.preventDefault();
      if (e.repeat) return;
      const next = SELECT_SHAPES[(SELECT_SHAPES.indexOf((ui.selectShape ?? 'rect') as (typeof SELECT_SHAPES)[number]) + 1) % SELECT_SHAPES.length];
      setUi({ selectShape: next } as Partial<UiState>);
      showValueNotice(`Select: ${SHAPE_NAMES[next]}`);
      return;
    }
    if ((!tools || tools.has(tool)) && !toolBlockReason(tool, layer)) { e.preventDefault(); setUi({ tool }); }
  } else colorKey(e);
}
