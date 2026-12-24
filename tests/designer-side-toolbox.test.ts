// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
vi.mock('../src/lib/idb', () => ({ stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined }, cacheDb: { get: async () => undefined, set: async () => undefined } }));
import { announceSidePopup, ToolDock } from '../src/components/designer/ToolDock';
import { createDoc } from '../src/engine/design/doc';
import { useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const initialUi = useStore.getState().ui;
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  useStore.setState({ ui: { ...initialUi, tool: 'move', selectShape: 'rect' } });
});
afterEach(() => { useStore.setState({ ui: initialUi }); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** `family`: a family button, or Pen/Brush/Eraser, which the Designer's Tools grid holds. `designerFlat`: the horizontal Designer strip instead of Studio's plain one. */
async function render(vertical: boolean, family?: string, designerFlat = false) {
  useStore.setState({ ui: { ...initialUi, tool: 'move', selectShape: 'rect' } });
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host);
  const designer = vertical || designerFlat;
  await act(async () => root.render(createElement(ToolDock, { sessionId: 'test', doc: { ...createDoc('Dock', 100, 100), paintMode: 'drawing' }, vertical, designer: designerFlat })));
  const inGrid = designer && family && ['Pen', 'Brush', 'Eraser'].includes(family);
  if (inGrid) {
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.getAttribute('aria-label')?.startsWith('Tools · '))!.click());
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>('.tools-grid-pop .menu-item')].find((b) => b.textContent === family)!.click());
  } else if (family) await act(async () => [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.getAttribute('aria-label') === family)?.click());
  const labels = [...host.querySelectorAll('[aria-label="Tools"] button')].map((b) => b.getAttribute('aria-label'));
  return { host, labels, done: async () => { await act(async () => root.unmount()); host.remove(); } };
}

it('the side toolbox is the same strip turned upright: every button, in the same order, closed and with a family open', async () => {
  for (const family of [undefined, 'Brush', 'Edit']) {
    const flat = await render(false, family, true);
    const upright = await render(true, family);
    expect(upright.labels.length).toBeGreaterThanOrEqual(4);
    // Horizontal dock hosts Create & Chat inside ToolDock; side toolbox hosts them above ToolDock in ToolPalette.
    expect(flat.labels).toContain('Create');
    expect(flat.labels).toContain('Chat');
    expect(upright.labels).toEqual(flat.labels.filter((l) => l !== 'Create' && l !== 'Chat'));
    expect(upright.host.querySelector('.tool-dock.is-vertical [aria-label="Tools"]')?.getAttribute('aria-orientation')).toBe('vertical');
    expect(flat.host.querySelector('[aria-label="Tools"]')?.hasAttribute('aria-orientation')).toBe(false);
    await flat.done(); await upright.done();
  }
});

it('arrows Up and Down move along the upright strip; Left and Right still work', async () => {
  const { host, done } = await render(true);
  const buttons = [...host.querySelectorAll<HTMLButtonElement>('[aria-label="Tools"] button:not(:disabled)')];
  buttons[0].focus();
  act(() => { buttons[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); });
  expect(document.activeElement).toBe(buttons[1]);
  act(() => { buttons[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })); });
  expect(document.activeElement).toBe(buttons[0]);
  act(() => { buttons[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); });
  expect(document.activeElement).toBe(buttons[1]);
  await done();
});

it('upright, the popups are vertical too: variants in a column, the chevron points right, the grip resizes downward', async () => {
  const { host, done } = await render(true, 'Brush');
  expect(host.querySelector('[aria-label="Brush variants"]')?.getAttribute('aria-orientation')).toBe('vertical');
  expect(host.querySelector('.lucide-chevron-right')).not.toBeNull();
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Show tool settings"]')?.click());
  expect(host.querySelector('.lucide-chevron-left')).not.toBeNull();
  const grip = host.querySelector<HTMLButtonElement>('[aria-label="Resize tool settings"]')!;
  const card = () => host.querySelector<HTMLElement>('.tool-dock')!.style.getPropertyValue('--tool-dock-card-height');
  const before = card();
  act(() => { grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); });
  expect(parseInt(card())).toBe(parseInt(before) + 16);
  await done();
});

