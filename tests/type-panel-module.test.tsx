// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const downloadSpy = vi.fn();
vi.mock('../src/lib/media', async (orig) => {
  const actual = await orig<typeof import('../src/lib/media')>();
  return { ...actual, downloadBlob: (...args: unknown[]) => downloadSpy(...args) };
});

import { TypePanelModule } from '../src/components/designer/TypePanelModule';
import { FontStudioModal } from '../src/components/designer/FontStudioModal';
import { SpecializedToolsModule } from '../src/components/designer/SpecializedToolsModule';
import { useTypeStudioStore } from '../src/components/designer/typeStudioStore';
import { addTextLayer, patchLayer, setActiveLayer } from '../src/engine/design/actions';
import { createDoc } from '../src/engine/design/doc';
import { addDoc, getDoc } from '../src/engine/design/docActions';
import { useStore } from '../src/store/store';
import type { TextLayer } from '../src/engine/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function mount(node: React.ReactElement) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => { root.render(node); });
  return {
    host,
    rerender: (next: React.ReactElement) => act(() => { root.render(next); }),
    unmount: () => { act(() => { root.unmount(); }); host.remove(); },
  };
}

describe('TypePanelModule & Glyph Studio integration', () => {
  const sid = useStore.getState().activeSessionId;

  beforeEach(() => {
    downloadSpy.mockClear();
    useTypeStudioStore.getState().resetAll();
    useStore.setState((st) => ({
      sessions: {
        ...st.sessions,
        [sid]: {
          ...st.sessions[sid],
          docs: [],
          activeDocId: null,
          fonts: [{ id: 'font_test1', family: 'Custom Grotesk', weight: 400, name: 'CustomGrotesk.otf' }],
        },
      },
    }));
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('shares FontProject state seamlessly between TypePanelModule and FontStudioModal', () => {
    const doc = createDoc('Type Sync', 800, 600);
    addDoc(sid, doc);

    const panel = mount(createElement(TypePanelModule, { sessionId: sid, doc: getDoc(sid, doc.id)! }));
    const famInput = panel.host.querySelector('input[aria-label="Font family"]') as HTMLInputElement;
    const specInput = panel.host.querySelector('input[aria-label="Specimen text"]') as HTMLInputElement;
    expect(famInput.value).toBe('Parametric Sans');

    act(() => {
      useTypeStudioStore.getState().setProject((p) => ({ ...p, familyName: 'Editorial Mono' }));
      useTypeStudioStore.getState().patchParams('weight', 108);
      useTypeStudioStore.getState().setSpecimen('Shared Specimen');
    });

    expect(famInput.value).toBe('Editorial Mono');
    expect(specInput.value).toBe('Shared Specimen');

    // Open FontStudioModal and confirm it receives the exact same shared project & axes
    const modal = mount(createElement(FontStudioModal, { sessionId: sid, docId: doc.id, onClose: () => undefined }));
    const modalFam = modal.host.querySelector('input[aria-label="Font family name"]') as HTMLInputElement;
    const modalSpec = modal.host.querySelector('input[aria-label="Live specimen preview text"]') as HTMLInputElement;
    expect(modalFam.value).toBe('Editorial Mono');
    expect(modalSpec.value).toBe('Shared Specimen');
    expect(useTypeStudioStore.getState().project.params.weight).toBe(108);

    modal.unmount();
    panel.unmount();
  });

  it('disables Contrast, Serifs, and Roundness (at Weight=64) in contour-only mode and re-enables Roundness when Weight changes', () => {
    const doc = createDoc('Contour Axes', 800, 600);
    addDoc(sid, doc);

    // Replace all glyphs with contour-only glyphs (simulating full imported .ttf/.otf)
    act(() => {
      useTypeStudioStore.getState().setProject((prev) => ({
        ...prev,
        glyphs: {
          ' ': prev.glyphs[' '],
          A: {
            char: 'A',
            unicode: 65,
            name: 'A',
            advanceWidth: 600,
            strokes: [],
            contours: [[{ x: 100, y: 0 }, { x: 500, y: 0 }, { x: 300, y: 700 }]],
          },
        },
      }));
    });

    const panel = mount(createElement(TypePanelModule, { sessionId: sid, doc: getDoc(sid, doc.id)! }));
    const contrastInput = panel.host.querySelector('input[aria-label="Contrast"]') as HTMLInputElement;
    const serifsInput = panel.host.querySelector('input[aria-label="Serifs"]') as HTMLInputElement;
    const roundnessInput = panel.host.querySelector('input[aria-label="Roundness"]') as HTMLInputElement;

    expect(contrastInput.disabled).toBe(true);
    expect(serifsInput.disabled).toBe(true);
    expect(roundnessInput.disabled).toBe(true);

    // Changing Weight away from 64 re-enables Roundness
    act(() => { useTypeStudioStore.getState().patchParams('weight', 96); });
    expect(roundnessInput.disabled).toBe(false);
    expect(contrastInput.disabled).toBe(true);

    panel.unmount();
  });

  it('handles unlocked text (Install & Apply), locked text (Install & Insert), no text, and Export .OTF', () => {
    const doc = createDoc('Text Targets', 800, 600);
    addDoc(sid, doc);
    const tid = addTextLayer(sid, doc.id, 'Hello', { x: 40, y: 40, width: 300 }, { fontFamily: 'Inter' }, 'Headline')!;
    setActiveLayer(sid, doc.id, tid);

    // 1. Unlocked text layer -> button says "Install & Apply" and clicking installed font updates it
    const panel = mount(createElement(TypePanelModule, { sessionId: sid, doc: getDoc(sid, doc.id)! }));
    expect(panel.host.textContent).toContain('Install & Apply');

    const famBtn = [...panel.host.querySelectorAll('button')].find((b) => b.textContent === 'Custom Grotesk')!;
    act(() => { famBtn.click(); });
    const updatedTxt = getDoc(sid, doc.id)!.layers.find((l): l is TextLayer => l.id === tid && l.type === 'text')!;
    expect(updatedTxt.fontFamily).toBe('Custom Grotesk');

    // 2. Locked text layer -> button honestly says "Install & Insert" and inserts a new layer without mutating locked layer
    patchLayer(sid, doc.id, tid, { locked: true, fontFamily: 'Inter' });
    panel.rerender(createElement(TypePanelModule, { sessionId: sid, doc: getDoc(sid, doc.id)! }));
    expect(panel.host.textContent).toContain('Install & Insert');
    expect(panel.host.textContent).not.toContain('Install & Apply');

    const beforeCount = getDoc(sid, doc.id)!.layers.length;
    const famBtnLocked = [...panel.host.querySelectorAll('button')].find((b) => b.textContent === 'Custom Grotesk')!;
    act(() => { famBtnLocked.click(); });
    const afterDoc = getDoc(sid, doc.id)!;
    expect(afterDoc.layers.length).toBe(beforeCount + 1);
    expect(afterDoc.layers.find((l): l is TextLayer => l.id === tid && l.type === 'text')!.fontFamily).toBe('Inter');

    // 3. Export .OTF triggers downloadBlob with compiled font bytes
    const exportBtn = [...panel.host.querySelectorAll('button')].find((b) => b.textContent?.includes('Export .OTF'))!;
    act(() => { exportBtn.click(); });
    expect(downloadSpy).toHaveBeenCalledTimes(1);
    expect(downloadSpy.mock.calls[0][1]).toBe('Parametric-Sans.otf');

    panel.unmount();
  });

  it('SpecializedToolsModule navigates All | AI Tools | Type Studio | QR & Barcode pills and collapsible sections', () => {
    const doc = createDoc('Tools Hub', 800, 600);
    addDoc(sid, doc);

    const hub = mount(createElement(SpecializedToolsModule, { sessionId: sid, doc: getDoc(sid, doc.id)! }));
    const tabs = [...hub.host.querySelectorAll('[role="tab"]')].map((el) => el.textContent);
    expect(tabs).toEqual(['All', 'AI Tools', 'Type Studio', 'QR & Barcode']);

    // Default All view shows all 3 collapsible sections (AI expanded, Type & Codes collapsed)
    expect(hub.host.querySelector('[data-testid="tools-section-ai"]')).not.toBeNull();
    expect(hub.host.querySelector('[data-testid="tools-section-type"]')).not.toBeNull();
    expect(hub.host.querySelector('[data-testid="tools-section-codes"]')).not.toBeNull();
    expect(hub.host.querySelector('[data-testid="type-panel-module"]')).toBeNull();

    // Clicking Type Studio pill focuses and expands TypePanelModule
    const typePill = [...hub.host.querySelectorAll('[role="tab"]')].find((el) => el.textContent === 'Type Studio') as HTMLButtonElement;
    act(() => { typePill.click(); });
    expect(hub.host.querySelector('[data-testid="type-panel-module"]')).not.toBeNull();
    expect(hub.host.querySelector('[data-testid="tools-section-ai"]')).toBeNull();

    // Clicking QR & Barcode pill shows QuickCodesSection and Insert QR adds a parametric QR layer
    const codesPill = [...hub.host.querySelectorAll('[role="tab"]')].find((el) => el.textContent === 'QR & Barcode') as HTMLButtonElement;
    act(() => { codesPill.click(); });
    expect(hub.host.querySelector('[data-testid="tools-codes-section"]')).not.toBeNull();
    const insertQrBtn = [...hub.host.querySelectorAll('button')].find((b) => b.textContent?.includes('Insert QR'))!;
    act(() => { insertQrBtn.click(); });
    const updated = getDoc(sid, doc.id)!;
    expect(updated.layers.some((l) => l.type === 'vector' && l.codeSpec?.kind === 'qr')).toBe(true);

    hub.unmount();
  });
});
