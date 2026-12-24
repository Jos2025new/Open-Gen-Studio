// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { applyAutoMarkdown } from '../src/engine/design/richText';
import { createChatProfile, updateChatProfile } from '../src/store/chatProfiles';
import { useStore } from '../src/store/store';
import { createDoc } from '../src/engine/design/doc';
import { addDoc, addTextLayer, getDoc, setActiveLayer } from '../src/engine/design/actions';
import { TextQuickBar } from '../src/components/designer/TextQuickBar';
import { staticProxyMiddleware } from '../server/media-relay.mjs';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
}

describe('audit polish regressions', () => {
  it('applyAutoMarkdown preserves shifted runs when block prefix is stripped alongside rejected inline link and avoids run_md_N id collisions', () => {
    const res1 = applyAutoMarkdown('# Hello [bad](javascript:alert(1))', {
      runs: [{ id: 'run_md_5', start: 2, end: 7, bold: true }],
    });
    expect(res1.changed).toBe(true);
    expect(res1.text).toBe('Hello [bad](javascript:alert(1))');
    expect(res1.patch.runs).toEqual([{ id: 'run_md_5', start: 0, end: 5, bold: true }]);

    const res2 = applyAutoMarkdown('Hello **world**', {
      runs: [{ id: 'run_md_5', start: 0, end: 5, italic: true }],
    });
    expect(res2.changed).toBe(true);
    const ids = (res2.patch.runs ?? []).map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('run_md_6');
  });

  it('staticProxyMiddleware returns 400 bad url on malformed request URL instead of throwing', async () => {
    let status = 200;
    let body = '';
    const res = {
      set statusCode(v: number) { status = v; },
      get statusCode() { return status; },
      setHeader() {},
      end(chunk?: string) { body = String(chunk ?? ''); },
    };
    await staticProxyMiddleware({ url: '/x/atlas-static//[::1', method: 'GET' } as never, res as never, () => {});
    expect(status).toBe(400);
    expect(body).toBe('bad url');
  });

  it('TextQuickBar reactively enables Decrease indent on ogs:text-editor-state active=true even when layer indent is 0', async () => {
    const sid = useStore.getState().activeSessionId;
    const doc = createDoc('IndentReactive', 600, 400);
    addDoc(sid, doc);
    const tid = addTextLayer(sid, doc.id, 'Line 1\n\tLine 2', { x: 20, y: 20, width: 200 }, {})!;
    setActiveLayer(sid, doc.id, tid);

    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => {
        root.render(createElement(TextQuickBar, { sessionId: sid, doc: getDoc(sid, doc.id)! }));
      });
      const decBtn = () => host.querySelector<HTMLButtonElement>('button[aria-label="Decrease indent"]')!;
      expect(decBtn().disabled).toBe(true);

      await act(async () => {
        window.dispatchEvent(new CustomEvent('ogs:text-editor-state', { detail: { active: true, layerId: tid } }));
      });
      expect(decBtn().disabled).toBe(false);

      await act(async () => {
        window.dispatchEvent(new CustomEvent('ogs:text-editor-state', { detail: { active: false, layerId: tid } }));
      });
      expect(decBtn().disabled).toBe(true);
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it('createChatProfile and updateChatProfile sanitize model and defaults', () => {
    const created = createChatProfile({
      name: 'Sanitized',
      modelMode: 'custom',
      model: { provider: 'openrouter', model: '   ' },
      defaults: { skillId: 123 as never, extra: 'bad' as never } as never,
    });
    expect(created.model).toBeUndefined();
    expect(created.defaults).toBeUndefined();

    updateChatProfile(created.id, {
      modelMode: 'custom',
      model: { provider: 'openrouter', model: '  gpt-test  ' },
      defaults: { skillId: 'sk_1', extra: 'dropped' as never } as never,
    });
    const updated = useStore.getState().chatProfiles[created.id];
    expect(updated.model).toEqual({ provider: 'openrouter', model: 'gpt-test' });
    expect(updated.defaults).toEqual({ skillId: 'sk_1' });
  });
});
