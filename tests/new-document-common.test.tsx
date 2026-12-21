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

import { NewDocumentDialog } from '../src/components/designer/NewDocumentDialog';
import { sessionDocs } from '../src/engine/design/docActions';
import { PAGE_PRESETS } from '../src/engine/design/pagePresets';
import { pagesOf } from '../src/engine/design/pages';
import { newSession, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;

function unmountDialog() {
  if (root) {
    act(() => {
      root!.unmount();
    });
    root = null;
  }
  host?.remove();
  host = null;
}

function mountDialog(sessionId: string, onClose = vi.fn()) {
  unmountDialog();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(createElement(NewDocumentDialog, { open: true, sessionId, onClose }));
  });
  return {
    dialog: document.querySelector('[role="dialog"][aria-label="New document"]') as HTMLDivElement,
    onClose,
  };
}

function setInputValue(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function setSelectValue(el: HTMLSelectElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function switchToAdvance(dialog: HTMLElement) {
  const advTab = [...dialog.querySelectorAll('[aria-label="New document mode"] [role="tab"]')].find(
    (b) => b.textContent?.trim() === 'Advance',
  ) as HTMLButtonElement;
  act(() => {
    advTab.click();
  });
}

function getCreateButton(dialog: HTMLElement): HTMLButtonElement {
  return [...dialog.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Create') as HTMLButtonElement;
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  localStorage.clear();
  useStore.setState({ sessions: {}, activeSessionId: '' });
});

afterEach(() => {
  if (root) {
    act(() => {
      root!.unmount();
    });
    root = null;
  }
  host?.remove();
  host = null;
  document.body.innerHTML = '';
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('New Document Dialog — Common Flows (Simple & Advance)', () => {
  it('Simple: creates docs from Recent, Print, Web, and Mobile categories and uses Design N placeholder when name is empty', () => {
    const categories = ['Recent', 'Print', 'Web', 'Mobile'] as const;
    const expectedIds = ['square-1-1', 'us-letter', 'opengraph', 'iphone-screen'] as const;

    categories.forEach((catLabel, idx) => {
      const sid = newSession();
      const onClose = vi.fn();
      const { dialog } = mountDialog(sid, onClose);

      const catTabs = [...dialog.querySelectorAll('[aria-label="Preset categories"] [role="tab"]')] as HTMLButtonElement[];
      const tab = catTabs.find((b) => b.textContent?.trim() === catLabel)!;
      act(() => {
        tab.click();
      });
      expect(tab.getAttribute('aria-selected')).toBe('true');

      const expectedPreset = PAGE_PRESETS.find((p) => p.id === expectedIds[idx])!;
      const cards = [...dialog.querySelectorAll('.new-doc-preset-card')] as HTMLButtonElement[];
      const targetCard = cards.find((c) => c.textContent?.includes(expectedPreset.label))!;
      expect(targetCard).toBeTruthy();

      act(() => {
        targetCard.click();
      });
      expect(targetCard.getAttribute('aria-selected')).toBe('true');

      // Leave Name empty -> placeholder "Design 1"
      const nameInput = dialog.querySelector('input[aria-label="Document name"]') as HTMLInputElement;
      expect(nameInput.placeholder).toBe('Design 1');
      expect(nameInput.value).toBe('');

      act(() => {
        getCreateButton(dialog).click();
      });

      const docs = sessionDocs(sid);
      expect(docs).toHaveLength(1);
      expect(docs[0].name).toBe('Design 1');
      expect(docs[0].width).toBe(expectedPreset.width);
      expect(docs[0].height).toBe(expectedPreset.height);
      expect(docs[0].dpi).toBe(expectedPreset.dpi ?? 72);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('Simple: double-clicking a preset card creates the doc immediately and closes', () => {
    const sid = newSession();
    const onClose = vi.fn();
    const { dialog } = mountDialog(sid, onClose);

    const webTab = [...dialog.querySelectorAll('[aria-label="Preset categories"] [role="tab"]')].find(
      (b) => b.textContent?.trim() === 'Web',
    ) as HTMLButtonElement;
    act(() => {
      webTab.click();
    });

    const hdCard = [...dialog.querySelectorAll('.new-doc-preset-card')].find((c) =>
      c.textContent?.includes('HD 720p'),
    ) as HTMLButtonElement;
    act(() => {
      hdCard.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });

    const docs = sessionDocs(sid);
    expect(docs).toHaveLength(1);
    expect(docs[0].width).toBe(1280);
    expect(docs[0].height).toBe(720);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Simple: Color bg (transparent / white / custom) and Color tag from footer popups', () => {
    // 1) White bg + Red dot tag
    const sid1 = newSession();
    const { dialog: d1 } = mountDialog(sid1);

    act(() => {
      (d1.querySelector('button[aria-label="Background color"]') as HTMLButtonElement).click();
    });
    expect(document.querySelector('[role="dialog"][aria-label="Background color"]')).not.toBeNull();
    act(() => {
      (document.querySelector('button[aria-label="White background"]') as HTMLButtonElement).click();
    });
    // Switch back to transparent then custom
    act(() => {
      (document.querySelector('button[aria-label="Transparent background"]') as HTMLButtonElement).click();
    });
    act(() => {
      (document.querySelector('button[aria-label="White background"]') as HTMLButtonElement).click();
    });

    // Open Color tag popup
    act(() => {
      (d1.querySelector('button[aria-label="Color tag"]') as HTMLButtonElement).click();
    });
    const tagPop = document.querySelector('[role="dialog"][aria-label="Color tag"]')!;
    expect(tagPop).not.toBeNull();
    const greenDot = tagPop.querySelector('button[aria-label="Color tag Green"]') as HTMLButtonElement;
    act(() => {
      greenDot.click();
    });
    expect(greenDot.getAttribute('aria-pressed')).toBe('true');

    act(() => {
      getCreateButton(d1).click();
    });
    expect(sessionDocs(sid1)[0].background).toBe('#ffffff');
    expect(sessionDocs(sid1)[0].colorTag).toBe('#22c55e');

    // 2) Custom background color via InlineColor hex input + custom color tag + clear
    const sid2 = newSession();
    const { dialog: d2 } = mountDialog(sid2);
    act(() => {
      (d2.querySelector('button[aria-label="Background color"]') as HTMLButtonElement).click();
    });
    const bgPop = document.querySelector('[role="dialog"][aria-label="Background color"]')!;
    const inlineColorBtn = bgPop.querySelector('button.opt-color') as HTMLButtonElement;
    act(() => {
      inlineColorBtn.click();
    });
    const hexInput = document.querySelector('input.swatch-hex[aria-label="Hex"]') as HTMLInputElement;
    expect(hexInput).not.toBeNull();
    act(() => {
      setInputValue(hexInput, '#1a2b3c');
    });

    // Also test transparent explicitly in a 3rd doc after setting custom, or verify #1a2b3c here
    act(() => {
      (d2.querySelector('button[aria-label="Color tag"]') as HTMLButtonElement).click();
    });
    const customTag = document.querySelector('input[aria-label="Custom color tag"]') as HTMLInputElement;
    act(() => {
      setInputValue(customTag, '#abcdef');
    });
    act(() => {
      getCreateButton(d2).click();
    });
    expect(sessionDocs(sid2)[0].background).toBe('#1a2b3c');
    expect(sessionDocs(sid2)[0].colorTag).toBe('#abcdef');

    // 3) Transparent background explicit selection
    const sid3 = newSession();
    const { dialog: d3 } = mountDialog(sid3);
    act(() => {
      (d3.querySelector('button[aria-label="Background color"]') as HTMLButtonElement).click();
    });
    act(() => {
      (document.querySelector('button[aria-label="White background"]') as HTMLButtonElement).click();
      (document.querySelector('button[aria-label="Transparent background"]') as HTMLButtonElement).click();
    });
    act(() => {
      getCreateButton(d3).click();
    });
    expect(sessionDocs(sid3)[0].background).toBeNull();
  });

  it('Advance: Preset dropdown (Custom + categories), 1K/2K/4K + 6K/8K, keeps aspect ratio when changing preset with active resolution, and Orientation swap', () => {
    const sid = newSession();
    const { dialog } = mountDialog(sid);
    switchToAdvance(dialog);

    const wInput = dialog.querySelector('input[aria-label="New document width"]') as HTMLInputElement;
    const hInput = dialog.querySelector('input[aria-label="New document height"]') as HTMLInputElement;
    const presetBtn = dialog.querySelector('button[aria-label="Document preset"]') as HTMLButtonElement;
    expect(presetBtn.textContent).toContain('Custom');

    // Open styled preset dropdown & pick Desktop 16:9 from Web
    act(() => {
      presetBtn.click();
    });
    const pop = document.querySelector('.new-doc-preset-pop')!;
    expect(pop).not.toBeNull();
    const webTab = [...pop.querySelectorAll('[role="tab"]')].find((b) => b.textContent?.trim() === 'Web') as HTMLButtonElement;
    act(() => {
      webTab.click();
    });
    const desktopOpt = [...pop.querySelectorAll('.page-preset-item')].find((b) =>
      b.textContent?.includes('Desktop 16:9'),
    ) as HTMLButtonElement;
    act(() => {
      desktopOpt.click();
    });
    expect(wInput.value).toBe('1920');
    expect(hInput.value).toBe('1080');
    expect(presetBtn.textContent).toContain('Desktop 16:9');

    // Scale with 1K, 2K, 4K, and '+' -> 6K / 8K
    const findChip = (label: string) =>
      [...dialog.querySelectorAll('.new-doc-chip-btn')].find((b) => b.textContent?.trim() === label) as HTMLButtonElement;

    act(() => { findChip('1K').click(); });
    expect([wInput.value, hInput.value]).toEqual(['1024', '576']);

    act(() => { findChip('4K').click(); });
    expect([wInput.value, hInput.value]).toEqual(['4096', '2304']);

    const moreResBtn = dialog.querySelector('button[aria-label="More resolutions (6K, 8K)"]') as HTMLButtonElement;
    act(() => { moreResBtn.click(); });
    act(() => { findChip('6K').click(); });
    expect([wInput.value, hInput.value]).toEqual(['6144', '3456']);
    act(() => { findChip('8K').click(); });
    expect([wInput.value, hInput.value]).toEqual(['8192', '4608']);

    // Activate 2K, then switch preset to Story / Reel 9:16 -> preserves 9:16 aspect scaled to 2048 longest side!
    act(() => { findChip('2K').click(); });
    expect([wInput.value, hInput.value]).toEqual(['2048', '1152']);

    act(() => { presetBtn.click(); });
    const pop2 = document.querySelector('.new-doc-preset-pop')!;
    const mobileTab = [...pop2.querySelectorAll('[role="tab"]')].find((b) => b.textContent?.trim() === 'Mobile') as HTMLButtonElement;
    act(() => { mobileTab.click(); });
    const storyOpt = [...pop2.querySelectorAll('.page-preset-item')].find((b) =>
      b.textContent?.includes('Story / Reel 9:16'),
    ) as HTMLButtonElement;
    act(() => { storyOpt.click(); });
    expect([wInput.value, hInput.value]).toEqual(['1152', '2048']);

    // Orientation swap: Portrait -> Landscape swaps dims and resets preset to Custom
    const landscapeBtn = dialog.querySelector('button[aria-label="Landscape"]') as HTMLButtonElement;
    act(() => { landscapeBtn.click(); });
    expect([wInput.value, hInput.value]).toEqual(['2048', '1152']);
    expect(presetBtn.textContent).toContain('Custom');

    // Selecting Custom inside dropdown keeps current custom dims
    act(() => { presetBtn.click(); });
    const customOpt = document.querySelector('.new-doc-preset-custom-btn') as HTMLButtonElement;
    act(() => { customOpt.click(); });
    expect([wInput.value, hInput.value]).toEqual(['2048', '1152']);
  });

  it('Advance: Color space, Precision, Side by Side / Scroll / Facing pages / Grid (Cols + Gap), Margins (linked/unlinked), and bidirectional Layers', () => {
    const sid = newSession();
    const { dialog } = mountDialog(sid);
    switchToAdvance(dialog);

    // Display P3 + 16-bit
    act(() => {
      setSelectValue(dialog.querySelector('select[aria-label="Color space"]') as HTMLSelectElement, 'display-p3');
      setSelectValue(
        dialog.querySelector('select[aria-label="New document color precision"]') as HTMLSelectElement,
        '16-bit',
      );
    });

    // Test layout switching: Side by Side -> Scroll -> Other (Facing pages -> Grid)
    act(() => { (dialog.querySelector('button[aria-label="Side by Side"]') as HTMLButtonElement).click(); });
    act(() => { (dialog.querySelector('button[aria-label="Scroll"]') as HTMLButtonElement).click(); });
    act(() => { (dialog.querySelector('button[aria-label="Other layouts"]') as HTMLButtonElement).click(); });

    const facingBtn = [...dialog.querySelectorAll('button')].find((b) => b.textContent?.includes('Facing pages'))!;
    expect(facingBtn.getAttribute('aria-pressed')).toBe('true');

    const gridBtn = [...dialog.querySelectorAll('button')].find((b) => b.textContent?.includes('Grid'))!;
    act(() => { gridBtn.click(); });
    expect(gridBtn.getAttribute('aria-pressed')).toBe('true');

    act(() => {
      setInputValue(dialog.querySelector('input[aria-label="N. Pages"]') as HTMLInputElement, '4');
      setInputValue(dialog.querySelector('input[aria-label="Start Page"]') as HTMLInputElement, '10');
      setInputValue(dialog.querySelector('input[aria-label="Grid columns"]') as HTMLInputElement, '2');
      setInputValue(dialog.querySelector('input[aria-label="Page gap"]') as HTMLInputElement, '30');
    });

    // Unlink margins -> set 4 distinct sides
    const linkBtn = dialog.querySelector('button[aria-label="Unlink margins"]') as HTMLButtonElement;
    act(() => { linkBtn.click(); });
    expect(linkBtn.getAttribute('aria-label')).toBe('Link all margins');
    act(() => {
      setInputValue(dialog.querySelector('input[aria-label="Margin Top"]') as HTMLInputElement, '10');
      setInputValue(dialog.querySelector('input[aria-label="Margin Bottom"]') as HTMLInputElement, '20');
      setInputValue(dialog.querySelector('input[aria-label="Margin Left"]') as HTMLInputElement, '30');
      setInputValue(dialog.querySelector('input[aria-label="Margin Right"]') as HTMLInputElement, '40');
    });

    // Bidirectional Layers: edit N. Layers -> 5, then add Text layer -> N. Layers becomes 6, Start layer -> 4
    const nLayersInput = dialog.querySelector('input[aria-label="N. Layers"]') as HTMLInputElement;
    act(() => { setInputValue(nLayersInput, '5'); });
    expect((dialog.querySelector('[aria-label="Raster layers count"]') as HTMLElement).textContent).toBe('5');

    act(() => {
      (dialog.querySelector('button[aria-label="Increase Text layers"]') as HTMLButtonElement).click();
    });
    expect(nLayersInput.value).toBe('6');
    act(() => {
      setInputValue(dialog.querySelector('input[aria-label="Start layer"]') as HTMLInputElement, '4');
    });

    act(() => { getCreateButton(dialog).click(); });

    const doc = sessionDocs(sid)[0];
    expect(doc.color?.workingProfile).toBe('builtin:display-p3');
    expect(doc.color?.precision).toBe('16-bit');

    const pages = pagesOf(doc);
    expect(pages).toHaveLength(4);
    expect(pages.map((p) => p.name)).toEqual(['Page 10', 'Page 11', 'Page 12', 'Page 13']);
    // 2 cols, 1080px width + 30px gap => col 1 at x=0, col 2 at x=1110, row 2 at y=1110
    expect(pages[1]).toMatchObject({ x: 1110, y: 0 });
    expect(pages[2]).toMatchObject({ x: 0, y: 1110 });
    expect(pages[3]).toMatchObject({ x: 1110, y: 1110 });

    // Guides from asymmetric margins on 2x2 grid
    expect(doc.guides?.x).toEqual([30, 1040, 1140, 2150]);
    expect(doc.guides?.y).toEqual([10, 1060, 1120, 2170]);

    // Layers: 5 raster + 1 text, active is index 3 (Layer 4)
    expect(doc.layers).toHaveLength(6);
    expect(doc.layers.map((l) => l.type)).toEqual(['raster', 'raster', 'raster', 'raster', 'raster', 'text']);
    expect(doc.activeLayerId).toBe(doc.layers[3].id);

    // Also verify 32-bit-float precision, sRGB, and re-linking margins syncs to Top
    const sid2 = newSession();
    const { dialog: d2 } = mountDialog(sid2);
    switchToAdvance(d2);
    act(() => {
      setSelectValue(
        d2.querySelector('select[aria-label="New document color precision"]') as HTMLSelectElement,
        '32-bit-float',
      );
      (d2.querySelector('button[aria-label="Unlink margins"]') as HTMLButtonElement).click();
    });
    act(() => {
      setInputValue(d2.querySelector('input[aria-label="Margin Top"]') as HTMLInputElement, '12');
      setInputValue(d2.querySelector('input[aria-label="Margin Bottom"]') as HTMLInputElement, '99');
    });
    act(() => {
      (d2.querySelector('button[aria-label="Link all margins"]') as HTMLButtonElement).click();
    });
    expect((d2.querySelector('input[aria-label="Margin Bottom"]') as HTMLInputElement).value).toBe('12');
    act(() => { getCreateButton(d2).click(); });
    expect(sessionDocs(sid2)[0].color).toMatchObject({
      workingProfile: 'builtin:srgb',
      precision: '32-bit-float',
    });
  });
});

