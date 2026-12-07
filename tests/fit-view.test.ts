// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { fitView, fitWidthView } from '../src/components/designer/fitView';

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
  document.documentElement.style.setProperty('--layers-w', '320px');
  try {
    document.documentElement.dataset.panelSide = 'right';
    const right = fitView({ w: 772, h: 1100 }, { width: 864, height: 1080 });
    expect(right.zoom).toBeGreaterThan(0.4);
    expect(right.x).toBeGreaterThanOrEqual(23.5);
    expect(right.x + 864 * right.zoom).toBeLessThanOrEqual(772 - 356 + 0.5);

    document.documentElement.dataset.panelSide = 'left';
    const left = fitView({ w: 772, h: 1100 }, { width: 864, height: 1080 });
    expect(left.zoom).toBeCloseTo(right.zoom);
    expect(left.x).toBeGreaterThanOrEqual(356 - 0.5);
    expect(left.x + 864 * left.zoom).toBeLessThanOrEqual(772 - 24 + 0.5);
  } finally {
    document.documentElement.style.removeProperty('--layers-w');
    delete document.documentElement.dataset.panelSide;
  }
});

it('fitWidthView uses the full free width beside the panel on desktop (right and left) and respects rotation/flip', () => {
  document.documentElement.style.setProperty('--layers-w', '320px');
  try {
    const vp = { w: 1440, h: 900 };
    const doc = { width: 1920, height: 1080 };

    document.documentElement.dataset.panelSide = 'right';
    const pageRight = fitView(vp, doc);
    const widthRight = fitWidthView(vp, doc);
    expect(widthRight.zoom).toBeGreaterThan(pageRight.zoom);
    expect(widthRight.x).toBeCloseTo(24);
    expect(widthRight.x + doc.width * widthRight.zoom).toBeCloseTo(1440 - 356);

    document.documentElement.dataset.panelSide = 'left';
    const widthLeft = fitWidthView(vp, doc);
    expect(widthLeft.zoom).toBeCloseTo(widthRight.zoom);
    expect(widthLeft.x).toBeCloseTo(356);
    expect(widthLeft.x + doc.width * widthLeft.zoom).toBeCloseTo(1440 - 24);

    // Rotated 90deg + flipX/flipY with panel on left keeps transformed doc inside [356, 1440 - 24]
    const tall = { width: 1080, height: 1920 };
    const rot = fitWidthView(vp, tall, undefined, { rotate: 90, flipX: true, flipY: false });
    const px = vp.w / 2, py = vp.h / 2;
    const cx = rot.x + (tall.width * rot.zoom) / 2;
    const cy = rot.y + (tall.height * rot.zoom) / 2;
    const tx = px - (cy - py);
    const ty = py - (cx - px);
    expect(tx - (tall.height * rot.zoom) / 2).toBeCloseTo(356);
    expect(tx + (tall.height * rot.zoom) / 2).toBeCloseTo(1440 - 24);
    expect(ty).toBeCloseTo((vp.h - 120) / 2);
  } finally {
    document.documentElement.style.removeProperty('--layers-w');
    delete document.documentElement.dataset.panelSide;
  }
});
