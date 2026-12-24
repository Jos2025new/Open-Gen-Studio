// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  blobDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { DocumentMenu } from '../src/components/designer/DocumentMenu';
import { PageEditOverlay } from '../src/components/designer/PageEditOverlay';
import { createConfiguredDoc } from '../src/engine/design/createConfiguredDoc';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { addDoc, getDoc, sessionDocs } from '../src/engine/design/docActions';
import {
  PAGE_PRESETS,
  RECENT_DOC_PRESETS_KEY,
  presetsByCategory,
  readRecentPresets,
  recordRecentPreset,
} from '../src/engine/design/pagePresets';
import { pagesOf } from '../src/engine/design/pages';
import { newSession, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;

function mount(node: React.ReactElement) {
  if (!host) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  act(() => { root!.render(node); });
  return host;
}

function setInputValue(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function pickOption(container: ParentNode, ariaLabel: string, value: string) {
  act(() => {
    (container.querySelector(`button[aria-label="${ariaLabel}"]`) as HTMLButtonElement).click();
  });
  act(() => {
    (document.querySelector(`.new-doc-opt-pop [role="option"][data-value="${value}"]`) as HTMLButtonElement).click();
  });
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  localStorage.clear();
  useStore.setState({ sessions: {}, activeSessionId: '' });
});

afterEach(() => {
  if (root) {
    act(() => { root!.unmount(); });
    root = null;
  }
  host?.remove();
  host = null;
  document.body.innerHTML = '';
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('New Document & Presets (Simple | Advance)', () => {
  it('Simple mode: navigates Recent/Print/Web/Mobile tabs, creates doc with preset + name, and records in Recent (max 8)', () => {
    const sid = newSession();
    const el = mount(createElement(DocumentMenu, { sessionId: sid, doc: undefined, busy: false, setBusy: () => undefined }));

    act(() => { (el.querySelector('[aria-label="Document menu"]') as HTMLButtonElement).click(); });
    act(() => { (document.querySelector('.designer-new-document') as HTMLButtonElement).click(); });

    const dialog = document.querySelector('[role="dialog"][aria-label="New document"]');
    expect(dialog).not.toBeNull();

    // Category tabs
    const catTabs = [...dialog!.querySelectorAll('[aria-label="Preset categories"] [role="tab"]')] as HTMLButtonElement[];
    expect(catTabs.map((b) => b.textContent?.trim())).toEqual(['Recent', 'Print', 'Web', 'Mobile', 'Templates', 'Library']);

    // Default Recent returns curated defaults when localStorage is empty
    expect(readRecentPresets().length).toBeGreaterThan(0);

    // Switch to Print and pick A4 Portrait
    act(() => { catTabs.find((b) => b.textContent?.trim() === 'Print')!.click(); });
    const printCards = [...dialog!.querySelectorAll('.new-doc-preset-card')] as HTMLButtonElement[];
    expect(printCards.length).toBe(PAGE_PRESETS.filter((p) => p.category === 'print').length);

    const a4Card = printCards.find((b) => b.textContent?.includes('A4 Portrait'))!;
    expect(a4Card).toBeTruthy();
    act(() => { a4Card.click(); });

    const nameInput = dialog!.querySelector('input[aria-label="Document name"]') as HTMLInputElement;
    act(() => { setInputValue(nameInput, 'Poster Print'); });

    const createBtn = [...dialog!.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Create')!;
    act(() => { createBtn.click(); });

    const docs = sessionDocs(sid);
    expect(docs).toHaveLength(1);
    expect(docs[0].name).toBe('Poster Print');
    expect(docs[0].width).toBe(2480);
    expect(docs[0].height).toBe(3508);
    expect(docs[0].dpi).toBe(300);

    // Recorded in localStorage Recent
    const recent = readRecentPresets();
    expect(recent[0]).toMatchObject({ label: 'A4 Portrait', width: 2480, height: 3508, dpi: 300 });
    expect(localStorage.getItem(RECENT_DOC_PRESETS_KEY)).toBeTruthy();

    // Capped at 8 entries
    for (let i = 0; i < 10; i++) {
      recordRecentPreset({ label: `Custom ${i}`, width: 100 + i, height: 200 + i, dpi: 72, unit: 'px' });
    }
    expect(readRecentPresets()).toHaveLength(8);
    expect(presetsByCategory('web')).toHaveLength(6);
    expect(presetsByCategory('mobile')).toHaveLength(5);
  });

  it('Advance mode: applies Color tag (7 basic + custom), Custom size + swap + 1K, Color bg + DPI + Color space, Pages, Margins guides, and Layers', () => {
    const sid = newSession();
    const el = mount(createElement(DocumentMenu, { sessionId: sid, doc: undefined, busy: false, setBusy: () => undefined }));

    act(() => { (el.querySelector('[aria-label="Document menu"]') as HTMLButtonElement).click(); });
    act(() => { (document.querySelector('.designer-new-document') as HTMLButtonElement).click(); });

    const dialog = document.querySelector('[role="dialog"][aria-label="New document"]')!;
    const advTab = [...dialog.querySelectorAll('[aria-label="New document mode"] [role="tab"]')].find((b) => b.textContent?.trim() === 'Advance') as HTMLButtonElement;
    act(() => { advTab.click(); });

    // Name
    const nameInput = dialog.querySelector('input[aria-label="Document name"]') as HTMLInputElement;
    act(() => { setInputValue(nameInput, 'Magazine Issue'); });

    // Color tag: 7 basic dots + custom color input + clear
    const tagDots = dialog.querySelectorAll('.new-doc-tag-dot');
    expect(tagDots).toHaveLength(7);
    act(() => { (tagDots[2] as HTMLButtonElement).click(); });
    act(() => { (dialog.querySelector('button[aria-label^="Custom color tag"]') as HTMLButtonElement).click(); });
    act(() => { setInputValue(document.querySelector('input.swatch-hex[aria-label="Hex"]') as HTMLInputElement, '#12ab34'); });
    act(() => { (document.querySelector('button[aria-label="Close Custom color tag color picker"]') as HTMLButtonElement).click(); });

    // Custom size + 1K + Landscape/Portrait swap
    const wInput = dialog.querySelector('input[aria-label="New document width"]') as HTMLInputElement;
    const hInput = dialog.querySelector('input[aria-label="New document height"]') as HTMLInputElement;
    act(() => {
      setInputValue(wInput, '1600');
      setInputValue(hInput, '800');
    });
    const chip1K = [...dialog.querySelectorAll('button')].find((b) => b.textContent?.trim() === '1K')!;
    act(() => { chip1K.click(); });
    expect(wInput.value).toBe('1024');
    expect(hInput.value).toBe('512');

    const portraitBtn = dialog.querySelector('button[aria-label="Portrait"]') as HTMLButtonElement;
    act(() => { portraitBtn.click(); });
    expect(wInput.value).toBe('512');
    expect(hInput.value).toBe('1024');
    expect(portraitBtn.getAttribute('aria-pressed')).toBe('true');

    // Background white + DPI 300 + Color space CMYK
    act(() => { (dialog.querySelector('button[aria-label="White background"]') as HTMLButtonElement).click(); });
    const dpiBtn300 = [...dialog.querySelectorAll('button')].find((b) => b.textContent?.trim() === '300')!;
    act(() => { dpiBtn300.click(); });
    pickOption(dialog, 'Color space', 'cmyk');

    // Pages: 3 pages starting at Page 5, Scroll layout (icon button)
    act(() => {
      setInputValue(dialog.querySelector('input[aria-label="N. Pages"]') as HTMLInputElement, '3');
      setInputValue(dialog.querySelector('input[aria-label="Start Page"]') as HTMLInputElement, '5');
      (dialog.querySelector('button[aria-label="Scroll"]') as HTMLButtonElement).click();
    });

    // Margins: 4 sides linked by default (editing Top updates all 4), plus info tooltip
    const infoTip = dialog.querySelector('[aria-label="Guides / rules around the pages"]');
    expect(infoTip).not.toBeNull();
    act(() => { setInputValue(dialog.querySelector('input[aria-label="Margin Top"]') as HTMLInputElement, '24'); });
    expect((dialog.querySelector('input[aria-label="Margin Right"]') as HTMLInputElement).value).toBe('24');

    // Layers: linked counters — set Vector=2, Text=2, Raster=0 -> N. Layers automatically sums to 4, start layer 3
    act(() => {
      (dialog.querySelector('button[aria-label="Increase Vector layers"]') as HTMLButtonElement).click();
      (dialog.querySelector('button[aria-label="Increase Vector layers"]') as HTMLButtonElement).click();
      (dialog.querySelector('button[aria-label="Increase Text layers"]') as HTMLButtonElement).click();
      (dialog.querySelector('button[aria-label="Increase Text layers"]') as HTMLButtonElement).click();
    });
    act(() => {
      (dialog.querySelector('button[aria-label="Decrease Raster layers"]') as HTMLButtonElement).click();
    });
    expect((dialog.querySelector('input[aria-label="N. Layers"]') as HTMLInputElement).value).toBe('4');
    act(() => {
      setInputValue(dialog.querySelector('input[aria-label="Start layer"]') as HTMLInputElement, '3');
    });

    // Create
    const createBtn = [...dialog.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Create')!;
    act(() => { createBtn.click(); });

    const doc = sessionDocs(sid)[0];
    expect(doc).toBeDefined();
    expect(doc.name).toBe('Magazine Issue');
    expect(doc.colorTag).toBe('#12ab34');
    expect([doc.width, doc.height]).toEqual([512, 1024]);
    expect(doc.background).toBe('#ffffff');
    expect(doc.dpi).toBe(300);
    expect(doc.color?.workingProfile).toBe('builtin:cmyk-fogra39');

    // Pages: 3 pages named Page 5, Page 6, Page 7 in vertical Scroll layout (x=0, increasing y)
    const pages = pagesOf(doc);
    expect(pages).toHaveLength(3);
    expect(pages.map((p) => p.name)).toEqual(['Page 5', 'Page 6', 'Page 7']);
    expect(pages[1].x).toBe(0);
    expect(pages[1].y).toBeGreaterThan(pages[0].height);
    expect(pages[2].y).toBeGreaterThan(pages[1].y + pages[1].height);

    // Margins created real guides around the pages
    expect(doc.guides?.x).toEqual([24, 512 - 24]);
    expect(doc.guides?.y.slice(0, 2)).toEqual([24, 1024 - 24]);
    expect(doc.guides?.y.length).toBe(6);

    // Layers: 2 vector + 2 text = 4 layers; activeLayerId is Layer 3 (index 2)
    expect(doc.layers).toHaveLength(4);
    expect(doc.layers.map((l) => l.type)).toEqual(['vector', 'vector', 'text', 'text']);
    expect(doc.activeLayerId).toBe(doc.layers[2].id);
  });

  it('createConfiguredDoc supports Side by Side and Other (grid) page layouts and preserves JSON roundtrip', () => {
    const sid = newSession();
    const rowDoc = createConfiguredDoc(sid, {
      width: 400,
      height: 300,
      pageCount: 2,
      pageLayout: 'row',
      colorTag: '#ef4444',
      dpi: 150,
    });
    const rowPages = pagesOf(rowDoc);
    expect(rowPages[1].y).toBe(0);
    expect(rowPages[1].x).toBeGreaterThan(rowPages[0].width);

    const gridDoc = createConfiguredDoc(sid, {
      width: 400,
      height: 300,
      pageCount: 4,
      pageLayout: 'grid',
      gridCols: 3,
      pageGapPx: 20,
      margins: { top: 10, bottom: 20, left: 30, right: 40 },
    });
    const gridPages = pagesOf(gridDoc);
    expect(gridPages[1].x).toBe(420);
    expect(gridPages[2].x).toBe(840);
    expect(gridPages[3].x).toBe(0);
    expect(gridPages[3].y).toBe(320);
    expect(gridDoc.guides?.x.slice(0, 2)).toEqual([30, 360]);
    expect(gridDoc.guides?.y.slice(0, 2)).toEqual([10, 280]);

    const spreadDoc = createConfiguredDoc(sid, {
      width: 400,
      height: 300,
      pageCount: 3,
      pageLayout: 'spreads',
      pageGapPx: 50,
    });
    const spreadPages = pagesOf(spreadDoc);
    // Cover on right (x = 400, y = 0), then spread 2-3 side by side at y = 350
    expect(spreadPages[0]).toMatchObject({ x: 400, y: 0 });
    expect(spreadPages[1]).toMatchObject({ x: 0, y: 350 });
    expect(spreadPages[2]).toMatchObject({ x: 400, y: 350 });

    const cloned = JSON.parse(JSON.stringify(rowDoc));
    expect(cloned.colorTag).toBe('#ef4444');
    expect(cloned.dpi).toBe(150);
  });

  it('PageEditOverlay uses shared categorized presets (Recent | Print | Web | Mobile) and records chosen preset in Recent', () => {
    const sid = newSession();
    const doc = createDoc('Overlay Test', 800, 600, '#ffffff');
    doc.layers = [newVectorLayer('Shapes', [{ type: 'rect', x: 10, y: 10, w: 50, h: 50, fill: '#3b82f6', stroke: null, strokeWidth: 0, radius: 0 }])];
    addDoc(sid, doc);

    const el = mount(createElement(PageEditOverlay, {
      sessionId: sid,
      doc: getDoc(sid, doc.id)!,
      view: { x: 0, y: 0, zoom: 1 },
    }));

    const pickBtn = el.querySelector('button.opt-pick') as HTMLButtonElement;
    act(() => { pickBtn.click(); });

    const tabs = [...document.querySelectorAll('.page-preset-tabs [role="tab"]')] as HTMLButtonElement[];
    expect(tabs.map((t) => t.textContent?.trim())).toEqual(['Recent', 'Print', 'Web', 'Mobile']);

    act(() => { tabs.find((t) => t.textContent?.trim() === 'Mobile')!.click(); });
    const items = [...document.querySelectorAll('.page-preset-item')] as HTMLButtonElement[];
    const storyItem = items.find((b) => b.textContent?.includes('Story / Reel 9:16'))!;
    expect(storyItem).toBeTruthy();
    expect(storyItem.querySelector('.preset-menu-glyph .aspect-glyph')).not.toBeNull();
    expect(storyItem.querySelector('.page-preset-item-dims')?.textContent).toContain('1080 × 1920');

    act(() => { storyItem.click(); });

    const updated = getDoc(sid, doc.id)!;
    expect(updated.width).toBe(1080);
    expect(updated.height).toBe(1920);
    expect(readRecentPresets()[0]).toMatchObject({ label: 'Story / Reel 9:16', width: 1080, height: 1920 });
  });
});
