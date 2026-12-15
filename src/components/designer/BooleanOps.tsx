import { BoolDivide, BoolExclude, BoolIntersect, BoolSubtract, BoolUnion, ChevronDown, type LucideIcon } from '../ui/icons';
import type { DesignDoc } from '../../engine/types';
import { setUi } from '../../store/store';
import { onlyPick, useObjectSelection } from '../../engine/design/objectSelection';
import { BOOL_OPS, isFillable, type BoolOp } from '../../engine/design/shapeBoolean';
import { applyBoolean, pickedShapes } from '../../engine/design/shapeBuilder';
import { applyClipMask } from '../../engine/design/clipMask';
import { IconButton } from '../ui/primitives';
import { Popover, usePopover } from '../ui/Popover';
import '../../styles/shape-builder.css';

export const BOOL_ICONS: Record<BoolOp, LucideIcon> = {
  union: BoolUnion, subtract: BoolSubtract, intersect: BoolIntersect, exclude: BoolExclude, divide: BoolDivide,
  trim: BoolSubtract, minusBack: BoolSubtract, crop: BoolIntersect, outline: BoolExclude,
};
const PRIMARY_OPS: ReadonlySet<BoolOp> = new Set(['union', 'subtract', 'intersect', 'exclude']);
const EXTRA_OPS: readonly BoolOp[] = ['divide', 'trim', 'minusBack', 'crop', 'outline'];

/**
 * Combine the picked shapes: Union, Subtract, Intersect and Exclude are always in view (Figma's order), Divide and
 * the Shape Builder sit behind the chevron. Shown only while two or more shapes of one unlocked vector layer are picked.
 */
export function BooleanOps({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  // Booleans stack shapes inside one layer: a pick that spans layers shows no combine buttons.
  const pick = onlyPick(useObjectSelection((st) => st.byDoc[doc.id]));
  const pop = usePopover();
  const got = pickedShapes(doc, pick);
  if (!got) return null;
  const ready = got.shapes.filter(isFillable).length >= 2;
  const why = ready ? '' : ' — needs two shapes with a fill';
  const run = (op: BoolOp) => { applyBoolean(sessionId, doc.id, op); pop.close(); };
  const tipOf = (b: (typeof BOOL_OPS)[number]) => `${b.label}  ${b.key ? `Ctrl+Alt+${b.key}` : ''} · ${b.tip}${why}`.replace('  ·', ' ·');
  return <div className="boolean-ops" role="group" aria-label="Combine shapes">
    {BOOL_OPS.filter((b) => PRIMARY_OPS.has(b.op)).map((b) => <IconButton key={b.op} icon={BOOL_ICONS[b.op]} size="sm" label={tipOf(b)} disabled={!ready} onClick={() => run(b.op)} />)}
    <button type="button" ref={pop.ref} className="opt boolean-more" aria-haspopup="menu" aria-expanded={pop.open} aria-label="More ways to combine" data-tip="More: Divide, Trim, Crop, Outline, Clip, Shape Builder" onClick={pop.toggle}><ChevronDown size={14} /></button>
    <Popover open={pop.open} anchor={pop.ref} onClose={pop.close} placement="top-start" width={240} label="Combine shapes">
      <div className="node-more">
        {EXTRA_OPS.map((op) => {
          const item = BOOL_OPS.find((b) => b.op === op)!;
          return <button key={op} type="button" className="opt" disabled={!ready} data-tip={tipOf(item)} onClick={() => run(op)}>{item.label}</button>;
        })}
        <button type="button" className="opt" data-tip="Clip with the top shape · Ctrl+7 (Ctrl+Alt+7 releases)" onClick={() => { applyClipMask(sessionId, doc.id, 'top'); pop.close(); }}>Clip</button>
        <button type="button" className="opt" data-tip="Toggle inverse clipping mask" onClick={() => { applyClipMask(sessionId, doc.id, 'invert'); pop.close(); }}>Invert Clip</button>
        <button type="button" className="opt" data-tip="Drag across the regions you want to merge · Shift+M" onClick={() => { setUi({ tool: 'shapeBuilder' }); pop.close(); }}>Shape Builder</button>
      </div>
    </Popover>
  </div>;
}
