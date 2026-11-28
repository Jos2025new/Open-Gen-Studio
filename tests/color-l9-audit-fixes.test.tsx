// @vitest-environment jsdom
import { act, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Popover } from '../src/components/ui/Popover';
import { InlineSlider } from '../src/components/designer/InlineControls';
import { ColorSetupControl } from '../src/components/designer/ColorSetupControl';
import { installHomeKeyGuard } from '../src/components/shell/homeGuard';
import { createDoc } from '../src/engine/design/doc';
import { recordPrecisionRender } from '../src/engine/design/precisionCompositionStage';
import { setUi } from '../src/store/store';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }
});

afterEach(() => {
  if (root) {
    act(() => { root!.unmount(); });
    root = null;
  }
  host?.remove();
  host = null;
  document.body.innerHTML = '';
});

function mount(node: React.ReactNode) {
  if (!host) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  act(() => { root!.render(node); });
}

function PopoverHarness({ withPalette = false }: { withPalette?: boolean }) {
  const [open, setOpen] = useState(true);
  const [sliderVal, setSliderVal] = useState(50);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <div>
      <button ref={anchor} type="button" onClick={() => setOpen((v) => !v)}>Anchor</button>
      {withPalette && <div className="popover cmd-palette" role="dialog" aria-label="Command palette">Palette</div>}
      <Popover open={open} anchor={anchor} onClose={() => setOpen(false)} label="Test Popover">
        <div>
          <InlineSlider label="Amount" value={sliderVal} min={0} max={100} onChange={setSliderVal} />
          <select aria-label="Native select" defaultValue="a">
            <option value="a">A</option>
            <option value="b">B</option>
          </select>
        </div>
      </Popover>
    </div>
  );
}

const dialogByLabel = (label: string) => document.querySelector(`[role="dialog"][aria-label="${label}"]`);

function pressEscape(target: EventTarget, init?: KeyboardEventInit) {
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ...init }));
  });
}

describe('Popover Escape edge cases and ColorSetupControl render honesty (L9 audit fixes)', () => {
  it('does not close Popover on IME composing Escape, CommandPalette open, or native <select> Escape', () => {
    mount(<PopoverHarness />);
    expect(dialogByLabel('Test Popover')).not.toBeNull();

    // IME composition Escape must not close the popover.
    pressEscape(document.body, { isComposing: true });
    expect(dialogByLabel('Test Popover')).not.toBeNull();

    // Escape on native <select> must not close the popover.
    const select = document.querySelector('select[aria-label="Native select"]')!;
    pressEscape(select);
    expect(dialogByLabel('Test Popover')).not.toBeNull();

    // Escape while CommandPalette is open must not close the background popover.
    mount(<PopoverHarness withPalette />);
    pressEscape(document.body);
    expect(dialogByLabel('Test Popover')).not.toBeNull();

    // Once CommandPalette is gone, plain Escape closes the popover.
    mount(<PopoverHarness withPalette={false} />);
    pressEscape(document.body);
    expect(dialogByLabel('Test Popover')).toBeNull();
  });

  it('lets InlineSlider Escape cancel an out-of-range draft before a second Escape closes the Popover', () => {
    mount(<PopoverHarness />);
    const input = document.querySelector('input[aria-label="Amount value"]') as HTMLInputElement;
    expect(input).not.toBeNull();

    // Type out-of-range draft "999" (range is 0..100).
    const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      nativeSetter.call(input, '999');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(input.value).toBe('999');

    // First Escape cancels draft and keeps Popover open.
    pressEscape(input);
    expect(dialogByLabel('Test Popover')).not.toBeNull();
    expect(input.value).toBe('50');

    // Second Escape closes the Popover.
    pressEscape(input);
    expect(dialogByLabel('Test Popover')).toBeNull();
  });

  it('ColorSetupControl truthfully reports active linear backend vs 8-bit 2D fallback (including FX layers)', () => {
    const doc = createDoc('HDR Sheet', 200, 120, '#ffffff');
    doc.color = {
      workingProfile: 'builtin:srgb',
      precision: '16-bit',
      missingProfilePolicy: 'assume-srgb',
      intent: 'relative-colorimetric',
      bpc: true,
    };

    recordPrecisionRender(doc.id, 'webgl2', null);
    mount(<ColorSetupControl sessionId="ses_1" doc={doc} />);
    const pill = document.querySelector('button[aria-label^="Color setup"]') as HTMLButtonElement;
    act(() => { pill.click(); });
    expect(document.querySelector('[data-testid="precision-render-status"]')?.textContent).toContain('active linear compositor (webgl2)');

    // When the stage falls back to 8-bit 2D (e.g. FX layer), the notice updates reactively.
    act(() => {
      recordPrecisionRender(doc.id, 'canvas2d', 'FX layers unsupported');
    });
    expect(document.querySelector('[data-testid="precision-render-status"]')?.textContent).toContain('canvas fell back to 8-bit 2D (FX layers unsupported)');

    // Even before a render is recorded, a doc with a visible FX layer reports the 8-bit 2D fallback honestly.
    const fxDoc = createDoc('FX Sheet', 200, 120, '#ffffff');
    fxDoc.color = { ...doc.color };
    fxDoc.layers = [{
      id: 'fx_1', type: 'fx', name: 'Blur', visible: true, locked: false, opacity: 1, blend: 'normal',
      fx: { kind: 'blur', radius: 4 },
    } as never];
    mount(<ColorSetupControl sessionId="ses_1" doc={fxDoc} />);
    expect(document.querySelector('[data-testid="precision-render-status"]')?.textContent).toContain('visible FX layers currently render via 8-bit 2D fallback');

    // A visible FX layer with opacity 0 does not trigger the fallback notice, nor does stale 8-bit canvas2d (fallback_reason: null).
    const zeroFxDoc = createDoc('Zero FX Sheet', 200, 120, '#ffffff');
    zeroFxDoc.color = { ...doc.color };
    zeroFxDoc.layers = [{
      id: 'fx_0', type: 'fx', name: 'Hidden Blur', visible: true, locked: false, opacity: 0, blend: 'normal',
      fx: { kind: 'blur', radius: 4 },
    } as never];
    recordPrecisionRender(zeroFxDoc.id, 'canvas2d', null);
    mount(<ColorSetupControl sessionId="ses_1" doc={zeroFxDoc} />);
    expect(document.querySelector('[data-testid="precision-render-status"]')?.textContent).toContain('linear high-precision compositor enabled');
  });

  it('closes Popover on Escape even when opened from inside .home while installHomeKeyGuard is active', () => {
    installHomeKeyGuard();
    act(() => { setUi({ home: true }); });
    try {
      function HomePopover() {
        const [open, setOpen] = useState(true);
        const anchor = useRef<HTMLButtonElement>(null);
        return (
          <div className="home">
            <button ref={anchor} type="button" onClick={() => setOpen((v) => !v)}>Home trigger</button>
            <Popover open={open} anchor={anchor} onClose={() => setOpen(false)} label="Home Popover">
              <div>Inside Home Popover</div>
            </Popover>
          </div>
        );
      }
      mount(<HomePopover />);
      expect(dialogByLabel('Home Popover')).not.toBeNull();
      const trigger = document.querySelector('.home button') as HTMLButtonElement;
      pressEscape(trigger);
      expect(dialogByLabel('Home Popover')).toBeNull();
    } finally {
      act(() => { setUi({ home: false }); });
    }
  });
});
