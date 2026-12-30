// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
}));
vi.mock('../src/engine/catalog', async (orig) => ({
  ...(await orig<object>()),
  loadCatalogs: async () => undefined,
  loadLlmCatalog: async () => undefined,
}));

import { HostAccountsSection } from '../src/components/shell/settings/HostAccountsSection';
import { AgentTab } from '../src/components/shell/settings/AgentTab';
import { WelcomeModal, openWelcomeGuide } from '../src/components/shell/WelcomeModal';
import { resetHostAccountsCache } from '../src/engine/providers/hostAccount';
import { DEFAULT_SETTINGS, setSettings, setUi, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));

const initialSettings = useStore.getState().settings;
const initialUi = useStore.getState().ui;

let host: HTMLDivElement;
let root: Root;

function render(el: React.ReactElement) {
  act(() => {
    root.render(el);
  });
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  localStorage.clear();
  resetHostAccountsCache();
  setSettings({
    ...initialSettings,
    activeHostAccountId: '',
    agent: { ...DEFAULT_SETTINGS.agent, provider: 'offline', model: '', modelPinned: false },
  });
  setUi({ ...initialUi, settingsOpen: false });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  vi.restoreAllMocks();
});

describe('HostAccountsSection', () => {
  it('renders live available, login_required, and not_detected states without dev jargon', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/x/store/accounts/probe') {
        return new Response(
          JSON.stringify({
            accounts: [
              { id: 'antigravity', status: 'available', version: '1.0.0' },
              { id: 'codex', status: 'login_required' },
              { id: 'claude', status: 'not_detected' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    });

    render(createElement(HostAccountsSection));
    await flush();

    expect(fetchSpy).toHaveBeenCalledWith('/x/store/accounts/probe', expect.objectContaining({ method: 'POST', cache: 'no-store' }));

    const agRow = host.querySelector('[data-account-slot="antigravity"]')!;
    const codexRow = host.querySelector('[data-account-slot="codex"]')!;
    const claudeRow = host.querySelector('[data-account-slot="claude"]')!;

    expect(agRow.querySelector('[data-status]')?.getAttribute('aria-label')).toBe('Ready');
    expect(agRow.textContent).toContain('Use');

    expect(codexRow.querySelector('[data-status]')?.getAttribute('aria-label')).toBe('Sign in needed');
    expect(codexRow.textContent).toContain('Sign in needed');
    expect(codexRow.textContent).toContain('Retry');

    expect(claudeRow.querySelector('[data-status]')?.getAttribute('aria-label')).toBe('Not installed');
    const getLink = claudeRow.querySelector('a');
    expect(getLink?.textContent).toContain('Get');
    expect(getLink?.getAttribute('href')).toBe('https://claude.com/product/claude-code');

    // No developer jargon in main rows
    expect(host.textContent).not.toContain('agy acp');
    expect(host.textContent).not.toContain('Codex SDK');
    expect(host.textContent).not.toContain('Claude CLI');
  });

  it('activates host_account on 1-click Use for my agent, tests with LOCAL_WRITE headers, and disconnects cleanly', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/x/store/accounts/probe') {
        return new Response(
          JSON.stringify({
            accounts: [
              { id: 'antigravity', status: 'available' },
              { id: 'codex', status: 'not_detected' },
              { id: 'claude', status: 'not_detected' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/x/store/accounts/test') {
        return new Response(
          JSON.stringify({
            ok: true,
            account: { id: 'antigravity', status: 'connected' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    });

    render(createElement(HostAccountsSection));
    await flush();

    const agRow = host.querySelector('[data-account-slot="antigravity"]')!;
    const useBtn = [...agRow.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Use')!;
    expect(useBtn).toBeDefined();

    act(() => useBtn.click());

    const afterActivate = useStore.getState().settings;
    expect(afterActivate.agent.provider).toBe('host_account');
    expect(afterActivate.activeHostAccountId).toBe('antigravity');
    expect(afterActivate.agent.model).toBe('host:antigravity');
    expect(afterActivate.agent.modelPinned).toBe(false);

    // Active state shows Active indicator + Verify + Stop
    expect(agRow.querySelector('[data-status]')?.getAttribute('aria-label')).toBe('Active');
    const testBtn = [...agRow.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Verify')!;
    const disconnectBtn = [...agRow.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Stop')!;
    expect(testBtn).toBeDefined();
    expect(disconnectBtn).toBeDefined();

    // Check sign-in calls POST /x/store/accounts/test with LOCAL_WRITE headers
    act(() => testBtn.click());
    await flush();

    const testCall = fetchSpy.mock.calls.find(([u]) => u === '/x/store/accounts/test');
    expect(testCall).toBeDefined();
    const [, testInit] = testCall as [string, RequestInit];
    const headers = new Headers(testInit.headers);
    expect(testInit.method).toBe('POST');
    expect(headers.get('X-OGS')).toBe('1');
    expect(headers.get('X-OGS-Automated')).toMatch(/^[01]$/);
    expect(JSON.parse(String(testInit.body))).toEqual({ id: 'antigravity' });
    expect(agRow.textContent).toContain('Antigravity sign-in verified');

    // Disconnect resets agent back to offline and clears activeHostAccountId
    act(() => disconnectBtn.click());
    const afterDisconnect = useStore.getState().settings;
    expect(afterDisconnect.agent.provider).toBe('offline');
    expect(afterDisconnect.agent.model).toBe('');
    expect(afterDisconnect.activeHostAccountId).toBe('');
  });

  it('never crashes when the server is unavailable and supports Refresh', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network down'));

    render(createElement(HostAccountsSection));
    await flush();

    expect(host.querySelectorAll('[data-account-slot]')).toHaveLength(3);
    expect(host.textContent).toContain('Could not check');
    const refreshBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Detect')!;
    expect(refreshBtn).toBeDefined();

    act(() => refreshBtn.click());
    await flush();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('toggles collapsed not_detected subscriptions behind + Add / Hide', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          accounts: [
            { id: 'antigravity', status: 'available' },
            { id: 'codex', status: 'not_detected' },
            { id: 'claude', status: 'not_detected' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    render(createElement(HostAccountsSection));
    await flush();

    const list = host.querySelector('.acc-keys-list') as HTMLElement;
    expect(list.hidden).toBe(true);
    const addBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Add')!;
    expect(addBtn.getAttribute('aria-expanded')).toBe('false');

    act(() => addBtn.click());
    expect(list.hidden).toBe(false);
    expect(addBtn.getAttribute('aria-expanded')).toBe('true');
    expect(addBtn.textContent?.trim()).toBe('Hide');
  });

  it('orders active subscription first, then detected, then sign-in/not_detected, and preserves detected accounts on remount or failed refresh', async () => {
    let failRefresh = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/x/store/accounts/probe') {
        if (failRefresh) return new Response('{}', { status: 500 });
        return new Response(
          JSON.stringify({
            accounts: [
              { id: 'antigravity', status: 'login_required' },
              { id: 'codex', status: 'available' },
              { id: 'claude', status: 'available' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    });

    setSettings({
      activeHostAccountId: 'claude',
      agent: { ...DEFAULT_SETTINGS.agent, provider: 'host_account', model: 'host:claude' },
    });

    render(createElement(HostAccountsSection));
    await flush();

    const orderedIds = [...host.querySelectorAll('[data-account-slot]')].map((el) => el.getAttribute('data-account-slot'));
    expect(orderedIds).toEqual(['claude', 'codex', 'antigravity']);

    // Unmount (closing Settings / switching tabs), then remount while refresh fails: detected accounts stay detected!
    failRefresh = true;
    act(() => root.unmount());
    root = createRoot(host);
    render(createElement(HostAccountsSection));
    await flush();

    const codexRow = host.querySelector('[data-account-slot="codex"]')!;
    expect(codexRow.querySelector('[data-status]')?.getAttribute('aria-label')).toBe('Ready');
    expect(codexRow.textContent).toContain('Use');
  });
});

describe('AgentTab & WelcomeModal host_account integration', () => {
  it('shows Account engine in AgentTab and displays subscription note when active', () => {
    setSettings({
      activeHostAccountId: 'antigravity',
      agent: { ...DEFAULT_SETTINGS.agent, provider: 'host_account', model: 'host:antigravity' },
    });

    render(createElement(AgentTab));
    const radios = [...host.querySelectorAll('[role="radio"]')].map((r) => r.textContent);
    expect(radios).toContain('Account');
    expect(host.textContent).toContain('Full Director agent with Open Gen Studio tools and image analysis');
  });

  it('WelcomeModal 3rd onboarding card opens Settings -> Models & Access', () => {
    render(createElement(WelcomeModal));
    act(() => openWelcomeGuide());

    const dialog = document.body.querySelector('.welcome-dialog')!;
    const card = [...dialog.querySelectorAll('.welcome-ai-card')].find((b) =>
      b.textContent?.includes('Use an account on this computer'),
    ) as HTMLButtonElement;
    expect(card).toBeDefined();
    expect(card.textContent).toContain('Antigravity, ChatGPT / Codex, or Claude — no API key needed');

    act(() => card.click());
    expect(useStore.getState().ui.settingsOpen).toBe(true);
    expect(localStorage.getItem('ogs:settings-tab')).toBe('"providers"');
  });
});
