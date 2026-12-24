// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ColorPlane } from '../src/components/designer/ColorPlane';
import { ColorChannels } from '../src/components/designer/ColorChannels';
import { ColorSpacesPanel } from '../src/components/designer/ColorSpacesPanel';
import { StudioMobileTabs } from '../src/components/studio/StudioMobileTabs';
import { useDialogFocus } from '../src/components/ui/useDialogFocus';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(node: React.ReactElement) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => { root!.render(node); });
  return host;
}

afterEach(() => {
  if (root) { act(() => { root!.unmount(); }); root = null; }
  if (host) { host.remove(); host = null; }
});

describe('Bloque 4 — Designer UI / Focus / Mobile / Color audit fixes', () => {
  it('ColorPlane guards against zero-sized rect and invalid hex/negative hue without emitting NaN', () => {
    const onChange = vi.fn();
    const el = mount(<ColorPlane value="bad" hue={-30} onHueChange={vi.fn()} onChange={onChange} />);
    const plane = el.querySelector('.color-plane') as HTMLDivElement;
    expect(plane).not.toBeNull();
    const dot = el.querySelector('.color-plane-point') as HTMLSpanElement;
    expect(dot.style.left).not.toContain('NaN');
    expect(dot.style.top).not.toContain('NaN');

    // Zero-size bounding rect (jsdom default) must not emit #NaNNaNNaN
    act(() => {
      plane.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    });
    expect(onChange).not.toHaveBeenCalled();

    // Keyboard step with negative hue must emit valid #rrggbb
    act(() => {
      plane.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));
    });
    expect(onChange).toHaveBeenCalled();
    expect(onChange.mock.calls[0][0]).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('ColorChannels allows clearing numeric input temporarily and restores on blur', () => {
    const onChange = vi.fn();
    const el = mount(<ColorChannels value="#336699" hue={210} onHueChange={vi.fn()} onChange={onChange} />);
    const satInput = el.querySelector('input[aria-label="Saturation value"]') as HTMLInputElement;
    expect(satInput).not.toBeNull();
    const orig = satInput.value;

    const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      satInput.focus();
      nativeSetter.call(satInput, '');
      satInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(satInput.value).toBe('');
    expect(onChange).not.toHaveBeenCalled();

    act(() => {
      satInput.blur();
    });
    expect(satInput.value).toBe(orig);
  });

  it('ColorSpacesPanel does not coerce empty input to 0 on Lab channel edit', () => {
    const onChange = vi.fn();
    const el = mount(<ColorSpacesPanel mode="lab" value="#336699" onChange={onChange} />);
    const aInput = el.querySelector('input[aria-label="Green-Red (a*)"]') as HTMLInputElement;
    expect(aInput).not.toBeNull();
    const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      aInput.focus();
      nativeSetter.call(aInput, '');
      aInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(aInput.value).toBe('');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('useDialogFocus skips hidden focusable elements and focuses the first visible control', () => {
    function Demo() {
      const ref = useRef<HTMLDivElement>(null);
      useDialogFocus(true, ref);
      return (
        <div ref={ref} tabIndex={-1}>
          <button type="button" id="hidden-btn">Hidden</button>
          <button type="button" id="visible-btn">Visible</button>
        </div>
      );
    }
    // Simulate offsetParent null for hidden-btn and non-null for visible-btn
    const origDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
      configurable: true,
      get() { return (this as HTMLElement).id === 'visible-btn' ? document.body : null; },
    });
    try {
      const el = mount(<Demo />);
      const vis = el.querySelector('#visible-btn');
      expect(document.activeElement).toBe(vis);
    } finally {
      if (origDesc) Object.defineProperty(HTMLElement.prototype, 'offsetParent', origDesc);
    }
  });

  it('StudioMobileTabs supports roving tabIndex and ArrowRight/ArrowLeft switching', () => {
    const onChange = vi.fn();
    const el = mount(<StudioMobileTabs tab="chat" onChange={onChange} />);
    const tabs = el.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    expect(tabs[0].tabIndex).toBe(0);
    expect(tabs[1].tabIndex).toBe(-1);

    act(() => {
      tabs[0].dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));
    });
    expect(onChange).toHaveBeenCalledWith('board');
    expect(document.activeElement).toBe(tabs[1]);
  });

  it('designer-mobile-dock.css keeps vertical scroll on .mbs-body and scopes overflow:hidden to layers', () => {
    const css = readFileSync('src/styles/designer-mobile-dock.css', 'utf8');
    expect(css).toContain('.ws-designer .mbs-body {\n    padding: 0.25rem 0.5rem 0.375rem;\n    overflow-y: auto;\n    overflow-x: hidden;');
    expect(css).toContain('.ws-designer .mbs-body:has(.layers-module-wrap) {\n    overflow: hidden;');
  });
});
