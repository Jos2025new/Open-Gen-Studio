import type { DesignTool } from '../../engine/design/rules';
import { toolKey } from '../../engine/shortcuts';
import type { SelectShape } from '../../engine/design/selectShape';

/** Icon keys are names only so this table stays data-only and easy to inspect. */
export type ToolboxVariant = {
  id: string;
  label: string;
  icon: string;
  tool?: DesignTool;
  selectShape?: SelectShape;
  rulerKind?: 'line' | 'ellipse' | 'perspective';
  preset?: 'pencil' | 'airbrush';
  action?: 'size' | 'guides' | 'elements';
  soon?: string;
  /** Other tools this variant covers: the type or end option inside its settings (Ellipse: sector, arc, chord). */
  also?: DesignTool[];
  /** Variants with the same settings stay side by side when the row shows them (rectangle, ellipse and lasso). */
  sameSettings?: boolean;
};
export type ToolboxFamily = { id: string; label: string; icon: string; variants: ToolboxVariant[] };

const v = (id: string, label: string, icon: string, tool?: DesignTool, extras: Partial<ToolboxVariant> = {}): ToolboxVariant => ({ id, label, icon, ...(tool ? { tool } : {}), ...extras });
const soon = (id: string, label: string, icon: string, reason: string): ToolboxVariant => v(id, label, icon, undefined, { soon: reason });
const family = (id: string, label: string, icon: string, variants: ToolboxVariant[]): ToolboxFamily => ({ id, label, icon, variants });

/** One toolbox for both paint modes, in this order: Pan, Edit, Select, Ruler, Shapes, then the core group (Pen/Brush/Eraser, tool settings, Text, Layout; the Designer's Layers button follows); Drawing/Design stays a document setting inside the brush card. */
export const TOOLBOX: ToolboxFamily[] = [
  family('pan', 'Pan', 'hand', [v('hand', 'Pan', 'hand', 'hand'), v('zoom', 'Zoom', 'zoom-in', 'zoom')]),
  family('edit', 'Edit', 'mouse-pointer-2', [v('edit', 'Edit', 'mouse-pointer-2', 'move')]),
  family('elements', 'Elements', 'shapes', [v('elements', 'Elements', 'shapes', undefined, { action: 'elements' })]),
  family('select', 'Select', 'square-dashed', [v('selection-rect', 'Rectangular selection', 'square-dashed', 'select', { selectShape: 'rect', sameSettings: true }), v('selection-ellipse', 'Elliptical selection', 'circle-dashed', 'select', { selectShape: 'ellipse', sameSettings: true }), v('lasso', 'Lasso', 'lasso', 'select', { selectShape: 'lasso', sameSettings: true }), v('selection-polygon', 'Polygonal selection', 'lasso-select', 'select', { selectShape: 'polygon' }), v('wand', 'Magic wand', 'wand-sparkles', 'select', { selectShape: 'wand' })]),
  family('ruler', 'Ruler', 'drafting-compass', [v('ruler-straight', 'Straight ruler', 'minus', 'ruler', { rulerKind: 'line' }), v('ruler-ellipse', 'Ellipse ruler', 'circle', 'ruler', { rulerKind: 'ellipse' }), v('ruler-perspective', 'Perspective ruler', 'ruler-dimension-line', 'ruler', { rulerKind: 'perspective' })]),
  family('shapes', 'Shapes', 'shapes', [v('rect', 'Rectangle', 'square', 'rect'), v('ellipse', 'Ellipse', 'circle', 'ellipse', { also: ['sector', 'arc', 'chord'] }), v('line', 'Line', 'minus', 'line', { also: ['arrow'] }), v('polygon', 'Polygon / Star', 'pentagon', 'polygon', { also: ['star'] })]),
  family('shape-builder', 'Shape Builder', 'squares-unite', [v('shape-builder', 'Shape Builder', 'squares-unite', 'shapeBuilder')]),
  family('knife', 'Knife', 'scissors', [v('knife', 'Knife', 'scissors', 'knife')]),
  family('pen', 'Pen', 'pen-tool', [v('lineart', 'Lineart', 'pen-tool', 'lineart'), v('curve', 'Curve', 'spline', 'curve'), v('bezier-pen', 'Bezier pen', 'pen-tool', 'bezier'), soon('cutter', 'Cutter', 'scissors', 'A path cutter is planned.')]),
  family('brush', 'Brush', 'brush', [v('brush', 'Brush', 'brush', 'brush'), v('pencil', 'Pencil', 'pencil', 'brush', { preset: 'pencil' }), v('airbrush', 'Airbrush', 'airbrush', 'brush', { preset: 'airbrush' }), v('fill', 'Fill', 'paint-bucket', 'fill'), v('gradient', 'Gradient', 'blend', 'gradient'), v('eyedropper', 'Eyedropper', 'pipette', 'eyedropper'), soon('sculpt', 'Sculpt', 'sculpt', 'Sculpting brushes are planned.'), soon('blur', 'Blur', 'blend', 'Blur and smudge tools are planned.')]),
  family('eraser', 'Eraser', 'eraser', [v('eraser', 'Eraser', 'eraser', 'eraser')]),
  family('settings', 'Settings', 'settings-2', [soon('settings', 'Toolbox settings', 'settings-2', 'Toolbox preferences are planned.')]),
  family('text', 'Text', 'type', [v('text', 'Text', 'type', 'text')]),
  family('layout', 'Frames', 'layout-panel-top', [v('sizes', 'Sizes', 'crop', undefined, { action: 'size' }), v('guides', 'Guides', 'ruler-dimension-line', undefined, { action: 'guides' })]),
];

