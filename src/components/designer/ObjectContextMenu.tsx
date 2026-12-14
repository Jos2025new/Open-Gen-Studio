import { useState } from 'react';
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal, AlignStartVertical, ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, BoolUnion, Eye, EyeOff, Lock, MousePointerClick, TrianglesCenterlineDashedHorizontal, TrianglesCenterlineDashedVertical, Unlock, ClipboardCopy, Copy, Group, Image as ImageIcon, Layers as LayersIcon, Crop, Library, Shapes, Ungroup, type LucideIcon } from '../ui/icons';
import type { DesignDoc } from '../../engine/types';
import { setUi, toast, useStore } from '../../store/store';
import { MenuItem } from '../ui/primitives';
import { applyBoolean } from '../../engine/design/shapeBuilder';
import { BOOL_OPS, divideObjectsBelow, isFillable } from '../../engine/design/shapeBoolean';
import { createLiveBoolean, expandLiveBoolean, releaseLiveBoolean, setLiveBooleanOp, type LiveBoolOp } from '../../engine/design/liveBoolean';
import { clearPlaceholder, markPlaceholder } from '../../engine/design/placeholders';
import { clearLayerFadeMask, FADE_MASK_PRESETS, setLayerFadeMask } from '../../engine/design/gradientMask';
import { guidesFromBox } from '../../engine/design/layoutGrid';
import { GUIDES_LOCKED, guidesLocked } from '../../engine/design/guides';
import { mutateDoc } from '../../engine/design/docActions';
import { shapeBox, unionBox } from '../../engine/design/doc';
import { applyClipMask, clipRefusal } from '../../engine/design/clipMask';
import { tidyClips } from '../../engine/design/clipGeometry';
import { restackSelection } from '../../engine/design/stackOrderActions';
import type { StackOp } from '../../engine/design/stackOrder';
import { objectPicks, onlyPick, pickedCount, setObjectPicks } from '../../engine/design/objectSelection';
import { patchLayer } from '../../engine/design/actions';
import { alignPicks, patchPickedShapes, turnPicks } from '../../engine/design/multiObjectOps';
import type { AlignTo } from '../../engine/design/transform';
import { findShapesByLook, looksOfPicks, refsToPicks } from '../../engine/design/shapeSameLook';
import { setLayerPicks } from '../../engine/design/selection';
import { newestImages } from '../../engine/design/newestImages';
import { copyStyle, hasCopiedStyle, pasteStyle, pickedVectorShapes, type StylePart } from '../../engine/design/objectClipboard';
import { copyPicksAsPng, replaceWithAsset, savePicksAsAsset } from '../../engine/design/objectMenuActions';
import { objectGroupKey } from './objectGroupKeys';
import { MenuSub } from './MenuSub';
import { copyPickedObjects, pasteFromSystemClipboard } from './designerClipboard';
import { BOOL_ICONS } from './BooleanOps';

/** «Paste properties» parts (Figma's split); Ctrl+Alt+V pastes All. */
const STYLE_PARTS: Array<{ part: StylePart; label: string }> = [
  { part: 'all', label: 'All' }, { part: 'fill', label: 'Fill' }, { part: 'stroke', label: 'Stroke' }, { part: 'effects', label: 'Effects' }, { part: 'text', label: 'Text' },
];
const ALIGN: Array<{ to: AlignTo; label: string; icon: LucideIcon }> = [
  { to: 'left', label: 'Align left', icon: AlignStartVertical }, { to: 'center', label: 'Center horizontally', icon: AlignCenterVertical },
  { to: 'right', label: 'Align right', icon: AlignEndVertical }, { to: 'top', label: 'Align top', icon: AlignStartHorizontal },
  { to: 'middle', label: 'Center vertically', icon: AlignCenterHorizontal }, { to: 'bottom', label: 'Align bottom', icon: AlignEndHorizontal },
];
/** Change object… lists this many images (the session's first, newest first) before «More…». */
const CHANGE_LIST = 12;

