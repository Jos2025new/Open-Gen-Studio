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
import { requestInspectorFocus } from '../src/components/designer/inspectorBus';
import { useTypeStudioStore } from '../src/components/designer/typeStudioStore';
import { addEmptyLayer, addTextLayer, patchLayer, setActiveLayer } from '../src/engine/design/actions';
import { createDoc } from '../src/engine/design/doc';
import { addDoc, getDoc } from '../src/engine/design/docActions';
import { useStore } from '../src/store/store';
import type { TextLayer, VectorLayer } from '../src/engine/types';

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

  it('SpecializedToolsModule forwards aiOp deep-links from Type/QR tabs to AI Tools and opens .op-form', () => {
    const doc = createDoc('Tools AI Deep-Link', 800, 600);
    addDoc(sid, doc);
    const rasterId = addEmptyLayer(sid, doc.id, 'raster')!;
    setActiveLayer(sid, doc.id, rasterId);

    const hub = mount(createElement(SpecializedToolsModule, { sessionId: sid, doc: getDoc(sid, doc.id)! }));
    const typePill = [...hub.host.querySelectorAll('[role="tab"]')].find((el) => el.textContent === 'Type Studio') as HTMLButtonElement;
    act(() => { typePill.click(); });
    expect((hub.host.querySelector('[data-testid="tools-section-ai"]') as HTMLElement).hidden).toBe(true);

    // Deep-link aiOp while on Type Studio -> switches to AI Tools AND opens .op-form for remove_bg
    act(() => { requestInspectorFocus('ai', { aiOp: 'remove_bg' }); });
    const aiSection = hub.host.querySelector('[data-testid="tools-section-ai"]') as HTMLElement;
    expect(aiSection.hidden).toBe(false);
    expect(hub.host.querySelector('.op-form')).not.toBeNull();

    hub.unmount();
  });

  it('SpecializedToolsModule navigates pills, toggles accordions, preserves drafts, inserts Quick QR/Barcode, and opens codeSpec edit', () => {
    const doc = createDoc('Tools Hub', 800, 600);
    addDoc(sid, doc);

    const hub = mount(createElement(SpecializedToolsModule, { sessionId: sid, doc: getDoc(sid, doc.id)! }));
    const tabs = [...hub.host.querySelectorAll('[role="tab"]')].map((el) => el.textContent);
    expect(tabs).toEqual(['All', 'AI Tools', 'Type Studio', 'QR & Barcode']);

    // Default All view: Type & Codes collapsed (kept mounted & hidden)
    const typeSection = hub.host.querySelector('[data-testid="tools-section-type"]') as HTMLElement;
    const typeBody = typeSection.querySelector('.pstudio-accordion-body') as HTMLElement;
    expect(typeBody.hidden).toBe(true);

    // Accordion expand & collapse in All view
    const typeHead = typeSection.querySelector('.pstudio-accordion-head') as HTMLButtonElement;
    act(() => { typeHead.click(); });
    expect(typeBody.hidden).toBe(false);
    act(() => { typeHead.click(); });
    expect(typeBody.hidden).toBe(true);

    // Edit draft in QR & Barcode, switch to Type Studio, return -> draft preserved
    const codesPill = [...hub.host.querySelectorAll('[role="tab"]')].find((el) => el.textContent === 'QR & Barcode') as HTMLButtonElement;
    const typePill = [...hub.host.querySelectorAll('[role="tab"]')].find((el) => el.textContent === 'Type Studio') as HTMLButtonElement;
    act(() => { codesPill.click(); });
    const qrInput = hub.host.querySelector('input[aria-label="Quick QR payload"]') as HTMLInputElement;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(qrInput, 'https://example.test/custom-draft');
      qrInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(qrInput.value).toBe('https://example.test/custom-draft');

    act(() => { typePill.click(); });
    act(() => { codesPill.click(); });
    expect((hub.host.querySelector('input[aria-label="Quick QR payload"]') as HTMLInputElement).value).toBe('https://example.test/custom-draft');

    // Quick QR & Quick Barcode insertion
    const insertQrBtn = [...hub.host.querySelectorAll('button')].find((b) => b.textContent?.includes('Insert QR'))!;
    act(() => { insertQrBtn.click(); });
    const insertBcBtn = [...hub.host.querySelectorAll('button')].find((b) => b.textContent?.includes('Insert Barcode'))!;
    act(() => { insertBcBtn.click(); });

    const afterInsert = getDoc(sid, doc.id)!;
    const qrLayer = afterInsert.layers.find((l): l is VectorLayer => l.type === 'vector' && l.codeSpec?.kind === 'qr');
    const bcLayer = afterInsert.layers.find((l): l is VectorLayer => l.type === 'vector' && l.codeSpec?.kind === 'barcode');
    expect(qrLayer).toBeDefined();
    expect(qrLayer!.codeSpec?.kind === 'qr' && qrLayer!.codeSpec.params.data).toBe('https://example.test/custom-draft');
    expect(bcLayer).toBeDefined();

    // Active codeSpec layer exposes "Edit parameters" dispatching ogs:designer-codes with its layerId
    setActiveLayer(sid, doc.id, qrLayer!.id);
    hub.rerender(createElement(SpecializedToolsModule, { sessionId: sid, doc: getDoc(sid, doc.id)! }));
    const events: Array<{ layerId?: string }> = [];
    const onCodeEvt = (e: Event) => events.push((e as CustomEvent<{ layerId?: string }>).detail);
    window.addEventListener('ogs:designer-codes', onCodeEvt);
    const editBtn = [...hub.host.querySelectorAll('button')].find((b) => b.textContent === 'Edit parameters')!;
    act(() => { editBtn.click(); });
    window.removeEventListener('ogs:designer-codes', onCodeEvt);
    expect(events[0]?.layerId).toBe(qrLayer!.id);

    hub.unmount();
  });
});
