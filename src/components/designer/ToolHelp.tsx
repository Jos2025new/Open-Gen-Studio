import { HelpCircle, X } from '../ui/icons';
import { setUi, useStore } from '../../store/store';
import type { DesignTool } from '../../engine/design/rules';
import { TOOL_NAMES } from '../../engine/shortcuts';
import { IconButton } from '../ui/primitives';

/*
 * Help for the active tool, as SketchUp's status bar (docs/plan-designer-ux.md, step 5): one discreet line above the
 * canvas with what the tool does and its keys. It can be closed and turned back on from the view group. The texts
 * are one complete record: the inventory test fails if a tool has none.
 */
export const TOOL_HELP: Record<DesignTool, string> = {
  move: 'Click picks; Shift/Ctrl-click toggles objects or layers · drag a picked one moves the group · double-click a stroke to edit points (OGS uses Ctrl as a selection modifier; Inkscape uses it to pick inside groups)',
  hand: 'Drag to pan the page · hold Space to pan with any tool · Ctrl+wheel zooms',
  zoom: 'Drag up or right to zoom in, down or left to zoom out · click zooms in · Alt-click zooms out',
  select: 'Drag a rectangle or lasso, or click with the wand · Shift adds · Alt subtracts · Ctrl+J copies it to a layer · Ctrl+Shift+A or Esc deselects',
  eyedropper: 'Click to pick the visible colour · Alt-click does the same with the Brush or Fill',
  brush: 'Paint on the layer named in the strip · Alt-click picks a colour · with a stroke ruler on (Ruler, K), strokes follow it',
  fill: 'Click to fill the area of similar colour, on a new layer · Alt-click picks a colour · Threshold is in the strip',
  gradient: 'Drag a line from the first colour to the second · inside the selection if there is one',
  bezier: 'Click to place anchors · drag for tangents · click the first anchor to close · Enter finishes · Escape cancels',
  lineart: 'Draw editable pressure strokes · Alt-drag bends a stroke · switch to Edit mode to move points',
  eraser: 'Erase on the active layer · size and opacity are in the strip',
  rect: 'Drag to draw a rectangle',
  ellipse: 'Drag to draw an ellipse',
  polygon: 'Drag to draw a polygon · Sides is in the strip',
  star: 'Drag to draw a star · Sides, Inner and Round are in the strip',
  sector: 'Drag to draw a sector · From and To (degrees) are in the strip',
  arc: 'Drag to draw an open arc · From and To (degrees) are in the strip',
  chord: 'Drag to draw a chord · From and To (degrees) are in the strip',
  line: 'Drag to draw a straight line',
  curve: 'Drag to draw a curve · Bend sets how far it bows',
  arrow: 'Drag to draw an arrow',
  text: 'Click on the page to add a text · font, size and colour are in the strip',
  shapeBuilder: 'Shape Builder: drag across regions to merge · Shift-click adds a shape · box on empty space picks · Delete mode (or Alt) removes · Esc cancels',
  knife: 'Knife: drag a line across objects to cut them · Shift = straight line · Cut the document is in the tool settings',
  ruler: 'Drag to place a straight, ellipse or perspective guide · drag its round handles to adjust it · the Brush follows it while on',
};

export function ToolHelpLine() {
  const tool = useStore((s) => s.ui.tool);
  const on = useStore((s) => s.ui.toolHelp ?? false);
  if (!on) return null;
  return <div className="tool-help" role="status" aria-live="polite">
    <strong>{TOOL_NAMES[tool]}</strong><span>{TOOL_HELP[tool]}</span>
    <button type="button" className="tool-help-close" aria-label="Hide tool help" data-tip="Hide tool help · turn it back on with ? under the prompt box" onClick={() => setUi({ toolHelp: false })}><X size={12} /></button>
  </div>;
}

/** The view group's switches (what you see, not how tools act): page rulers and guides, and the tool help line. */
export function ViewToggles({ tipSide }: { tipSide?: 'right' }) {
  const help = useStore((s) => s.ui.toolHelp ?? false);
  return <>
    <IconButton icon={HelpCircle} label={`${help ? 'Hide' : 'Show'} tool help`} size="sm" tipSide={tipSide} active={help} aria-pressed={help} onClick={() => setUi({ toolHelp: !help })} />
  </>;
}
