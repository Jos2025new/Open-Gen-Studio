import type { DesignTool } from './design/rules';

/** Designer tool keys: the keyboard handler and Settings → Shortcuts both read this map, so they never drift. */
export const DESIGN_TOOL_KEYS: Record<string, DesignTool> = { v: 'move', h: 'hand', z: 'zoom', m: 'select', i: 'eyedropper', b: 'brush', g: 'fill', u: 'gradient', p: 'bezier', e: 'eraser', r: 'rect', o: 'ellipse', l: 'line', t: 'text', k: 'ruler' };

/** The key that picks a tool (shown in toolbox tooltips), or undefined when it has none. */
export const toolKey = (tool: DesignTool | undefined): string | undefined => tool === 'shapeBuilder' ? 'Shift+M' : tool === 'knife' ? 'Shift+K' : tool ? Object.entries(DESIGN_TOOL_KEYS).find(([, t]) => t === tool)?.[0].toUpperCase() : undefined;

/** One name per tool; typed as a complete record, so a new tool cannot be left out (the inventory test reads it). */
export const TOOL_NAMES: Record<DesignTool, string> = {
  move: 'Edit', hand: 'Pan', zoom: 'Zoom', select: 'Select pixels', eyedropper: 'Eyedropper', brush: 'Brush', fill: 'Fill', gradient: 'Gradient', lineart: 'Lineart', bezier: 'Bezier pen', eraser: 'Eraser', rect: 'Rectangle', ellipse: 'Ellipse', polygon: 'Polygon', star: 'Star', sector: 'Sector', arc: 'Arc', chord: 'Chord', line: 'Line', curve: 'Curve', arrow: 'Arrow', text: 'Text', ruler: 'Ruler', shapeBuilder: 'Shape Builder', knife: 'Knife',
};

export const DESIGN_EXPORT_KEY = 'e';

export interface ShortcutGroup {
  title: string;
  items: Array<{ keys: string; action: string }>;
}

