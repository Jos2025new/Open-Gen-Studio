// @vitest-environment jsdom
import { createElement, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Popover } from '../src/components/ui/Popover';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe('Popover auto-close on wheel, offscreen anchor, and hidden strip', () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    (globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver = ResizeObserverStub;
    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(() => {
    host.remove();
    document.body.innerHTML = '';
  });

  it('closes on external wheel (canvas pan/zoom) but stays open when wheeling inside the popover', async () => {
    let closedCount = 0;
    function Harness() {
      const ref = useRef<HTMLButtonElement>(null);
      const [open, setOpen] = useState(true);
      return (
        <div>
          <button ref={ref} type="button">Stroke</button>
          <Popover open={open} anchor={ref} onClose={() => { closedCount++; setOpen(false); }} label="Stroke">
            <div className="inner-swatch">Picker</div>
          </Popover>
        </div>
      );
    }

    const root = createRoot(host);
    await act(async () => { root.render(createElement(Harness)); });
    const dialog = document.querySelector<HTMLElement>('.popover[role="dialog"]');
    expect(dialog).not.toBeNull();

    // Wheel inside popover keeps it open.
    await act(async () => {
      dialog!.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 40 }));
    });
    expect(closedCount).toBe(0);
    expect(document.querySelector('.popover[role="dialog"]')).not.toBeNull();

    // Wheel outside popover (e.g. canvas zoom/pan) closes it.
    await act(async () => {
      document.body.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 80 }));
    });
    expect(closedCount).toBe(1);
    expect(document.querySelector('.popover[role="dialog"]')).toBeNull();
    await act(async () => { root.unmount(); });
  });

  it('closes immediately when anchor strip becomes .is-hidden or scrolls out of viewport', async () => {
    let closed = false;
    function Harness() {
      const ref = useRef<HTMLButtonElement>(null);
      const [open, setOpen] = useState(true);
      return (
        <div className="contextual-action-strip">
          <button ref={ref} type="button">Stroke</button>
          <Popover open={open} anchor={ref} onClose={() => { closed = true; setOpen(false); }} label="Stroke">
            <div>Picker</div>
          </Popover>
        </div>
      );
    }

    const root = createRoot(host);
    await act(async () => { root.render(createElement(Harness)); });
    const strip = host.querySelector<HTMLElement>('.contextual-action-strip')!;
    const btn = strip.querySelector<HTMLButtonElement>('button')!;
    btn.getBoundingClientRect = () => ({ left: 200, right: 260, top: 200, bottom: 230, width: 60, height: 30, x: 200, y: 200, toJSON: () => ({}) });

    expect(document.querySelector('.popover[role="dialog"]')).not.toBeNull();

    await act(async () => {
      strip.classList.add('is-hidden');
      await Promise.resolve();
    });
    expect(closed).toBe(true);
    expect(document.querySelector('.popover[role="dialog"]')).toBeNull();
    await act(async () => { root.unmount(); });
  });

  it('closes when a visible anchor scrolls outside the viewport', async () => {
    let closed = false;
    function Harness() {
      const ref = useRef<HTMLButtonElement>(null);
      const [open, setOpen] = useState(true);
      return (
        <div>
          <button ref={ref} type="button">Stroke</button>
          <Popover open={open} anchor={ref} onClose={() => { closed = true; setOpen(false); }} label="Stroke">
            <div>Picker</div>
          </Popover>
        </div>
      );
    }

    const root = createRoot(host);
    await act(async () => { root.render(createElement(Harness)); });
    const btn = host.querySelector<HTMLButtonElement>('button')!;
    btn.getBoundingClientRect = () => ({ left: 100, right: 160, top: -60, bottom: -20, width: 60, height: 40, x: 100, y: -60, toJSON: () => ({}) });

    await act(async () => {
      window.dispatchEvent(new Event('scroll'));
    });
    expect(closed).toBe(true);
    expect(document.querySelector('.popover[role="dialog"]')).toBeNull();
    await act(async () => { root.unmount(); });
  });
});
