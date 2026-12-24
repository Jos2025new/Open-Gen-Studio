// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExportPanel } from '../src/components/designer/ExportPanel';
import { createDoc, newTextLayer, newVectorLayer } from '../src/engine/design/doc';
import { addPage } from '../src/engine/design/pageOps';
import { hasVisibleContent, isNearUniform, parseColor } from '../src/engine/design/exportContrast';
import { BUILTIN_EXPORTS, DEFAULT_EXPORT } from '../src/engine/design/exportSettings';
import { layerObjects } from '../src/engine/design/objectOps';
import { setObjectPicks } from '../src/engine/design/objectSelection';
import { setSettings, useStore } from '../src/store/store';

const preview = vi.hoisted(() => ({
  promise: new Promise<HTMLCanvasElement>(() => undefined),
  sample: null as Uint8ClampedArray | null,
  spy: vi.fn(),
  exportSpy: vi.fn(async () => ({ files: [{ name: 'Pasteboard-Card-objects.pdf', mime: 'application/pdf', bytes: new Blob(['%PDF']) }], notices: [] as string[] })),
}));
vi.mock('../src/lib/idb', async (original) => ({ ...await original<typeof import('../src/lib/idb')>(), stateDb: { get: async () => undefined, set: async () => undefined } }));
vi.mock('../src/engine/design/exportDesign', async (original) => ({
  ...await original<typeof import('../src/engine/design/exportDesign')>(),
  prepareDesignPreview: (...args: unknown[]) => {
    preview.spy(...args);
    return preview.promise;
  },
  prepareDesignExport: (...args: unknown[]) => (preview.exportSpy as (...a: unknown[]) => Promise<unknown>)(...args),
  deliverDesignExport: (file: { name: string }) => file.name,
}));
vi.mock('../src/engine/design/exportContrast', async (original) => ({
  ...await original<typeof import('../src/engine/design/exportContrast')>(),
  samplePreview: () => preview.sample,
}));