const STACK: Array<{ op: StackOp; label: string; icon: LucideIcon }> = [
  { op: 'front', label: 'Bring to front', icon: ArrowUpToLine },
  { op: 'forward', label: 'Bring forward', icon: ArrowUp },
  { op: 'backward', label: 'Send backward', icon: ArrowDown },
  { op: 'back', label: 'Send to back', icon: ArrowDownToLine },
];

/**
 * The menu of picked shapes (right-click on an object): Arrange, then (two or more picked) Clipping, Boolean and
 * Group, then Copy, Change object and Save to Assets; then Flip, Align, Select same, Lock and Hide (the object or its layer,
 * like StageContextMenu). Every entry runs an engine action, one undo step each.
 */
export function ObjectMenuItems({ sessionId, doc, subLeft, run }: { sessionId: string; doc: DesignDoc; subLeft: boolean; run: (fn: () => void) => void }) {
  const assets = useStore((s) => s.assets);
  const picks = objectPicks(doc.id);
  const hit = pickedVectorShapes(doc, picks);
  const shapes = hit.map((x) => x.shape);
  const many = pickedCount(picks) >= 2;
  const clipped = shapes.some((s) => s.clipBy || s.isClip);
  const grouped = shapes.some((s) => s.groupId);
  const canClip = clipRefusal(doc, picks) === null;
  const locked = hit.some((x) => x.layer.locked);
  const canBool = !locked && shapes.filter(isFillable).length >= 2 && Boolean(onlyPick(picks));
  const [moreImages, setMoreImages] = useState(false);
  const images = newestImages(assets, moreImages ? Infinity : CHANGE_LIST, sessionId), recent = images.list;
  // Lock / Hide layer act on every layer of the picked objects.
  const layers = doc.layers.filter((l) => picks.some((p) => p.layerId === l.id));
  const allLocked = layers.length > 0 && layers.every((l) => l.locked), allHidden = layers.length > 0 && layers.every((l) => !l.visible);
  const layerWord = layers.length === 1 ? `layer "${layers[0].name}"` : `${layers.length} layers`;
  const looks = looksOfPicks(doc, picks);
  const selectSame = () => {
    const found = findShapesByLook(doc, looks);
    if (!found.length) return void toast('No shapes with that stroke cap and join.', 'info', 3000);
    setLayerPicks(doc.id, []);
    setObjectPicks(doc.id, refsToPicks(found));
  };
  const singlePick = onlyPick(picks);
  const sep = <hr className="pc-menu-sep" />;
  return (
    <>
      <MenuSub icon={LayersIcon} label="Arrange" left={subLeft}>
        {STACK.map((s) => <MenuItem key={s.op} icon={s.icon} label={s.label} onClick={() => run(() => { restackSelection(sessionId, doc.id, s.op); })} />)}
      </MenuSub>
      <MenuSub icon={TrianglesCenterlineDashedVertical} label="Transform" left={subLeft} disabled={locked}>
        <MenuItem icon={TrianglesCenterlineDashedVertical} label="Flip horizontal" onClick={() => run(() => turnPicks(sessionId, doc.id, doc, picks, 'flip-h'))} />
        <MenuItem icon={TrianglesCenterlineDashedHorizontal} label="Flip vertical" onClick={() => run(() => turnPicks(sessionId, doc.id, doc, picks, 'flip-v'))} />
        <MenuSub icon={AlignStartVertical} label="Align" left={subLeft}>
          {ALIGN.map((a) => <MenuItem key={a.to} icon={a.icon} label={`${a.label} to ${many ? 'selection' : 'page'}`} onClick={() => run(() => alignPicks(sessionId, doc.id, doc, picks, a.to, many ? 'selection' : 'page'))} />)}
        </MenuSub>
      </MenuSub>
      {(many || clipped || canClip || shapes.length === 1 || layers.length === 1) && (
        <MenuSub icon={BoolUnion} label="Combine & Mask" left={subLeft}>
          {(many || shapes.length === 1) && (
            <MenuSub icon={BoolUnion} label="Boolean" left={subLeft}>
              {many && BOOL_OPS.map((b) => <MenuItem key={b.op} icon={BOOL_ICONS[b.op]} label={b.label} disabled={!canBool} onClick={() => run(() => { applyBoolean(sessionId, doc.id, b.op); })} />)}
              {shapes.length === 1 && singlePick && (
                <MenuItem
                  icon={BoolUnion}
                  label="Divide objects below"
                  disabled={locked || !isFillable(shapes[0])}
                  onClick={() => run(() => {
                    const layer = doc.layers.find((l) => l.id === singlePick.layerId);
                    if (layer?.type !== 'vector') return;
                    const res = divideObjectsBelow(layer.shapes, singlePick.ids[0]);
                    if (typeof res === 'string') { toast(res, 'info', 4000); return; }
                    patchLayer(sessionId, doc.id, layer.id, { shapes: tidyClips(res.shapes) });
                    setObjectPicks(doc.id, [{ layerId: layer.id, ids: res.createdIds }]);
                  })}
                />
              )}
              {many && (['union', 'subtract', 'intersect', 'exclude'] as LiveBoolOp[]).map((op) => (
                <MenuItem
                  key={`live-${op}`}
                  icon={BOOL_ICONS[op]}
                  label={`Live ${op[0].toUpperCase()}${op.slice(1)}`}
                  disabled={!canBool}
                  onClick={() => run(() => {
                    if (!singlePick) return;
                    const layer = doc.layers.find((l) => l.id === singlePick.layerId);
                    if (layer?.type !== 'vector') return;
                    const res = createLiveBoolean(op, shapes);
                    if (typeof res === 'string') { toast(res, 'info', 4000); return; }
                    const set = new Set(singlePick.ids);
                    const idx = layer.shapes.findIndex((s) => set.has(s.id));
                    const next = layer.shapes.filter((s) => !set.has(s.id));
                    next.splice(Math.max(0, idx), 0, res);
                    patchLayer(sessionId, doc.id, layer.id, { shapes: tidyClips(next) });
                    setObjectPicks(doc.id, [{ layerId: layer.id, ids: [res.id] }]);
                  })}
                />
              ))}
              {shapes.length === 1 && shapes[0].liveBoolean && singlePick && (
                <>
                  {(['union', 'subtract', 'intersect', 'exclude'] as LiveBoolOp[])
                    .filter((op) => op !== shapes[0].liveBoolean?.op)
                    .map((op) => (
                      <MenuItem
                        key={`switch-${op}`}
                        icon={BOOL_ICONS[op]}
                        label={`Switch live to ${op[0].toUpperCase()}${op.slice(1)}`}
                        onClick={() => run(() => {
                          const layer = doc.layers.find((l) => l.id === singlePick.layerId);
                          if (layer?.type !== 'vector') return;
                          const res = setLiveBooleanOp(shapes[0], op);
                          if (typeof res === 'string') { toast(res, 'info', 4000); return; }
                          patchLayer(sessionId, doc.id, layer.id, {
                            shapes: layer.shapes.map((s) => (s.id === singlePick.ids[0] ? res : s)),
                          });
                        })}
                      />
                    ))}
                  <MenuItem
                    icon={BoolUnion}
                    label="Expand live boolean"
                    onClick={() => run(() => {
                      const layer = doc.layers.find((l) => l.id === singlePick.layerId);
                      if (layer?.type !== 'vector') return;
                      patchLayer(sessionId, doc.id, layer.id, {
                        shapes: layer.shapes.map((s) => (s.id === singlePick.ids[0] ? expandLiveBoolean(s) : s)),
                      });
                    })}
                  />
                  <MenuItem
                    icon={Ungroup}
                    label="Release live boolean"
                    onClick={() => run(() => {
                      const layer = doc.layers.find((l) => l.id === singlePick.layerId);
                      if (layer?.type !== 'vector') return;
                      const idx = layer.shapes.findIndex((s) => s.id === singlePick.ids[0]);
                      if (idx < 0) return;
                      const released = releaseLiveBoolean(layer.shapes[idx]);
                      const next = [...layer.shapes];
                      next.splice(idx, 1, ...released);
                      patchLayer(sessionId, doc.id, layer.id, { shapes: next });
                      setObjectPicks(doc.id, [{ layerId: layer.id, ids: released.map((s) => s.id) }]);
                    })}
                  />
                </>
              )}
              <MenuItem icon={Shapes} label="Shape Builder" onClick={() => run(() => setUi({ tool: 'shapeBuilder' }))} />
            </MenuSub>
          )}
          {(many || clipped || canClip) && (
            <MenuSub icon={Crop} label="Clipping" left={subLeft} disabled={!canClip && !clipped}>
              <MenuItem icon={Crop} label="Clip with object below" disabled={!canClip} onClick={() => run(() => { applyClipMask(sessionId, doc.id, 'below'); })} />
              {many && <MenuItem icon={Crop} label="Clip with top object" disabled={!canClip} onClick={() => run(() => { applyClipMask(sessionId, doc.id, 'top'); })} />}
              {clipped && <MenuItem icon={Crop} label="Invert clipping" onClick={() => run(() => { applyClipMask(sessionId, doc.id, 'invert'); })} />}
              {clipped && <MenuItem icon={Crop} label="Release clipping" onClick={() => run(() => { applyClipMask(sessionId, doc.id, 'release'); })} />}
            </MenuSub>
          )}
          {layers.length === 1 && (
            <MenuSub icon={Crop} label="Fade mask" left={subLeft} disabled={locked}>
              {(['bottom', 'top', 'right', 'left'] as const).map((dir) => (
                <MenuItem key={dir} icon={Crop} label={`Fade ${dir}`} onClick={() => run(() => mutateDoc(sessionId, doc.id, (d) => setLayerFadeMask(d, layers[0].id, FADE_MASK_PRESETS[dir])))} />
              ))}
              {layers[0].fadeMask && <MenuItem icon={Crop} label="Clear fade mask" onClick={() => run(() => mutateDoc(sessionId, doc.id, (d) => clearLayerFadeMask(d, layers[0].id)))} />}
            </MenuSub>
          )}
        </MenuSub>
      )}
      {many && <MenuItem icon={Group} label="Group" onClick={() => run(() => { objectGroupKey(sessionId, doc, false); })} />}
      {grouped && <MenuItem icon={Ungroup} label="Ungroup" onClick={() => run(() => { objectGroupKey(sessionId, doc, true); })} />}
      {sep}
      <MenuSub icon={Copy} label="Copy & Paste" left={subLeft}>
        <MenuItem icon={Copy} label="Copy object" onClick={() => run(() => { if (!copyPickedObjects(sessionId, doc.id)) toast('Pick vector shapes to copy.', 'info'); })} />
        <MenuItem icon={ImageIcon} label="Copy as PNG" onClick={() => run(() => { void copyPicksAsPng(sessionId, doc.id); })} />
        <MenuItem icon={Copy} label="Paste object" onClick={() => run(() => { void pasteFromSystemClipboard(sessionId, doc.id); })} />
        <MenuItem icon={ClipboardCopy} label="Copy properties" onClick={() => run(() => { if (copyStyle(sessionId, doc.id)) toast('Properties copied', 'success'); })} />
        <MenuSub icon={ClipboardCopy} label="Paste properties" left={subLeft} disabled={!hasCopiedStyle() || locked}>
          {STYLE_PARTS.map((p) => <MenuItem key={p.part} icon={ClipboardCopy} label={p.label} onClick={() => run(() => { pasteStyle(sessionId, doc.id, p.part); })} />)}
        </MenuSub>
      </MenuSub>
      <MenuSub icon={Library} label="Assets & Template" left={subLeft}>
        <MenuSub icon={ImageIcon} label="Change object…" left={subLeft} disabled={locked || !recent.length}>
          {recent.map((a) => <MenuItem key={a.id} icon={ImageIcon} label={a.name ?? a.id} onClick={() => run(() => { void replaceWithAsset(sessionId, doc.id, a.id); })} />)}
          {images.more > 0 && <MenuItem icon={ImageIcon} label="More…" detail={`${images.more} more`} onClick={() => setMoreImages(true)} />}
        </MenuSub>
        <MenuItem icon={Library} label="Save to Assets" onClick={() => run(() => { void savePicksAsAsset(sessionId, doc.id); })} />
        {shapes.length === 1 && singlePick && (
          <MenuSub icon={ImageIcon} label="Template placeholder" left={subLeft} disabled={locked}>
            <MenuItem icon={ImageIcon} label="Mark as image placeholder" onClick={() => run(() => { mutateDoc(sessionId, doc.id, (d) => markPlaceholder(d, singlePick.layerId, singlePick.ids[0], 'image')); })} />
            <MenuItem icon={ImageIcon} label="Mark as text placeholder" onClick={() => run(() => { mutateDoc(sessionId, doc.id, (d) => markPlaceholder(d, singlePick.layerId, singlePick.ids[0], 'text')); })} />
            {shapes[0].placeholder && <MenuItem icon={ImageIcon} label="Clear placeholder" onClick={() => run(() => { mutateDoc(sessionId, doc.id, (d) => clearPlaceholder(d, singlePick.layerId, singlePick.ids[0])); })} />}
          </MenuSub>
        )}
      </MenuSub>
      <MenuSub icon={MousePointerClick} label="Select & Guides" left={subLeft}>
        <MenuItem icon={MousePointerClick} label="Select same stroke cap and join" disabled={!looks.length} tip={looks.length ? undefined : 'The picked shapes have no stroke'} onClick={() => run(selectSame)} />
        <MenuItem
          icon={AlignStartVertical}
          label="Guides from selection"
          onClick={() => run(() => {
            const box = unionBox(shapes.map(shapeBox));
            if (box && guidesLocked()) toast(GUIDES_LOCKED, 'error');
            else if (box) { mutateDoc(sessionId, doc.id, (d) => guidesFromBox(d, box)); toast('Guides added from selection.', 'success'); }
          })}
        />
      </MenuSub>
      {sep}
      <MenuSub icon={Lock} label="Lock & Hide" left={subLeft}>
        <MenuItem icon={Lock} label="Lock object" disabled={locked} onClick={() => run(() => { patchPickedShapes(sessionId, doc.id, doc, picks, { locked: true }); setObjectPicks(doc.id, null); })} />
        <MenuItem icon={EyeOff} label="Hide object" disabled={locked} onClick={() => run(() => { patchPickedShapes(sessionId, doc.id, doc, picks, { hidden: true }); setObjectPicks(doc.id, null); })} />
        {layers.length > 0 && <MenuItem icon={allLocked ? Unlock : Lock} label={`${allLocked ? 'Unlock' : 'Lock'} ${layerWord}`} onClick={() => run(() => { for (const l of layers) patchLayer(sessionId, doc.id, l.id, { locked: !allLocked }); })} />}
        {layers.length > 0 && <MenuItem icon={allHidden ? Eye : EyeOff} label={`${allHidden ? 'Show' : 'Hide'} ${layerWord}`} onClick={() => run(() => { for (const l of layers) patchLayer(sessionId, doc.id, l.id, { visible: allHidden }); })} />}
      </MenuSub>
    </>
  );
}
