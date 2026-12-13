import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, BoolUnion, ClipboardCopy, Copy, Group, Image as ImageIcon, Layers as LayersIcon, Crop, Library, Shapes, Ungroup, type LucideIcon } from '../ui/icons';
import type { DesignDoc } from '../../engine/types';
import { setUi, toast, useStore } from '../../store/store';
import { MenuItem } from '../ui/primitives';
import { applyBoolean } from '../../engine/design/shapeBuilder';
import { BOOL_OPS, isFillable } from '../../engine/design/shapeBoolean';
import { applyClipMask, clipRefusal } from '../../engine/design/clipMask';
import { restackSelection } from '../../engine/design/stackOrderActions';
import type { StackOp } from '../../engine/design/stackOrder';
import { objectPicks, onlyPick, pickedCount } from '../../engine/design/objectSelection';
import { copyStyle, hasCopiedStyle, pasteStyle, pickedVectorShapes, type StylePart } from '../../engine/design/objectClipboard';
import { copyPicksAsPng, replaceWithAsset, savePicksAsAsset } from '../../engine/design/objectMenuActions';
import { objectGroupKey } from './objectGroupKeys';
import { MenuSub } from './MenuSub';
import { copyPickedObjects, pasteFromSystemClipboard } from './designerClipboard';
import { BOOL_ICONS } from './BooleanOps';

/** «Paste properties» parts (Figma's split); Ctrl+Alt+V pastes All. */
const STYLE_PARTS: Array<{ part: StylePart; label: string }> = [
  { part: 'all', label: 'All' }, { part: 'fill', label: 'Fill' }, { part: 'stroke', label: 'Stroke' }, { part: 'effects', label: 'Effects' },
];

const STACK: Array<{ op: StackOp; label: string; icon: LucideIcon }> = [
  { op: 'front', label: 'Bring to front', icon: ArrowUpToLine },
  { op: 'forward', label: 'Bring forward', icon: ArrowUp },
  { op: 'backward', label: 'Send backward', icon: ArrowDown },
  { op: 'back', label: 'Send to back', icon: ArrowDownToLine },
];

/**
 * The menu of picked shapes (right-click on an object): Arrange, then (two or more picked) Clipping, Boolean and
 * Group, then Copy, Change object and Save to Assets. Every entry runs an engine action, one undo step each.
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
  const canBool = shapes.filter(isFillable).length >= 2 && Boolean(onlyPick(picks));
  const locked = hit.some((x) => x.layer.locked);
  const recent = Object.values(assets).filter((a) => a.kind === 'image' && a.stored !== false).slice(-12).reverse();
  const sep = <hr className="pc-menu-sep" />;
  return (
    <>
      <MenuSub icon={LayersIcon} label="Arrange" left={subLeft}>
        {STACK.map((s) => <MenuItem key={s.op} icon={s.icon} label={s.label} onClick={() => run(() => { restackSelection(sessionId, doc.id, s.op); })} />)}
      </MenuSub>
      {(many || clipped || canClip || grouped) && sep}
      {(many || clipped || canClip) && (
        <MenuSub icon={Crop} label="Clipping" left={subLeft}>
          <MenuItem icon={Crop} label="Clip with object below" disabled={!canClip} onClick={() => run(() => { applyClipMask(sessionId, doc.id, 'below'); })} />
          {many && <MenuItem icon={Crop} label="Clip with top object" disabled={!canClip} onClick={() => run(() => { applyClipMask(sessionId, doc.id, 'top'); })} />}
          {clipped && <MenuItem icon={Crop} label="Release clipping" onClick={() => run(() => { applyClipMask(sessionId, doc.id, 'release'); })} />}
        </MenuSub>
      )}
      {many && (
        <MenuSub icon={BoolUnion} label="Boolean" left={subLeft}>
          {BOOL_OPS.map((b) => <MenuItem key={b.op} icon={BOOL_ICONS[b.op]} label={b.label} disabled={!canBool} onClick={() => run(() => { applyBoolean(sessionId, doc.id, b.op); })} />)}
          <MenuItem icon={Shapes} label="Shape Builder" onClick={() => run(() => setUi({ tool: 'shapeBuilder' }))} />
        </MenuSub>
      )}
      {many && <MenuItem icon={Group} label="Group" onClick={() => run(() => { objectGroupKey(sessionId, doc, false); })} />}
      {grouped && <MenuItem icon={Ungroup} label="Ungroup" onClick={() => run(() => { objectGroupKey(sessionId, doc, true); })} />}
      {sep}
      <MenuSub icon={Copy} label="Copy" left={subLeft}>
        <MenuItem icon={Copy} label="Copy object" onClick={() => run(() => { if (!copyPickedObjects(sessionId, doc.id)) toast('Pick vector shapes to copy.', 'info'); })} />
        <MenuItem icon={ImageIcon} label="Copy as PNG" onClick={() => run(() => { void copyPicksAsPng(sessionId, doc.id); })} />
        <MenuItem icon={Copy} label="Paste object" onClick={() => run(() => { void pasteFromSystemClipboard(sessionId, doc.id); })} />
        <MenuItem icon={ClipboardCopy} label="Copy properties" onClick={() => run(() => { if (copyStyle(sessionId, doc.id)) toast('Properties copied', 'success'); })} />
        <MenuSub icon={ClipboardCopy} label="Paste properties" left={subLeft} disabled={!hasCopiedStyle() || locked}>
          {STYLE_PARTS.map((p) => <MenuItem key={p.part} icon={ClipboardCopy} label={p.label} onClick={() => run(() => { pasteStyle(sessionId, doc.id, p.part); })} />)}
        </MenuSub>
      </MenuSub>
      <MenuSub icon={ImageIcon} label="Change object…" left={subLeft} disabled={locked || !recent.length}>
        {recent.map((a) => <MenuItem key={a.id} icon={ImageIcon} label={a.name ?? a.id} onClick={() => run(() => { void replaceWithAsset(sessionId, doc.id, a.id); })} />)}
      </MenuSub>
      <MenuItem icon={Library} label="Save to Assets" onClick={() => run(() => { void savePicksAsAsset(sessionId, doc.id); })} />
    </>
  );
}