/** Every keyboard shortcut of the app, by canvas (shown in Settings → Shortcuts). "Mod" = Ctrl, or ⌘ on a Mac. */
export function shortcutGroups(): ShortcutGroup[] {
  return [
    {
      title: 'Testing',
      items: [{ keys: 'Mod + Alt + P', action: 'Start or stop a performance trace (logs/trace-…jsonl)' }],
    },
    {
      title: 'Everywhere',
      items: [{ keys: 'Mod + K', action: 'Open the command palette' }],
    },
    {
      title: 'Prompt and chat',
      items: [
        { keys: 'Enter', action: 'Send or generate' },
        { keys: 'Shift + Enter', action: 'New line' },
      ],
    },
    {
      title: 'Viewer',
      items: [
        { keys: '← →', action: 'Previous / next result' },
        { keys: 'Esc', action: 'Close' },
      ],
    },
    {
      title: 'Nodes',
      items: [
        { keys: 'Mod + Z', action: 'Undo' },
        { keys: 'Mod + Y', action: 'Redo (also Mod + Shift + Z)' },
        { keys: 'Mod + C / X / V', action: 'Copy, cut, paste nodes (paste also takes images)' },
        { keys: 'X', action: 'Cut connections: drag across links (X or Escape leaves)' },
        { keys: 'Mod + G', action: 'Group the selected nodes' },
        { keys: 'Mod + Shift + G', action: 'Ungroup' },
        { keys: 'Delete or Backspace', action: 'Delete the selection' },
      ],
    },
    {
      title: 'Designer',
      items: [
        { keys: 'Mod + S', action: 'Save state and pending layer pixels now' },
        { keys: `Mod + Shift + ${DESIGN_EXPORT_KEY.toUpperCase()}`, action: 'Open Export (Designer and the Designer board in Studio)' },
        ...Object.entries(DESIGN_TOOL_KEYS).map(([key, tool]) => ({ keys: key.toUpperCase(), action: TOOL_NAMES[tool] })),
        { keys: 'Space (hold)', action: 'Pan' },
        { keys: 'Drag up / down (Zoom)', action: 'Zoom in / out smoothly (click zooms in, Alt-click zooms out)' },
        { keys: 'X / D', action: 'Swap the primary and secondary color / reset them to white and black' },
        { keys: 'Alt-click or Ctrl+Shift-click (color tools)', action: 'Pick a color from the canvas (Lineart: Ctrl+Shift only); the Eyedropper picks with a plain click, Shift-click for the secondary color' },
        { keys: 'Ctrl-click (Fill)', action: 'Fill with the secondary color; Shift-click flips Connected / All similar for that click' },
        { keys: '[ / ]', action: 'Smaller / larger Brush or Eraser (on a Spanish keyboard: AltGr + [ / ])' },
        { keys: 'Ctrl + = / - / 0', action: 'Zoom in / out / fit the page' },
        { keys: 'M (in Select)', action: 'Next selection shape: rectangle, ellipse, lasso, polygon, magic wand' },
        { keys: 'Shift-click (Brush, Eraser)', action: 'Straight line from where the last stroke on this layer ended' },
        { keys: 'Shift (while moving)', action: 'Lock the move to one axis' },
        { keys: 'Shift / Alt (selection)', action: 'Held at the press they set the Mode: Shift adds, Alt subtracts, Shift+Alt intersects. Pressed while dragging: Shift square or circle, Alt from the centre' },
        { keys: 'Alt (scaling)', action: 'Scale from the center, without snapping' },
        { keys: 'Enter / Esc / Backspace (polygon selection)', action: 'Close the polygon / throw it away / remove the last point' },
        { keys: 'Ctrl+A / Ctrl+Shift+A or Esc', action: 'Select all pixels / deselect' },
        { keys: 'Ctrl+D', action: 'Duplicate the picked shapes (again: repeats the move of the last copy); none picked: the active layer' },
        { keys: 'Ctrl+Shift+V', action: 'Paste the copied shapes in place' },
        { keys: 'Ctrl+Alt+V', action: 'Paste all the copied properties on the picked shapes' },
        { keys: 'Ctrl+Shift+I', action: 'Invert the selection' },
        { keys: 'Ctrl+J', action: 'Selected pixels to a new layer' },
        { keys: 'Ctrl+G', action: 'Group the picked shapes (from several layers: they gather in the topmost one\'s layer), or the selected layers into a folder' },
        { keys: 'Ctrl+Shift+G', action: 'Ungroup the picked shapes' },
        { keys: 'Home / Page Up / Page Down / End', action: 'Selection to front / forward / backward / to back (objects inside their layer; layers in Layer mode)' },
        { keys: 'Shift+R', action: 'Show or hide rulers' },
        { keys: 'N', action: 'Toggle floating Transform panel' },
        { keys: 'C', action: 'Toggle Live crop on the canvas' },
        { keys: '\\', action: 'Toggle Before / After compare on a developed photo layer' },
        { keys: 'Shift+M', action: 'Shape Builder: drag across regions of the picked shapes (any layers; none picked = the active layer) to merge them; Shift-click adds a shape, a box on empty space picks; Delete mode or Alt removes, Esc cancels' },
        { keys: 'Shift+K', action: 'Knife: drag a line across objects to cut them (picked ones, else the active layer); Shift = straight line; Cut the document in its settings splits the page' },
        { keys: 'Ctrl+7 / Ctrl+Alt+7', action: 'Make a clipping mask of the picked shapes (the top one clips) / release it' },
        { keys: 'Ctrl+Alt+U / S / I / E', action: 'Union, Subtract, Intersect, Exclude the picked shapes (on macOS the browser takes Cmd+Alt+I/U for DevTools: use the buttons)' },
        { keys: 'Delete (with a selection)', action: 'Erase the selected pixels' },
        { keys: 'Mod + Z', action: 'Undo' },
        { keys: 'Mod + Shift + Z', action: 'Redo' },
        { keys: 'Delete', action: 'Delete the active layer' },
        { keys: 'Mod + C / V', action: 'Copy shapes (as SVG text) or a layer\'s pixels; paste images, or SVG from any app as shapes' },
        { keys: 'Alt (while moving)', action: 'Move without snapping' },
        { keys: 'Alt + drag (Lineart)', action: 'Bend a stroke' },
        { keys: 'Double-click (Edit)', action: 'Edit a shape\'s handles or a path\'s nodes; Esc to finish' },
        { keys: 'Shift-click / Shift-drag (nodes)', action: 'Toggle a node / add nodes with a marquee; Ctrl-drag selects outside; Ctrl+Shift-drag removes inside' },
        { keys: 'Mod+A (nodes)', action: 'Select every path node' },
        { keys: 'Arrow keys (nodes)', action: 'Move selected nodes 2 document px; Shift: 20 px; Alt: 1 screen px' },
        { keys: '1 / 2 / 3 (nodes)', action: 'Select by node, segment or face (Move and Lasso)' },
        { keys: 'Esc (nodes)', action: 'Clear selected nodes; Esc again finishes editing' },
        { keys: 'Ctrl + drag a corner handle', action: 'Both corner radii together' },
        { keys: 'Shift+C / Shift+S / Shift+Y (nodes)', action: 'Cusp, smooth or symmetric node' },
        { keys: 'Shift+L / Shift+U (nodes)', action: 'Segments between selected nodes to line / curve' },
        { keys: 'Shift+J / Alt+J (nodes)', action: 'Join selected ends or weld adjacent nodes / join ends with a segment' },
        { keys: 'Shift+B (nodes)', action: 'Break the path at the selected nodes' },
        { keys: 'Delete / Ctrl+Delete (nodes)', action: 'Delete selected nodes keeping the shape / joining straight' },
      ],
    },
    {
      title: 'Sketch',
      items: [
        { keys: 'Mod + Z', action: 'Undo' },
        { keys: 'Mod + Shift + Z', action: 'Redo' },
        { keys: 'Esc', action: 'Close' },
      ],
    },
  ];
}