it('the tool help sits in the right panel and its handle; neither the bar nor the toolbox carries it', () => {
  expect(readFileSync('src/components/designer/ToolDock.tsx', 'utf8')).not.toContain('{place}');
  expect(readFileSync('src/components/designer/LayersPeek.tsx', 'utf8')).toContain('<ViewToggles tipSide="right" />');
  expect(readFileSync('src/components/designer/PanelRail.tsx', 'utf8')).toContain('<ViewToggles />');
  expect(readFileSync('src/components/designer/DesignerWorkspace.tsx', 'utf8')).not.toContain('<ViewToggles');
  expect(readFileSync('src/components/studio/EmbeddedDesignerBar.tsx', 'utf8')).not.toMatch(/<ToolDock[^>]* designer[ />]/);
});

it('the toolbox is one row in the bar and its options sit directly above; the prompt box swaps the bar and the toolbox stands at the side', () => {
  const palette = readFileSync('src/components/designer/ToolPalette.tsx', 'utf8');
  // Docked: Designs (popup above), Create and Conversation and their panel, the tools, all portaled into the bar's slot; the options go to the slot above it.
  expect(palette).toMatch(/if \(docked\) return slot\.bar && slot\.options \? createPortal\(<>\s*<DesignerCorner sessionId=\{settings\.sessionId\} \/>\s*<div className="designer-palette is-docked">\s*<ToolDock [^>]*designer optionsSlot=\{slot\.options\} \/>\s*<\/div>\s*<\/>, slot\.bar\) : null;/);
  // Side toolbox: vertical on left or right (independent of Conversation dialog).
  expect(palette).toMatch(/<div className=\{sideClass\}>\s*<DesignsButton [^>]*\/>\s*<CornerButtons [^>]*\/>\s*<span className="tool-dock-separator" aria-hidden="true" \/>\s*<div className="designer-palette is-side">\s*<ToolDock [^>]*vertical [^>]*\/>\s*<\/div>\s*<DesignerCorner /);
  expect(palette).toMatch(/placement=\{resolvedPlacement\} align="start"[^>]*className=\{up \? 'designs-pop is-up' : 'designs-pop'\}>/);
  const composer = readFileSync('src/components/composer/Composer.tsx', 'utf8');
  expect(composer).toMatch(/<DockSlot at="options" \/>\s*<div className="composer-bar composer-tools-bar">/);
  expect(composer).toMatch(/<DockSlot at="bar" \/><\/ScrollRail><span className="tool-dock-eye-slot" \/>/);
  const dock = readFileSync('src/components/designer/ToolDock.tsx', 'utf8');
  expect(dock).toMatch(/const placeStack = [^\n]*optionsSlot \? createPortal\(stack, optionsSlot\) : null;/);
  expect(dock).toMatch(/if \(designer\) \{ announceSidePopup\('tools'\); setUi\(\{ designerDock: 'tools' \}\); \}/);
  expect(readFileSync('src/components/designer/DesignerSideFrame.tsx', 'utf8')).toMatch(/is-chat-float/);
  const css = readFileSync('src/styles/tool-dock.css', 'utf8');
  expect(css).toMatch(/\.designer-side \.designer-palette\.is-side \.tool-dock-stack \{ left: calc\(100% \+ var\(--toolbar-padding\) \+ 1px \+ var\(--canvas-pop-gap\)\);[^}]*flex-direction: row;/);
  expect(css).toMatch(/\.designer-dock-options\.tool-dock \{ display: contents; \}/);
  expect(css).toMatch(/\.popover\.designs-pop\.is-up \{ margin: 0; translate: 0 calc\(-1 \* var\(--toolbar-padding\)\); \}/);
  expect(css).toMatch(/body:has\(:is\(\.designs-pop, \.tools-grid-pop\)\) :is\(\.designer-side, \.designer-dock-options\) \.tool-dock-stack \{ display: none; \}/);
  expect(css).toMatch(/\.ws-designer:has\(\.designer-dock-start\) \.document-picker \{ display: none; \}/);
  expect(css).toMatch(/\.designer:has\(\.designer-side\) \.document-picker \{ display: none; \}/);
  expect(css).toMatch(/\.ws-designer:has\(\.designer-side\) \{ --designer-dock-left: max\(5\.25rem/);
});

it('side toolbox, one popup at a time: another popup closes the tool\'s; a family announces its own; the flat strip ignores it', async () => {
  const seen: string[] = [];
  const spy = (e: Event) => seen.push((e as CustomEvent<string>).detail);
  window.addEventListener('ogs:side-popup', spy);
  const upright = await render(true, 'Brush');
  expect(seen).toEqual(['tools']);
  expect(upright.host.querySelector('[aria-label="Brush variants"]')).not.toBeNull();
  act(() => announceSidePopup('corner'));
  expect(upright.host.querySelector('[aria-label="Brush variants"]')).toBeNull();
  await upright.done();
  const flat = await render(false, 'Brush');
  expect(seen).toEqual(['tools', 'corner']);
  act(() => announceSidePopup('designs'));
  expect(flat.host.querySelector('[aria-label="Brush variants"]')).not.toBeNull();
  await flat.done();
  window.removeEventListener('ogs:side-popup', spy);
  const sources = ['src/components/designer/ToolPalette.tsx', 'src/components/node/NodeSide.tsx', 'src/components/designer/DesignerSideFrame.tsx'].map((f) => readFileSync(f, 'utf8')).join('\n');
  expect(sources).toMatch(/useSidePopup\('designs', pop\.close\)/);
  expect(readFileSync('src/components/designer/ToolDock.tsx', 'utf8')).toMatch(/const designer = vertical \|\| inDesigner;\s*useSidePopup\('tools', [^\n]*, designer\);/);
  expect(sources).toMatch(/useSidePopup\('corner', \(\) => useCorner\.setState\(\(s\) => \(s\.view === 'create' \? \{ open: false \} : s\)\)\)/);
  // NodeSide dispatches the same event inline (no import from designer/ToolDock): equivalent to announceSidePopup('corner').
  expect(sources).toMatch(/if \(space === 'designer' && v === 'create'\) (announceSidePopup\('corner'\)|window\.dispatchEvent\(new CustomEvent\('ogs:side-popup', \{ detail: 'corner' \}\)\))/);
});

it('top bar: Document menu and undo/redo beside the title, Export beside Zoom, panel toggle & workspace settings on the rail', () => {
  const ws = readFileSync('src/components/designer/DesignerWorkspace.tsx', 'utf8');
  const docMenu = readFileSync('src/components/designer/DocumentMenu.tsx', 'utf8');
  const hub = readFileSync('src/components/shell/TopBarHub.tsx', 'utf8');
  const rail = readFileSync('src/components/designer/PanelRail.tsx', 'utf8');
  expect(ws).toMatch(/<TopbarActions side="start">[\s\S]*?<DocumentMenu [\s\S]*?aria-label="Document history"[\s\S]*?label="Undo"[\s\S]*?label="Redo"/);
  expect(docMenu).toMatch(/New document…/);
  expect(docMenu).toMatch(/Save to Library…/);
  expect(docMenu).toMatch(/aria-label="New document"/);
  expect(ws).toMatch(/<ZoomPill docId=\{doc\.id\} variant="topbar" \/>\}[\s\S]*?designer-export-btn/);
  expect(docMenu).toMatch(/ogs:upload/);
  expect(ws).not.toMatch(/className="topbar-panel-toggle"/);
  expect(rail).toMatch(/<div[^>]*className="panel-rail-group">\s*<IconButton\s+icon=\{collapsed \? PanelRightOpen : PanelRightClose\}/);
  expect(rail).toMatch(/Toolbar position/);
  expect(rail).toMatch(/Zoom control/);
  expect(hub).not.toMatch(/topbar-menu-export|Toolbar position|Zoom control/);
  // Import (the prompt box's +) and Transform (Edit) are not repeated in the top bar.
  expect(ws).not.toMatch(/label="Import image"|<EditOps /);
  expect(readFileSync('src/components/composer/ComposerOptions.tsx', 'utf8')).toContain('Upload image to {canvasName}');
  expect(readFileSync('src/components/designer/ToolDock.tsx', 'utf8')).toContain("selectedVariant.action === 'size' && <div className=\"tool-dock-actions\"><CanvasSize");
  expect(readFileSync('src/components/shell/TopBar.tsx', 'utf8')).toMatch(/\{\/\* Always mounted \(hidden on Home\), so the portals into it survive a visit to Home\. \*\/\}\s*<div id="workspace-actions-start" className="topbar-slot topbar-slot-start" \/>/);
});

it('the side toolbox wears the main bar\'s frame and one icon grey', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync('src/styles/tool-dock.css', 'utf8');
  expect(css).toMatch(/\.designer-side \{[^}]*border: 1px solid var\(--bar-line\); border-radius: var\(--r-m\); background: var\(--bar-bg\); \}/);
  expect(css).toMatch(/\.designer-side \.icon-btn:not\([^)]*\) svg \{ color: var\(--text-3\); \}/);
});