/** In the Designer, these families share one button (Tools) whose popup grid holds all their variants; the button stands where the first of them is. */
export const TOOLS_GRID_FAMILIES: readonly string[] = ['select', 'ruler', 'shapes', 'shape-builder', 'knife', 'pen', 'brush', 'eraser'];

/** The key of a variant's tool; none for variants that are only one flavour of a shared key (Pencil, Airbrush, Lasso, Wand, ellipse and perspective rulers). */
export function variantKey(variant: ToolboxVariant): string | undefined {
  if (variant.preset || (variant.selectShape && variant.selectShape !== 'rect') || (variant.rulerKind && variant.rulerKind !== 'line')) return undefined;
  return toolKey(variant.tool);
}
/** The variant a family button goes to: the remembered one when it still exists and is usable, else the first with a tool. */
export function entryVariant(family: ToolboxFamily, last?: Record<string, string>): ToolboxVariant | undefined {
  const remembered = family.variants.find((variant) => variant.id === last?.[family.id]);
  return remembered?.tool && !remembered.soon ? remembered : family.variants.find((variant) => variant.tool);
}
/** A tooltip: the name, then the key when there is one ("Brush  B"). */
export const withKey = (label: string, key?: string) => key ? `${label}  ${key}` : label;

/** Every implemented drawing tool has a home, including tools without shortcuts. */
export function toolboxTools(): DesignTool[] {
  return [...new Set(TOOLBOX.flatMap((item) => item.variants.flatMap((variant) => variant.tool ? [variant.tool, ...(variant.also ?? [])] : [])))];
}

export type ToolboxState = { familyId: string | null; variantId: string | null; depth: 'closed' | 'folded' | 'open' };
export type ToolboxAction = { type: 'family'; familyId: string } | { type: 'variant'; familyId: string; variantId: string; open?: boolean } | { type: 'settings'; familyId: string } | { type: 'escape' };
export const initialToolboxState: ToolboxState = { familyId: null, variantId: null, depth: 'closed' };

/** Transitions for the family → variants → full settings interaction. Picking a variant only changes the tool: the card keeps its open/closed state (opened by the chevron, a second click on the active variant, or a variant that is only settings, like Sizes). */
export function reduceToolboxState(state: ToolboxState, action: ToolboxAction): ToolboxState {
  if (action.type === 'escape') return state.depth === 'open' ? { ...state, depth: 'folded' } : state.depth === 'folded' ? { ...state, depth: 'closed' } : state;
  if (action.type === 'variant') return { familyId: action.familyId, variantId: action.variantId, depth: action.open === false ? 'folded' : action.open || state.depth === 'open' ? 'open' : 'folded' };
  if (action.type === 'settings') return { ...state, familyId: action.familyId, depth: state.depth === 'open' ? 'folded' : 'open' };
  if (action.familyId !== state.familyId || state.depth === 'closed') return { familyId: action.familyId, variantId: null, depth: 'folded' };
  return { ...state, depth: 'closed' };
}
