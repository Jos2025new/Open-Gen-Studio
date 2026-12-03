// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { fitView } from '../src/components/designer/fitView';

it('Fit canvas centers the canvas in the window', () => {
  const v = fitView({ w: 1300, h: 900 }, { width: 1000, height: 1000 });
  expect(v.x + (1000 * v.zoom) / 2).toBeCloseTo(650);
  expect(v.zoom).toBeCloseTo((900 - 24 - 120) / 1000);
});

it('a narrow window clears the toolbox, the panel tabs and the bar', () => {
  const v = fitView({ w: 640, h: 700 }, { width: 1000, height: 1000 });
  expect(v.zoom).toBeCloseTo((640 - 144) / 1000);
  expect(v.x).toBeCloseTo(72);
  expect(v.y + 1000 * v.zoom).toBeLessThan(700 - 120);
});

it('a pinned panel leaves its margin on both sides, keeping the center', () => {
  document.documentElement.style.setProperty('--layers-w', '260px');
  const v = fitView({ w: 1300, h: 900 }, { width: 2000, height: 500 });
  document.documentElement.style.removeProperty('--layers-w');
  expect(v.x + (2000 * v.zoom) / 2).toBeCloseTo(650);
  expect(v.x).toBeCloseTo(260 + 12 + 24);
});

it('the prompt box is centered in the free space beside the panel, narrowing to clear it on either side', () => {
  const css = readFileSync('src/styles/tool-dock.css', 'utf8');
  expect(css).toMatch(/\.ws-designer \.dock-designer \{\s*left: calc\(\(100% - var\(--layers-w, 0px\) - 0\.375rem\) \/ 2\);\s*transform: translateX\(-50%\);/);
  expect(css).toMatch(/\.ws-designer:has\(\.layers-panel\.modular-panel\.panel-side-left:not\(\.is-peek\)\) \.dock-designer \{\s*left: calc\(\(100% \+ var\(--layers-w, 0px\) \+ 0\.375rem\) \/ 2\);/);
  // A peeking panel floats over: only a pinned panel sets the width the box centers against.
  expect(readFileSync('src/components/designer/LayersPanel.tsx', 'utf8')).toContain("root.setProperty('--layers-w', collapsed ? '0px' : `${width}px`);");
  // The toolbox bar is constrained to the free width beside the panel.
  expect(css).toMatch(/\.ws-designer \.dock-designer:has\(\.composer-tools-bar\) \{\s*max-width: calc\(100% - var\(--layers-w, 0px\) - 2rem\);/);
  expect(css).toContain('.composer-dock:has(.composer-tools-bar) { width: min(50rem, calc(100% - 3rem)); }');
  // The toolbox bar is as wide as its contents, centred in the dock (no empty stretch between its groups).
  expect(css).toContain('.composer-dock .composer:has(.composer-tools-bar) { width: max-content; max-width: 100%; margin-inline: auto; }');
  expect(readFileSync('src/styles/prompt-box.css', 'utf8')).toContain('.composer-dock { width: min(50rem, calc(100% - 3rem)); }');
  expect(readFileSync('src/styles/prompt-box.css', 'utf8')).toMatch(/\.composer-dock:is\(\.dock-chat, \.dock-node\), [^{]*\{ width: min\(50rem, calc\(100% - 12rem\)\); \}/);
  expect(readFileSync('src/components/designer/stageState.ts', 'utf8')).toContain('fitView(size, doc, board)');
});

it('fitView on tablet with open inspector subtracts panel width once (never collapses to 6% zoom)', async () => {
  const { fitView } = await import('../src/components/designer/fitView');
  document.documentElement.style.setProperty('--layers-w', '320px');
  try {
    const v = fitView({ w: 772, h: 1100 }, { width: 864, height: 1080 });
    expect(v.zoom).toBeGreaterThan(0.4);
  } finally {
    document.documentElement.style.removeProperty('--layers-w');
  }
});