const pages = vi.hoisted(() => ({ single: vi.fn(async () => ({ name: 'o.png', mime: 'image/png', bytes: new Blob(['x']) })) }));
vi.mock('../src/engine/design/pagesExport', async (original) => ({ ...await original<typeof import('../src/engine/design/pagesExport')>(), exportSinglePage: pages.single }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const layer = newVectorLayer('Rect', [{ type: 'rect', x: 10, y: 8, w: 20, h: 10, radius: 0, fill: '#ff0000', stroke: null, strokeWidth: 0 }]);
const base = { ...createDoc('Doc', 120, 80), layers: [layer], activeLayerId: layer.id };
let host: HTMLDivElement, root: Root;

const mount = (doc = base) => act(() => { root.render(createElement(ExportPanel, { sessionId: 's', doc })); });
const click = (el: Element | null | undefined) => { expect(el).toBeTruthy(); act(() => { (el as HTMLElement).click(); }); };
const toAdvance = () => {
  const adv = [...document.body.querySelectorAll('[aria-label="Export mode"] [role="tab"]')].find((b) => b.textContent?.trim() === 'Advance');
  click(adv);
};
const mountAdv = (doc = base) => { mount(doc); toAdvance(); };
const text = () => document.body.textContent ?? '';
const byText = (label: string, selector = 'button') => [...document.body.querySelectorAll(selector)].find((e) => e.textContent?.includes(label));
const field = (label: string) =>
  [...document.body.querySelectorAll('button')].find(
    (b) =>
      b.getAttribute('aria-label') === label
      || b.getAttribute('aria-label')?.startsWith(`${label} · `)
      || b.querySelector('.opt-label')?.textContent === label,
  );
const choose = (label: string, option: string) => {
  click(field(label));
  const opt = [...document.body.querySelectorAll('[role="option"]')].find((e) => e.textContent?.startsWith(option));
  click(opt);
};
const nums = () =>
  [
    document.querySelector<HTMLInputElement>('input[aria-label="Export width"]'),
    document.querySelector<HTMLInputElement>('input[aria-label="Export height"]'),
    document.querySelector<HTMLInputElement>('input[aria-label="Export DPI"]'),
  ].filter((el): el is HTMLInputElement => el !== null);

beforeEach(() => { vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; setSettings({ designExportPresets: [], designExportPinned: [] }); });

describe('export panel', () => {
  it('Simple mode: shows Simple | Advance tabs, category rail, Saved empty state, Instagram Fit to 4:5 chip, and Color bg footer popover', () => {
    mount();
    const modeTabs = [...document.querySelectorAll('[aria-label="Export mode"] [role="tab"]')];
    expect(modeTabs.map((b) => b.textContent?.trim())).toEqual(['Simple', 'Advance']);

    const catTabs = [...document.querySelectorAll('[aria-label="Export categories"] [role="tab"]')];
    expect(catTabs.map((b) => b.textContent?.trim())).toEqual(['Canvas', 'Share', 'Print', 'Work', 'Apps', 'Saved']);

    // Default tab is Canvas: exports current canvas directly (no preset cards) with live preview and extension button
    expect(document.querySelectorAll('.new-doc-preset-card')).toHaveLength(0);
    expect(document.querySelector('.export-simple-preview.is-canvas .export-preview-frame')).not.toBeNull();
    expect(document.querySelector('.export-ext-btn')?.textContent?.trim()).toBe('.PNG');

    // Typing a known extension in Name dynamically updates the extension pill and strips the suffix
    const nameInput = document.querySelector<HTMLInputElement>('#export-name-simple')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(nameInput, 'poster.pdf');
      nameInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(document.querySelector('.export-ext-btn')?.textContent?.trim()).toBe('.PDF');
    expect(nameInput.value).toBe('poster');
    // Switch back to png via typing
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(nameInput, 'poster.png');
      nameInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(document.querySelector('.export-ext-btn')?.textContent?.trim()).toBe('.PNG');

    // Share presets
    click(catTabs.find((b) => b.textContent?.trim() === 'Share'));
    const shareCards = [...document.querySelectorAll('.new-doc-preset-card')];
    expect(shareCards.map((c) => c.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('WhatsApp'), expect.stringContaining('Instagram'), expect.stringContaining('Lightweight web')]),
    );

    // Select Instagram -> defaults to 4:5 with Keep content inside checked, can switch to Use original ratio and back
    click(shareCards.find((c) => c.textContent?.includes('Instagram')));
    expect(text()).toContain('1080 × 1350 px');
    const keepCheck = document.querySelector('.export-fit-check input') as HTMLInputElement | null;
    expect(keepCheck?.checked).toBe(true);
    expect(text()).toContain('Use original ratio');
    click(byText('Use original ratio'));
    expect(text()).toContain('Fit to 4:5');
    click(byText('Fit to 4:5'));
    expect(text()).toContain('Use original ratio');

    // Switch to PNG preset via Work -> Portfolio, open Color bg footer popover
    click(catTabs.find((b) => b.textContent?.trim() === 'Work'));
    click(byText('Portfolio', '.new-doc-preset-card'));
    click(document.querySelector('[aria-label="Transparent background"], [aria-label^="Background"]') as Element);
    expect(document.querySelector('.new-doc-foot-pop')).not.toBeNull();
    click(document.querySelector('.new-doc-foot-pop [aria-label="White background"]'));

    // Saved empty state when no custom presets exist
    click(catTabs.find((b) => b.textContent?.trim() === 'Saved'));
    expect(text()).toContain('No saved presets yet.');
  });

  it('unlocks scopes/scales/DPI for high-precision raster formats, exposes TIFF compression & PDF/X-4 bleed/marks, and keeps PDF/X-4 native-canvas-only', () => {
    mountAdv();
    choose('Format', 'EXR float');
    expect(text()).toContain('Full canvas · 1×');
    expect(text()).toContain('Scene-linear master');
    expect(text()).toContain('Working profile: sRGB (IEC 61966-2.1)');
    expect(document.querySelector('[aria-label="Format options"]')).toBeNull();
    const exrTabs = [...document.querySelectorAll<HTMLButtonElement>('.export-area-tabs button')];
    expect(exrTabs[0]?.disabled).toBe(false);
    expect(exrTabs[1]?.disabled).toBe(false);
    expect(exrTabs[2]?.disabled).toBe(false);
    expect(exrTabs[4]?.disabled).toBe(false);
    expect(nums()).toHaveLength(3);
    expect(document.querySelector('[aria-label="Add scale"]')).toBeNull();
    expect(text()).toContain('Doc.exr');

    // TIFF 16-bit allows None/LZW/Deflate (no JPEG); TIFF CMYK allows JPEG + Quality
    choose('Format', 'TIFF 16-bit');
    click(document.querySelector('[aria-label="Format options"]'));
    click(field('TIFF compression'));
    const t16Opts = [...document.body.querySelectorAll('[role="option"]')];
    expect(t16Opts.map((e) => e.textContent)).toEqual(['None', 'LZW', 'Deflate']);
    click(t16Opts[2]); // pick Deflate to close nested OptionSelect
    click(document.querySelector('[aria-label="Format options"]')); // close Format options popover
    choose('Format', 'TIFF CMYK');
    click(document.querySelector('[aria-label="Format options"]'));
    choose('TIFF compression', 'JPEG');
    expect(document.querySelector<HTMLInputElement>('input[aria-label="TIFF JPEG quality"]')).not.toBeNull();
    click(document.querySelector('[aria-label="Format options"]')); // close Format options popover

    // PDF/X-4 keeps native-size canvas restriction and shows Bleed + Crop marks dynamically
    choose('Format', 'PDF/X-4');
    expect(text()).toContain('Full canvas · native size · single file');
    const pdfxTabs = [...document.querySelectorAll<HTMLButtonElement>('.export-area-tabs button')];
    expect(pdfxTabs[0]?.disabled).toBe(false);
    expect(pdfxTabs.slice(1).every((b) => b.disabled)).toBe(true);
    expect(nums()).toHaveLength(0);
    const bleedInput = document.querySelector<HTMLInputElement>('input[aria-label="PDF/X-4 bleed"]')!;
    expect(bleedInput.value).toBe('3');
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(bleedInput, '5');
      bleedInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(text()).toContain('5 mm bleed');
    expect(text()).not.toContain('3 mm bleed');
    choose('Format', 'PNG');
    expect([...document.querySelectorAll<HTMLButtonElement>('.export-area-tabs button')][1]?.disabled).toBe(false);
    expect(nums()).toHaveLength(3);
  });

  it('stacks menus opened inside a popover above it', () => {
    act(() => { root.render(createElement('div', { className: 'popover', style: { zIndex: 100 } }, createElement(ExportPanel, { sessionId: 's', doc: base }))); });
    toAdvance();
    click(field('Format'));
    const menus = [...document.body.querySelectorAll<HTMLElement>('body > .popover')];
    expect(menus).toHaveLength(1);
    expect(Number(menus[0].style.zIndex)).toBeGreaterThan(100);
  });

  it('uses the app controls: no native select, format menu with purposes', () => {
    mountAdv();
    expect(document.querySelectorAll('select').length).toBe(0);
    click(field('Format'));
    for (const note of ['Best for sharing', 'Images and complex illustrations', 'Smaller files for websites', 'Scalable, for web and logos', 'Documents and printing']) expect(text()).toContain(note);
    expect(document.querySelectorAll('select').length).toBe(0);
  });

  it('switches the preset label to edited when a setting differs, and keeps a stable preview box', () => {
    mountAdv({ ...base, lastExport: { settings: { ...DEFAULT_EXPORT, format: 'webp', quality: 80, preset: 'web' } } });
    const label = () => document.querySelector('[aria-label="Export preset"]')!.textContent;
    expect(label()).toContain('Lightweight web');
    choose('Format', 'PNG');
    expect(label()).toContain('Lightweight web (edited)');
    expect(document.querySelector('.export-preview-frame')).not.toBeNull();
    expect(document.querySelector('.new-doc-foot button[type="submit"]')).not.toBeNull();
  });

  it('sets physical DPI metadata without resampling pixel dimensions', () => {
    mountAdv();
    const [w, h, dpi] = nums();
    expect([w.value, h.value, dpi.value]).toEqual(['120', '80', '72']);
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(dpi, '144');
      dpi.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const [w2, h2, dpi2] = nums();
    expect([w2.value, h2.value, dpi2.value, document.querySelector('[role=alert]')?.textContent]).toEqual(['120', '80', '144', undefined]);
  });

  it('chooses the area with the app tabs', () => {
    mountAdv();
    const tabs = [...document.querySelectorAll('.export-area-tabs button')];
    expect(tabs.map((b) => b.textContent)).toEqual(['Canvas', 'Pages', 'Drawing', 'Selection', 'Layer']);
    click(tabs[2]);
    expect(document.querySelector('.export-area-tabs .is-active')?.textContent).toBe('Drawing');
    expect((tabs[3] as HTMLButtonElement).disabled).toBe(true);
    click(tabs[4]);
    expect(document.querySelector('[aria-label="Target layer"]')).not.toBeNull();
  });

  it('says edited for a changed preset, and Custom only when none applies', () => {
    mountAdv({ ...base, lastExport: { settings: { ...DEFAULT_EXPORT, format: 'png', base: 'home-print' } } });
    expect(document.querySelector('[aria-label="Export preset"]')!.textContent).toContain('Print at home (edited)');
    act(() => root.unmount());
    root = createRoot(host);
    mountAdv();
    expect(document.querySelector('[aria-label="Export preset"]')!.textContent).toContain('Custom');
  });

  it('shows one File name with the real result names, and Prefix only when multiple outputs or prefix is set', () => {
    mountAdv();
    const line = () => document.querySelector('[data-testid="export-names"]')?.textContent;
    expect(line()).toBe('Doc.png');
    expect(document.querySelector('input[aria-label="Name"]')).not.toBeNull();
    expect(text()).not.toContain('Prefix');
    act(() => root.unmount());
    document.body.innerHTML = '';
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    mountAdv({ ...base, lastExport: { settings: { ...DEFAULT_EXPORT, prefix: 'app_', outputs: [{ scale: 1, suffix: '', format: 'png' }, { scale: 2, suffix: '@2x', format: 'png' }] } } });
    expect(line()).toBe('app_Doc.png, app_Doc@2x.png · ZIP');
    expect(document.querySelector('input[aria-label="Prefix"]')).not.toBeNull();
  });

  it('shows Quality for JPG and contextual SVG options inside Format options popover', () => {
    mountAdv();
    expect(document.querySelector('[aria-label="Format options"]')).toBeNull();
    choose('Format', 'JPG');
    click(document.querySelector('[aria-label="Format options"]'));
    expect(field('Quality')?.textContent).toContain('High');
    choose('Format', 'SVG');
    if (document.querySelector('[aria-label="Format options"]')?.getAttribute('aria-expanded') !== 'true') {
      click(document.querySelector('[aria-label="Format options"]'));
    }
    expect(field('Quality')).toBeUndefined();
    expect(text()).toContain('Minify');
  });

  it('shows paper, bleed and marks only for Print shop, and Prefix for several outputs', () => {
    mountAdv();
    const main = () => document.querySelector('.export-panel')!.textContent!;
    expect(main()).not.toContain('Orientation');
    expect(main()).not.toContain('Bleed');
    act(() => root.unmount());
    root = createRoot(host);
    mountAdv({ ...base, lastExport: { settings: BUILTIN_EXPORTS.find((p) => p.id === 'print-shop')!.settings } });
    for (const label of ['Orientation', 'Bleed', 'Crop marks']) expect(main()).toContain(label);
    expect(main()).not.toContain('Prefix');
    act(() => root.unmount());
    root = createRoot(host);
    mountAdv({ ...base, lastExport: { settings: BUILTIN_EXPORTS.find((p) => p.id === 'ios')!.settings } });
    expect(main()).toContain('Prefix');
  });

  it('shows a labelled, readable background', () => {
    mountAdv({ ...base, background: '#ffffff' });
    expect(document.querySelector('[aria-label="White background"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('[aria-label="Transparent background"]')?.getAttribute('aria-pressed')).toBe('false');
  });

  it('judges the rendered preview: a white raster layer on a white page is flagged', async () => {
    const white = { id: 'r', name: 'Paint', type: 'raster', visible: true, x: 0, y: 0, width: 100, height: 60, opacity: 1, blend: 'normal' } as never;
    const doc = { ...base, background: '#ffffff', layers: [white] };
    expect(hasVisibleContent(doc)).toBe(true);
    const white64 = new Uint8ClampedArray(64 * 64 * 4).fill(255);
    expect(isNearUniform(white64, parseColor('#ffffff'))).toBe(true);
    const marked = white64.slice();
    for (let i = 0; i < 4 * 64 * 4; i += 4) marked.set([0, 0, 0, 255], i);
    expect(isNearUniform(marked, parseColor('#ffffff'))).toBe(false);
    expect(isNearUniform(new Uint8ClampedArray(64 * 64 * 4), null)).toBe(true);
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:p', revokeObjectURL: () => undefined });
    vi.useFakeTimers();
    try {
      preview.promise = Promise.resolve(document.createElement('canvas'));
      preview.sample = white64;
      mountAdv(doc);
      await act(async () => { await vi.advanceTimersByTimeAsync(600); });
      expect(document.querySelector('[role="note"]')?.textContent).toContain('white on a white page');
      preview.sample = marked;
      act(() => root.unmount());
      root = createRoot(host);
      mountAdv(doc);
      await act(async () => { await vi.advanceTimersByTimeAsync(600); });
      expect(document.querySelector('[role="note"]')).toBeNull();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      preview.promise = new Promise(() => undefined);
      preview.sample = null;
    }
  });

  it('keeps ExportPanel CSS clean, rem-based, and under 30 KB', () => {
    const legacyCss = readFileSync('src/styles/designer-export.css', 'utf8');
    expect(legacyCss).not.toMatch(/\.opt\s*\{/);
    expect(legacyCss).not.toMatch(/!important/);
    expect(legacyCss.length).toBeLessThan(5000);
    const panelCss = readFileSync('src/components/designer/ExportPanel.css', 'utf8');
    expect(panelCss).not.toMatch(/!important/);
    expect(panelCss.length).toBeLessThan(30_000);
  });

  it('shows the scale unit in rows', () => {
    mountAdv();
    click(document.querySelector('[aria-label="Add scale"]'));
    expect(field('Scale of file 2')?.textContent).toContain('2×');
  });

  it('offers the text choice only for SVG or PDF of a document with text', () => {
    const toSvg = () => choose('Format', 'SVG');
    mountAdv();
    toSvg();
    expect(text()).not.toContain('Convert to paths');
    act(() => root.unmount());
    document.body.innerHTML = '';
    host = document.createElement('div'); document.body.append(host);
    root = createRoot(host);
    mountAdv({ ...base, layers: [layer, newTextLayer('T', 'Hi', { x: 1, y: 1, width: 10 })] as never });
    expect(text()).not.toContain('Convert to paths');
    toSvg();
    click(document.querySelector('[aria-label="Format options"]'));
    expect(field('Text')?.textContent).toContain('Embed fonts');
    click(field('Text'));
    expect(text()).toContain('Convert to paths');
  });

  it('shows only the fields that apply', () => {
    mountAdv();
    expect(document.querySelector('[aria-label="Transparent background"]')).not.toBeNull();
    expect(document.querySelector('[aria-label="Format options"]')).toBeNull();
    choose('Format', 'JPG');
    click(document.querySelector('[aria-label="Format options"]'));
    expect(field('Quality')).toBeDefined();
    expect(document.querySelector('[aria-label="Transparent background"]')).toBeNull();
    choose('Format', 'PDF');
    if (document.querySelector('[aria-label="Format options"]')?.getAttribute('aria-expanded') !== 'true') {
      click(document.querySelector('[aria-label="Format options"]'));
    }
    choose('PDF page', 'Paper');
    expect(nums()).toHaveLength(0);
    expect(text()).toContain('Orientation');
    expect(field('PDF page')?.textContent).toContain('Paper');
    expect(text()).toContain('Raster resolution');
  });

  it('adds and removes scale rows and counts the files', () => {
    mountAdv();
    click(document.querySelector('[aria-label="Add scale"]'));
    expect(text()).toContain('2 files');
    click(byText('Add scale'));
    expect(text()).toContain('3 files');
    click(document.querySelector('[aria-label="Remove file 3"]'));
    click(document.querySelector('[aria-label="Remove file 2"]'));
    expect(text()).not.toContain('files ·');
    choose('Format', 'PDF');
    if (document.querySelector('[aria-label="Format options"]')?.getAttribute('aria-expanded') !== 'true') {
      click(document.querySelector('[aria-label="Format options"]'));
    }
    choose('PDF page', 'Paper');
    expect(document.querySelector('[aria-label="Add scale"]')).toBeNull();
    expect(document.querySelectorAll('select').length).toBe(0);
  });

  it('deletes an own preset only after an inline confirmation', () => {
    setSettings({ designExportPresets: [{ id: 'mine', name: 'Mine', settings: DEFAULT_EXPORT }] });
    mountAdv({ ...base, lastExport: { settings: { ...DEFAULT_EXPORT, preset: 'mine' } } });
    click(byText('Delete preset'));
    expect(text()).toContain('Delete “Mine”?');
    click(byText('Cancel'));
    expect(useStore.getState().settings.designExportPresets).toHaveLength(1);
    click(byText('Delete preset'));
    click([...document.querySelectorAll('button')].filter((b) => b.textContent === 'Delete preset').at(-1));
    expect(useStore.getState().settings.designExportPresets).toHaveLength(0);
  });

  it('exports picked objects whole, past the page edge, from Selection', async () => {
    const shape = { type: 'rect' as const, x: 100, y: 8, w: 60, h: 10, radius: 0, fill: '#ff0000', stroke: null, strokeWidth: 0 };
    const wide = { ...newVectorLayer('Wide', [shape]), id: 'wide-layer' };
    const doc = { ...base, layers: [wide], activeLayerId: wide.id };
    act(() => setObjectPicks(doc.id, [{ layerId: wide.id, ids: [layerObjects(wide)[0].id] }]));
    pages.single.mockClear();
    try {
      mountAdv(doc);
      click([...document.querySelectorAll('.export-area-tabs button')].find((b) => b.textContent === 'Selection'));
      expect(field('Selection type')?.textContent).toContain('Objects');
      choose('Selection type', 'Whole objects');
      expect(document.querySelector('.export-area-tabs .is-active')?.textContent).toBe('Selection');
      await act(async () => { document.querySelector<HTMLButtonElement>('.new-doc-foot button[type="submit"]')!.click(); });
      // The page ends at x = 120; the file keeps the object's full 60 px.
      expect(pages.single).toHaveBeenCalledOnce();
      expect((pages.single.mock.calls[0] as unknown as [{ width: number }])[0].width).toBeGreaterThanOrEqual(60);
      choose('Selection type', 'Objects');
      expect(field('Selection type')?.textContent).not.toContain('Whole');
    } finally {
      act(() => setObjectPicks(doc.id, null));
    }
  });

  it('supports whole-objects in pasteboard: validates, previews unclipped bounds, scales width/long-side, honors Name, and keeps PDF', async () => {
    const pasteboard = { type: 'rect' as const, x: 200, y: 10, w: 60, h: 20, radius: 0, fill: '#00ff00', stroke: null, strokeWidth: 0 };
    const offLayer = { ...newVectorLayer('Off', [pasteboard]), id: 'off-layer' };
    const doc = { ...base, layers: [offLayer], activeLayerId: offLayer.id };
    const setInput = (el: HTMLInputElement, val: string) => act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => setObjectPicks(doc.id, [{ layerId: offLayer.id, ids: [layerObjects(offLayer)[0].id] }]));
    pages.single.mockClear();
    preview.spy.mockClear();
    preview.exportSpy.mockClear();
    vi.useFakeTimers();
    try {
      mountAdv(doc);
      click([...document.querySelectorAll('.export-area-tabs button')].find((b) => b.textContent === 'Selection'));
      // Plain Objects clips to the page and fails in pasteboard.
      const submitBtn = () => document.querySelector<HTMLButtonElement>('.new-doc-foot button[type="submit"]')!;
      expect(submitBtn().disabled).toBe(true);

      choose('Selection type', 'Whole objects');
      expect(submitBtn().disabled).toBe(false);
      expect(text()).toContain('60 × 20 px');

      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      expect(preview.spy).toHaveBeenCalled();
      const [prevDoc, prevSettings] = preview.spy.mock.calls.at(-1) as [{ width: number; height: number }, { area: string }];
      expect(prevDoc).toMatchObject({ width: 60, height: 20 });
      expect(prevSettings.area).toBe('canvas');

      const nameInput = document.querySelector<HTMLInputElement>('input[aria-label="Name"]')!;
      setInput(nameInput, 'Pasteboard Card');
      const widthInput = document.querySelector<HTMLInputElement>('input[aria-label="Export width"]')!;
      setInput(widthInput, '120');
      expect(text()).toContain('120 × 40 px');
      expect(text()).toContain('Pasteboard-Card-objects.png');

      await act(async () => { submitBtn().click(); });
      expect(pages.single).toHaveBeenCalledOnce();
      expect(pages.single.mock.calls[0]).toEqual([
        expect.objectContaining({ width: 60, height: 20 }),
        undefined,
        expect.objectContaining({ scale: 2, format: 'png', fileName: 'Pasteboard-Card-objects.png' }),
      ]);

      choose('Format', 'PDF');
      expect(field('Selection type')?.textContent).toContain('Whole objects');
      expect(text()).toContain('Pasteboard-Card-objects.pdf');
      await act(async () => { submitBtn().click(); });
      expect(preview.exportSpy).toHaveBeenCalledOnce();
      expect((preview.exportSpy.mock.calls[0] as unknown[])[0]).toMatchObject({ width: 60, height: 20 });
      expect((preview.exportSpy.mock.calls[0] as unknown[])[1]).toMatchObject({ area: 'canvas', format: 'pdf' });
      expect((preview.exportSpy.mock.calls[0] as unknown[])[5]).toBe('Pasteboard Card-objects');

      // Also verify size: 'long-side' scales against the unclipped object bounds.
      pages.single.mockClear();
      const longDoc = {
        ...doc,
        lastExport: {
          settings: { ...DEFAULT_EXPORT, area: 'objects' as const, size: 'long-side' as const, pixels: 180 },
          target: JSON.stringify([{ layerId: offLayer.id, ids: [layerObjects(offLayer)[0].id] }]),
        },
      };
      act(() => root.unmount());
      root = createRoot(host);
      mountAdv(longDoc);
      choose('Selection type', 'Whole objects');
      expect(text()).toContain('180 × 60 px');
      await act(async () => { submitBtn().click(); });
      expect(pages.single).toHaveBeenCalledOnce();
      expect((pages.single.mock.calls[0] as unknown[])[2]).toMatchObject({ scale: 3, format: 'png' });
    } finally {
      vi.useRealTimers();
      act(() => setObjectPicks(doc.id, null));
    }
  });

  it('hides the page list until Pages is chosen, and exposes multi-page context + PDF/X-4 page scope (B4)', () => {
    mountAdv();
    expect(document.querySelector('.pages-export-section')).toBeNull();

    const added = addPage(base, { name: 'Page 2', x: 300, y: 0, width: 300, height: 500, background: '#f0f0f0' });
    const multiDoc = { ...added.doc, activePageId: added.page.id };
    act(() => root.unmount());
    root = createRoot(host);
    mountAdv(multiDoc as never);

    expect(text()).toContain('Page 2 · 300 × 500 px');
    const pagesTab = [...document.querySelectorAll('.export-area-tabs button')].find((b) => b.textContent?.startsWith('Pages'));
    click(pagesTab);
    const section = document.querySelector('.pages-export-section') as HTMLElement | null;
    expect(section).not.toBeNull();
    expect(section?.querySelectorAll('.export-page-row')).toHaveLength(2);

    choose('Format', 'PDF/X-4');
    expect(text()).toContain('Page 2 · native size · single file');
    expect(field('PDF pages')?.textContent).toContain('Active page (Page 2)');

    choose('PDF pages', 'All pages (2)');
    expect(text()).toContain('All 2 pages · native sizes · single PDF/X-4');
    expect(text()).toContain('2 pages · native sizes');
  });

  it('does not duplicate Paper/Bleed/Crop marks inside Format options popover and shows bg swatch for alpha pro formats in Simple mode', () => {
    mount();
    choose('Format', 'PNG 16-bit');
    expect(document.querySelector('[aria-label="Transparent background"], [aria-label^="Background"]')).not.toBeNull();
    choose('Format', 'TIFF CMYK');
    expect(document.querySelector('[aria-label="Transparent background"], [aria-label^="Background"]')).toBeNull();

    toAdvance();
    choose('Format', 'PDF');
    click(document.querySelector('[aria-label="Format options"]'));
    choose('PDF page', 'Print shop');
    const pop = document.querySelector('.export-fmt-opts-pop');
    expect(pop).not.toBeNull();
    expect(pop?.textContent).not.toContain('Bleed');
    expect(pop?.textContent).not.toContain('Crop marks');
    expect(pop?.textContent).not.toContain('Raster resolution');
  });
});
