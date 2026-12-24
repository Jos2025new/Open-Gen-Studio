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
import { MAX_SIDE } from '../src/engine/design/canvasSize';
import { sessionDocs } from '../src/engine/design/docActions';
import {
  RECENT_DOC_PRESETS_KEY,
  presetsByCategory,
  readRecentPresets,
} from '../src/engine/design/pagePresets';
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

function pickOption(container: ParentNode, ariaLabel: string, value: string) {
  act(() => {
    (container.querySelector(`button[aria-label="${ariaLabel}"]`) as HTMLButtonElement).click();
  });
  act(() => {
    (document.querySelector(`.new-doc-opt-pop [role="option"][data-value="${value}"]`) as HTMLButtonElement).click();
  });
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

function pressEscape(target: EventTarget = document) {
  const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  act(() => {
    target.dispatchEvent(ev);
  });
  return ev;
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

describe('New Document Dialog — Edge Cases & Adversarial Attacks', () => {
  it('Adversarial names: special chars preserved, whitespace-only falls back to Design N, very long name handled', () => {
    const special = 'sdmni12@~4545-dllpc,ñl,zx ,.c';
    const sid = newSession();

    // 1) Special chars
    const { dialog: d1 } = mountDialog(sid);
    act(() => {
      setInputValue(d1.querySelector('input[aria-label="Document name"]') as HTMLInputElement, special);
      getCreateButton(d1).click();
    });
    expect(sessionDocs(sid)[0].name).toBe(special);

    // 2) Spaces only -> Design 2
    const { dialog: d2 } = mountDialog(sid);
    act(() => {
      setInputValue(d2.querySelector('input[aria-label="Document name"]') as HTMLInputElement, '     \t  ');
      getCreateButton(d2).click();
    });
    expect(sessionDocs(sid)[1].name).toBe('Design 2');

    // 3) Very long name (5000 chars)
    const longName = 'A'.repeat(5000);
    const { dialog: d3 } = mountDialog(sid);
    act(() => {
      setInputValue(d3.querySelector('input[aria-label="Document name"]') as HTMLInputElement, longName);
      getCreateButton(d3).click();
    });
    expect(sessionDocs(sid)[2].name).toBe(longName);
  });

  it('Adversarial giant dimensions (1480000 × 2100000 mm): clamps canvas to MAX_SIDE and tests orientation/DPI validity', () => {
    const sid = newSession();
    const { dialog } = mountDialog(sid);
    switchToAdvance(dialog);

    pickOption(dialog, 'New document unit', 'mm');
    act(() => {
      setInputValue(dialog.querySelector('input[aria-label="New document width"]') as HTMLInputElement, '1480000');
      setInputValue(dialog.querySelector('input[aria-label="New document height"]') as HTMLInputElement, '2100000');
    });

    // Also test Orientation swap on giant portrait dimensions (1480000 x 2100000 mm):
    // Both sides clamp to MAX_SIDE (8192), so pxW === pxH === 8192 and Landscape swap becomes a no-op!
    const wInput = dialog.querySelector('input[aria-label="New document width"]') as HTMLInputElement;
    const hInput = dialog.querySelector('input[aria-label="New document height"]') as HTMLInputElement;
    act(() => {
      (dialog.querySelector('button[aria-label="Landscape"]') as HTMLButtonElement).click();
    });
    expect(wInput.value).toBe('2100000');
    expect(hInput.value).toBe('1480000');
  });

  it('Adversarial giant dimensions (1480000 × 2100000 mm): clamps canvas to MAX_SIDE without hanging or NaN', () => {
    const sid = newSession();
    const { dialog } = mountDialog(sid);
    switchToAdvance(dialog);

    pickOption(dialog, 'New document unit', 'mm');
    act(() => {
      setInputValue(dialog.querySelector('input[aria-label="New document width"]') as HTMLInputElement, '1480000');
      setInputValue(dialog.querySelector('input[aria-label="New document height"]') as HTMLInputElement, '2100000');
    });

    const form = dialog.querySelector('form') as HTMLFormElement;
    expect(form.checkValidity()).toBe(true);

    act(() => {
      getCreateButton(dialog).click();
    });
    const docs = sessionDocs(sid);
    expect(docs).toHaveLength(1);
    expect(docs[0].width).toBe(MAX_SIDE);
    expect(docs[0].height).toBe(MAX_SIDE);
  });

  it('Adversarial out-of-range DPI (150123, 0, -10): checks whether HTML5 form validation blocks Create button / submit', () => {
    for (const badDpi of ['150123', '0', '-10']) {
      const sid = newSession();
      const { dialog } = mountDialog(sid);
      switchToAdvance(dialog);

      const form = dialog.querySelector('form') as HTMLFormElement;
      const dpiInput = dialog.querySelector('input[aria-label="Document DPI"]') as HTMLInputElement;
      act(() => {
        setInputValue(dpiInput, badDpi);
      });

      // If form lacks noValidate and input has min=1/max=2400, HTML5 constraint validation blocks real-browser submit!
      expect(form.noValidate || form.checkValidity()).toBe(true);

      act(() => {
        if (typeof form.requestSubmit === 'function') {
          form.requestSubmit(getCreateButton(dialog));
        } else {
          getCreateButton(dialog).click();
        }
      });

      const docs = sessionDocs(sid);
      expect(docs).toHaveLength(1);
      expect(docs[0].dpi).toBeGreaterThanOrEqual(1);
      expect(docs[0].dpi).toBeLessThanOrEqual(2400);
    }
  });

  it('Adversarial N. Pages (0, -3, 999) and Start Page (0, -1, 9999): checks HTML5 validation vs clamping', () => {
    const cases = [
      { pages: '0', start: '1' },
      { pages: '-3', start: '1' },
      { pages: '999', start: '1' },
      { pages: '2', start: '0' },
      { pages: '2', start: '-1' },
      { pages: '2', start: '9999' },
    ];

    for (const c of cases) {
      const sid = newSession();
      const { dialog } = mountDialog(sid);
      switchToAdvance(dialog);

      const form = dialog.querySelector('form') as HTMLFormElement;
      act(() => {
        setInputValue(dialog.querySelector('input[aria-label="N. Pages"]') as HTMLInputElement, c.pages);
        setInputValue(dialog.querySelector('input[aria-label="Start Page"]') as HTMLInputElement, c.start);
      });

      // Real browser check: would HTML5 validation block Create?
      expect(form.noValidate || form.checkValidity()).toBe(true);

      act(() => {
        if (typeof form.requestSubmit === 'function') {
          form.requestSubmit(getCreateButton(dialog));
        } else {
          getCreateButton(dialog).click();
        }
      });

      const docs = sessionDocs(sid);
      expect(docs).toHaveLength(1);
      const docPages = pagesOf(docs[0]);
      expect(docPages.length).toBeGreaterThanOrEqual(1);
      expect(docPages.length).toBeLessThanOrEqual(50);
    }
  });

  it('Adversarial Margins: > half page, negative, 0, and unlinked single-side > 0', () => {
    // 1) Margins > half page on 100x100 doc -> clamped to center (50) and deduplicated
    const sid1 = newSession();
    const { dialog: d1 } = mountDialog(sid1);
    switchToAdvance(d1);
    act(() => {
      setInputValue(d1.querySelector('input[aria-label="New document width"]') as HTMLInputElement, '100');
      setInputValue(d1.querySelector('input[aria-label="New document height"]') as HTMLInputElement, '100');
      setInputValue(d1.querySelector('input[aria-label="Margin Top"]') as HTMLInputElement, '80');
      getCreateButton(d1).click();
    });
    expect(sessionDocs(sid1)[0].guides).toEqual({ x: [50], y: [50] });

    // 2) Margins = 0 -> no guides
    const sid2 = newSession();
    const { dialog: d2 } = mountDialog(sid2);
    switchToAdvance(d2);
    act(() => {
      setInputValue(d2.querySelector('input[aria-label="Margin Top"]') as HTMLInputElement, '0');
      getCreateButton(d2).click();
    });
    expect(sessionDocs(sid2)[0].guides).toBeUndefined();

    // 3) Unlinked, only 1 side > 0 (Left = 18)
    const sid3 = newSession();
    const { dialog: d3 } = mountDialog(sid3);
    switchToAdvance(d3);
    act(() => {
      (d3.querySelector('button[aria-label="Unlink margins"]') as HTMLButtonElement).click();
    });
    act(() => {
      setInputValue(d3.querySelector('input[aria-label="Margin Left"]') as HTMLInputElement, '18');
      getCreateButton(d3).click();
    });
    expect(sessionDocs(sid3)[0].guides).toEqual({ x: [18], y: [] });

    // 4) Negative margin (-15): check HTML5 validation vs clamping to 0
    const sid4 = newSession();
    const { dialog: d4 } = mountDialog(sid4);
    switchToAdvance(d4);
    const form4 = d4.querySelector('form') as HTMLFormElement;
    act(() => {
      setInputValue(d4.querySelector('input[aria-label="Margin Top"]') as HTMLInputElement, '-15');
    });
    expect(form4.noValidate || form4.checkValidity()).toBe(true);
    act(() => {
      if (typeof form4.requestSubmit === 'function') form4.requestSubmit(getCreateButton(d4));
      else getCreateButton(d4).click();
    });
    expect(sessionDocs(sid4)).toHaveLength(1);
    expect(sessionDocs(sid4)[0].guides).toBeUndefined();
  });

  it('Adversarial Layers: manual N. Layers (0, 15, 50), cannot drop last active type to 0, and clamps Start layer when N. Layers drops below it', () => {
    const sid = newSession();
    const { dialog } = mountDialog(sid);
    switchToAdvance(dialog);

    const nLayersInput = dialog.querySelector('input[aria-label="N. Layers"]') as HTMLInputElement;
    const startLayerInput = dialog.querySelector('input[aria-label="Start layer"]') as HTMLInputElement;
    const rasterChipBtn = [...dialog.querySelectorAll('.new-doc-layer-chip-main')].find(
      (b) => b.textContent?.trim() === 'Raster',
    ) as HTMLButtonElement;
    const decRasterBtn = dialog.querySelector('button[aria-label="Decrease Raster layers"]') as HTMLButtonElement;

    // Initial state: Raster=1, total=1. Decrease button disabled, clicking chip main keeps >= 1
    expect(decRasterBtn.disabled).toBe(true);
    act(() => { rasterChipBtn.click(); });
    expect(nLayersInput.value).toBe('1');
    expect((dialog.querySelector('[aria-label="Raster layers count"]') as HTMLElement).textContent).toBe('1');

    // Increase Raster to 2 (only active type), then click Raster main chip button -> still must stay >= 1!
    act(() => {
      (dialog.querySelector('button[aria-label="Increase Raster layers"]') as HTMLButtonElement).click();
    });
    expect(nLayersInput.value).toBe('2');
    act(() => { rasterChipBtn.click(); });
    expect(Number(nLayersInput.value)).toBeGreaterThanOrEqual(1);

    // Edit N. Layers to 0 -> rejected / remains >= 1
    act(() => { setInputValue(nLayersInput, '0'); });
    expect(Number(nLayersInput.value)).toBeGreaterThanOrEqual(1);

    // Edit N. Layers to 15 -> 10 raster + 5 vector
    act(() => { setInputValue(nLayersInput, '15'); });
    expect(nLayersInput.value).toBe('15');
    expect((dialog.querySelector('[aria-label="Raster layers count"]') as HTMLElement).textContent).toBe('10');
    expect((dialog.querySelector('[aria-label="Vector layers count"]') as HTMLElement).textContent).toBe('5');

    // Set Start layer to 12, then reduce N. Layers below Start layer (e.g. 4) -> Start layer auto-clamps to 4
    act(() => { setInputValue(startLayerInput, '12'); });
    expect(startLayerInput.value).toBe('12');
    act(() => { setInputValue(nLayersInput, '4'); });
    expect(nLayersInput.value).toBe('4');
    expect(startLayerInput.value).toBe('4');

    // Edit N. Layers to 50 -> clamped to 30 (10 raster + 10 vector + 10 text)
    act(() => { setInputValue(nLayersInput, '50'); });
    expect(nLayersInput.value).toBe('30');

    act(() => { getCreateButton(dialog).click(); });
    const doc = sessionDocs(sid)[0];
    expect(doc.layers).toHaveLength(30);
    expect(doc.activeLayerId).toBe(doc.layers[3].id);
  });

  it('Adversarial localStorage: corrupted JSON, malformed array entries, and QuotaExceededError on setItem', () => {
    // 1) Invalid JSON -> fallback to curated defaults
    localStorage.setItem(RECENT_DOC_PRESETS_KEY, '{not-valid-json');
    const fallback = readRecentPresets();
    expect(fallback.length).toBeGreaterThan(0);
    expect(fallback[0].id).toBe('square-1-1');

    // 2) Array with malformed / hostile items (negative width/height should NOT become valid 1px entries!)
    localStorage.setItem(
      RECENT_DOC_PRESETS_KEY,
      JSON.stringify([
        null,
        123,
        {},
        { width: 'wide', height: 100, label: 'BadType' },
        { width: 200, height: 200, label: '   ' },
        { width: -50, height: 100, label: 'NegativeWidth' },
        { width: 0, height: 100, label: 'ZeroWidth' },
        { width: 640, height: 480, label: 'ValidCustom', dpi: 150, unit: 'px' },
      ]),
    );
    const cleaned = readRecentPresets();
    expect(cleaned.some((p) => p.label === 'ValidCustom')).toBe(true);
    expect(cleaned.some((p) => p.label === 'BadType')).toBe(false);
    expect(cleaned.some((p) => p.label === '')).toBe(false);
    expect(cleaned.some((p) => p.label === 'NegativeWidth')).toBe(false);
    expect(cleaned.some((p) => p.label === 'ZeroWidth')).toBe(false);

    // 3) QuotaExceededError when recording recent preset on Create -> doc still created & dialog still closes
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    const sid = newSession();
    const onClose = vi.fn();
    const { dialog } = mountDialog(sid, onClose);
    expect(() => {
      act(() => {
        getCreateButton(dialog).click();
      });
    }).not.toThrow();
    expect(sessionDocs(sid)).toHaveLength(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(presetsByCategory('recent').length).toBeGreaterThan(0);
  });

  it('Adversarial Escape key: closes only open popover (AdvancePresetDropdown / SimpleFooterSwatches) first, then closes dialog on second Escape', () => {
    // 1) SimpleFooterSwatches
    const sid1 = newSession();
    const onClose1 = vi.fn();
    const { dialog: d1 } = mountDialog(sid1, onClose1);

    act(() => {
      (d1.querySelector('button[aria-label="Color tag"]') as HTMLButtonElement).click();
    });
    expect(document.querySelector('[role="dialog"][aria-label="Color tag"]')).not.toBeNull();

    pressEscape();
    expect(document.querySelector('[role="dialog"][aria-label="Color tag"]')).toBeNull();
    expect(onClose1).not.toHaveBeenCalled();

    pressEscape();
    expect(onClose1).toHaveBeenCalledTimes(1);

    // 2) AdvancePresetDropdown
    const sid2 = newSession();
    const onClose2 = vi.fn();
    const { dialog: d2 } = mountDialog(sid2, onClose2);
    switchToAdvance(d2);

    act(() => {
      (d2.querySelector('button[aria-label="Document preset"]') as HTMLButtonElement).click();
    });
    expect(document.querySelector('.new-doc-preset-pop')).not.toBeNull();

    pressEscape();
    expect(document.querySelector('.new-doc-preset-pop')).toBeNull();
    expect(onClose2).not.toHaveBeenCalled();

    // 3) OptionSelect (Unit dropdown) inside Advance tab
    act(() => {
      (d2.querySelector('button[aria-label="New document unit"]') as HTMLButtonElement).click();
    });
    expect(document.querySelector('.new-doc-opt-pop')).not.toBeNull();
    pressEscape();
    expect(document.querySelector('.new-doc-opt-pop')).toBeNull();
    expect(onClose2).not.toHaveBeenCalled();

    pressEscape();
    expect(onClose2).toHaveBeenCalledTimes(1);
  });

  it('Adversarial nested Escape key: InlineColor inside SimpleFooterSwatches should close only InlineColor first', () => {
    // Nested InlineColor inside SimpleFooterSwatches Background popup:
    // First Escape should close ONLY InlineColor picker, keeping Background popup open
    const sid3 = newSession();
    const onClose3 = vi.fn();
    const { dialog: d3 } = mountDialog(sid3, onClose3);
    act(() => {
      (d3.querySelector('button[aria-label="Background color"]') as HTMLButtonElement).click();
    });
    const bgPop = document.querySelector('[role="dialog"][aria-label="Background color"]')!;
    act(() => {
      (bgPop.querySelector('button.opt-color') as HTMLButtonElement).click();
    });
    expect(document.querySelector('input.swatch-hex[aria-label="Hex"]')).not.toBeNull();

    pressEscape();
    // Nested InlineColor should close, keeping Background color popup open
    expect(document.querySelector('input.swatch-hex[aria-label="Hex"]')).toBeNull();
    expect(document.querySelector('[role="dialog"][aria-label="Background color"]')).not.toBeNull();
    expect(onClose3).not.toHaveBeenCalled();
  });

  it('Adversarial unit conversion px -> mm -> in -> px with margins > 0 and invalid/empty inputs ("")', () => {
    const sid = newSession();
    const { dialog } = mountDialog(sid);
    switchToAdvance(dialog);

    const wInput = dialog.querySelector('input[aria-label="New document width"]') as HTMLInputElement;
    const hInput = dialog.querySelector('input[aria-label="New document height"]') as HTMLInputElement;
    const mTop = dialog.querySelector('input[aria-label="Margin Top"]') as HTMLInputElement;
    const mRight = dialog.querySelector('input[aria-label="Margin Right"]') as HTMLInputElement;

    // 300 DPI, 1200x600 px, 75 px margins -> exact inches (4x2 in, 0.25 in) and clean roundtrip
    act(() => {
      setInputValue(dialog.querySelector('input[aria-label="Document DPI"]') as HTMLInputElement, '300');
      setInputValue(wInput, '1200');
      setInputValue(hInput, '600');
      setInputValue(mTop, '75');
    });
    expect(mRight.value).toBe('75');

    // px -> mm
    pickOption(dialog, 'New document unit', 'mm');
    expect(wInput.value).toBe('101.6');
    expect(hInput.value).toBe('50.8');
    expect(mTop.value).toBe('6.4');

    // mm -> in
    pickOption(dialog, 'New document unit', 'in');
    expect(wInput.value).toBe('4');
    expect(hInput.value).toBe('2');
    expect(Number(mTop.value)).toBeGreaterThan(0.2);

    // in -> px
    pickOption(dialog, 'New document unit', 'px');
    expect(wInput.value).not.toContain('NaN');
    expect(mTop.value).not.toContain('NaN');
    expect(Number(wInput.value)).toBeGreaterThan(1190);
    expect(Number(wInput.value)).toBeLessThan(1215);

    // Invalid empty inputs ("") across unit switches -> no NaN, preserves ""
    act(() => {
      setInputValue(wInput, '');
      setInputValue(hInput, '');
      setInputValue(mTop, '');
    });
    expect(getCreateButton(dialog).disabled).toBe(true);

    pickOption(dialog, 'New document unit', 'mm');
    expect(wInput.value).toBe('');
    expect(hInput.value).toBe('');
    expect(mTop.value).toBe('');
    expect(mRight.value).toBe('');

    pickOption(dialog, 'New document unit', 'in');
    pickOption(dialog, 'New document unit', 'px');
    expect(wInput.value).toBe('');
    expect(mTop.value).toBe('');
  });
});

