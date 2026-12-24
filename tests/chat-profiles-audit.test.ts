// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({ stateDb: { get: async () => undefined, set: async () => undefined }, cacheDb: { get: async () => undefined, set: async () => undefined }, getAssetBlob: async () => undefined, putAssetBlob: async (id: string) => id, deleteAssetBlobs: async () => undefined }));
const chat = vi.hoisted(() => vi.fn<(o: { messages: unknown[]; model?: string }) => Promise<unknown>>());
vi.mock('../src/engine/providers/llm', async (orig) => ({ ...(await orig<typeof import('../src/engine/providers/llm')>()), chat }));

import { ChatProfileEditor } from '../src/components/chat/ChatProfileEditor';
import { FeedList } from '../src/components/chat/FeedList';
import { SessionsTab } from '../src/components/shell/settings/SessionsTab';
import { SpaceTabsButton } from '../src/components/shell/SpaceTabsButton';
import { sendAgentMessage } from '../src/engine/agent/conversation';
import { deleteAssets } from '../src/engine/assetActions';
import { isConversational, offlinePlan } from '../src/engine/agent/offline';
import { buildOfflineChatReply } from '../src/engine/agent/offlineChat';
import { agentEngine } from '../src/engine/agent/runtimeShared';
import { createProject } from '../src/store/projects';
import * as P from '../src/store/chatProfiles';
import { newSession, setUi, useStore } from '../src/store/store';
import { mainThread } from './helpers/threads';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;

const HOME = useStore.getState().activeSessionId;
const sent = () => JSON.stringify(chat.mock.calls.map((c) => c[0].messages));

beforeEach(() => {
  chat.mockReset();
  chat.mockResolvedValue({ text: 'LLM answer', toolCalls: [], finishReason: 'stop', timing: { ttfbMs: 1, totalMs: 1 } });
  vi.stubGlobal('fetch', async () => { throw new Error('no network in audit'); });
  const st = useStore.getState();
  useStore.setState({
    activeSessionId: HOME, chatProfiles: P.ensureChatProfiles(), projects: {}, ui: { ...st.ui, workspace: 'chat', home: false, toasts: [] },
    composer: { ...st.composer, agentStyle: 'auto', attachments: [], text: '' },
    settings: { ...st.settings, budgetOn: false, defaultSpace: 'chat', keys: { ...st.settings.keys, openrouter: 'sk-test' }, agent: { ...st.settings.agent, provider: 'openrouter', model: 'global/model' } },
    sessions: { [HOME]: { ...st.sessions[HOME], graph: { nodes: [], edges: [] }, feed: [], profileId: undefined, projectId: undefined, starredIds: [], agents: mainThread({ history: [], questionRound: 0, notes: [], busy: false }), agentLane: undefined } },
  });
});

describe('custom model and @profile', () => {
  it('a custom profile with an empty model stays offline', () => {
    const p = P.createChatProfile({ name: 'C', modelMode: 'custom', model: { provider: 'openrouter', model: '' } });
    P.assignSessionProfile(HOME, p.id);
    expect(agentEngine(HOME).kind).toBe('offline');
  });
  it('an invoked profile reaches the LLM, and an offline invocation does not call it', async () => {
    P.createChatProfile({ name: 'Copywriter', instructions: 'ZZ-PERSONA-ZZ' });
    await sendAgentMessage('@Copywriter hello');
    expect(sent()).toContain('ZZ-PERSONA-ZZ');
    chat.mockClear();
    P.createChatProfile({ name: 'Local', modelMode: 'offline' });
    await sendAgentMessage('@Local hola');
    expect(chat).not.toHaveBeenCalled();
  });
  it('matches a profile mention that ends with punctuation', () => {
    const p = P.createChatProfile({ name: 'Copywriter' });
    expect(P.findInvokedProfile(useStore.getState().chatProfiles, '@Copywriter. dame ideas')?.profile.id).toBe(p.id);
  });
  it('lists profiles in the composer @ menu', () => {
    P.createChatProfile({ name: 'Copywriter' });
    expect(P.profileMentionChoices(useStore.getState().chatProfiles).map((c) => c.mention)).toEqual(expect.arrayContaining(['@Default', '@Copywriter']));
  });
  it('splits @ProfileName mentions into linkable segments and ignores emails', () => {
    const p = P.createChatProfile({ name: 'Art Director' });
    const segs = P.splitProfileMentions(useStore.getState().chatProfiles, '@Art Director check mail@Default.com john.doe@Default.com a+b@Default.com and @default');
    expect(segs.filter((s) => s.profile).map((s) => [s.text, s.profile?.id])).toEqual([
      ['@Art Director', p.id],
      ['@default', P.DEFAULT_PROFILE_ID],
    ]);
  });
});

describe('functions, mode and conversation', () => {
  it('video off: the offline planner replies instead of making a broken video plan', () => {
    const p = { ...P.createDefaultProfile(), functions: { ...P.DEFAULT_FUNCTIONS, video: false } };
    const a = offlinePlan({ request: 'Crea un video de un perro corriendo', answers: {}, round: 0, maxRounds: 2, style: 'auto', workspace: 'chat', attachments: [], profile: p });
    expect(a.kind).toBe('reply');
  });
  it.each(['Quiero aprender a usar Studio', 'Dime sobre animales', '¿Cómo funciona un workflow?'])('%s stays conversational', (t) => {
    expect(isConversational(t)).toBe(true);
  });
  it.each(['fotos de un perro en la playa', 'dibujame un gato', 'hazme un gato astronauta', 'dos posters de jazz', 'videos de olas', 'logos para una cafeteria', 'photos of a red car', '¿Me haces un póster de jazz?', 'diseños de tarjetas', 'animación de un robot'])('%s is a creative request', (t) => {
    expect(isConversational(t)).toBe(false);
  });
  it('a profile mode does not leak, and a project profile applies its mode', async () => {
    const p = P.createChatProfile({ name: 'D', agentStyle: 'direct' });
    P.assignSessionProfile(HOME, p.id);
    newSession();
    expect(useStore.getState().composer.agentStyle).toBe('auto');
    P.assignSessionProfile(HOME, P.DEFAULT_PROFILE_ID);
    expect(useStore.getState().composer.agentStyle).toBe('auto');
    const prj = createProject({ name: 'X' });
    P.assignProjectProfile(prj.id, p.id);
    useStore.setState((st) => ({ activeSessionId: HOME, sessions: { ...st.sessions, [HOME]: { ...st.sessions[HOME], projectId: prj.id, profileId: undefined } } }));
    await sendAgentMessage('hello');
    expect(sent()).toContain('mode: direct');
  });
  it('an intentional Offline profile shows no missing-key notice', async () => {
    const p = P.createChatProfile({ name: 'Local', modelMode: 'offline' });
    P.assignSessionProfile(HOME, p.id);
    await sendAgentMessage('hola');
    expect(useStore.getState().sessions[HOME].feed.filter((f) => f.type === 'notice')).toEqual([]);
  });
});

describe('stored profile and editor', () => {
  it('a damaged offline rule does not break the reply, and a blank description stays blank', () => {
    const m = P.ensureChatProfiles({ x: { id: 'x', name: 'X', offlineRules: [{ id: 'r' }] } } as never);
    expect(() => buildOfflineChatReply({ text: 'hola', profile: m.x, modelLabel: 'L' })).not.toThrow();
    const p = P.createChatProfile({ name: 'R' });
    expect(P.ensureChatProfiles(JSON.parse(JSON.stringify(useStore.getState().chatProfiles)))[p.id].description).toBeUndefined();
  });
  it('price questions answer about cost', () => {
    expect(buildOfflineChatReply({ text: 'What are your prices?', profile: P.createDefaultProfile(), modelLabel: 'L' })).toMatch(/cost|free|budget|estimate/i);
    expect(buildOfflineChatReply({ text: '¿Cuánto cuesta un proyecto?', profile: P.createDefaultProfile(), modelLabel: 'L' })).toMatch(/costo|presupuesto|cobra|gratis/i);
  });
});

describe('editor and spaces', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); });
  const type = (el: HTMLInputElement | HTMLTextAreaElement, v: string) => act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  it('clears description, instructions and quick replies', () => {
    const p = P.createChatProfile({ name: 'E', description: 'old desc', instructions: 'old persona', quickReplies: ['old chip'] });
    act(() => root.render(createElement(ChatProfileEditor, { sessionId: HOME, profile: p, onCancel() {}, onSaved() {} })));
    const field = (label: string) => [...host.querySelectorAll('label.field')].find((l) => l.textContent?.startsWith(label))!.querySelector('input,textarea') as HTMLInputElement;
    type(field('Instructions'), '');
    type(field('Description'), '');
    type(field('Quick reply'), '');
    act(() => (host.querySelector('.cp-bar-btn.is-primary') as HTMLButtonElement).click());
    const saved = useStore.getState().chatProfiles[p.id];
    expect(saved.instructions).toBeUndefined();
    expect(saved.description).toBeUndefined();
    expect(saved.quickReplies ?? []).toEqual([]);
  });
  it('confirms before closing a space, and Undo stays on the original session', () => {
    const a = newSession();
    act(() => { setUi({ workspace: 'designer', home: false }); });
    act(() => root.render(createElement(SpaceTabsButton, {})));
    act(() => (host.querySelector('.topbar-space-tabs-btn') as HTMLButtonElement).click());
    act(() => (document.querySelector('[aria-label="Close Designer"]') as HTMLButtonElement).click());
    // Accidental single click does not close immediately; inline confirmation is required.
    expect(document.querySelector('.space-tabs-confirm')).not.toBeNull();
    expect(useStore.getState().sessions[a].openSpaces).toEqual(['chat', 'designer']);
    const confirmBtn = [...document.querySelectorAll<HTMLButtonElement>('.space-tabs-confirm button')].find((b) => b.textContent === 'Close')!;
    act(() => confirmBtn.click());
    expect(useStore.getState().sessions[a].openSpaces).toEqual(['chat']);
    const undo = useStore.getState().ui.toasts.at(-1)?.action;
    expect(undo).toBeDefined();
    const other = newSession();
    const workspace = useStore.getState().ui.workspace;
    act(() => undo!.run());
    expect(useStore.getState().activeSessionId).toBe(other);
    expect(useStore.getState().ui.workspace).toBe(workspace);
    expect(useStore.getState().sessions[a].openSpaces).toContain('designer');
  });
  it('newSession respects global defaultSpace (including omni) and defaultProfileId, and deleteChatProfile clears it', () => {
    const custom = P.createChatProfile({ name: 'Storyboarder' });
    useStore.setState((st) => ({ settings: { ...st.settings, defaultSpace: 'omni', defaultProfileId: custom.id } }));
    const sid = newSession();
    const st = useStore.getState();
    expect(st.sessions[sid].openSpaces).toEqual(['omni']);
    expect(st.sessions[sid].profileId).toBe(custom.id);
    expect(st.ui.omni).toBe(true);
    expect(st.ui.home).toBe(false);
    // Explicit space override avoids phantom default tabs.
    const nodeSid = newSession({ space: 'node' });
    expect(useStore.getState().sessions[nodeSid].openSpaces).toEqual(['node']);
    expect(useStore.getState().ui.omni).toBe(false);
    expect(useStore.getState().ui.workspace).toBe('node');
    // Deleting the default profile clears settings.defaultProfileId.
    P.deleteChatProfile(custom.id);
    expect(useStore.getState().settings.defaultProfileId).toBeUndefined();
  });
  it('SpaceTabsButton omits the count badge, SessionsTab uses custom SelectMenu (no native select), and @mention links open the profile', () => {
    const sub = P.createChatProfile({ name: 'Subagent' });
    const sid = newSession();
    act(() => { setUi({ workspace: 'designer', home: false }); });
    act(() => root.render(createElement(SpaceTabsButton, {})));
    expect(host.querySelector('.space-tabs-count')).toBeNull();

    // SessionsTab uses custom Popover SelectMenu instead of native <select>.
    act(() => root.render(createElement(SessionsTab)));
    expect(host.querySelector('select')).toBeNull();
    const trigger = host.querySelector<HTMLButtonElement>('[aria-label="Default chat profile"]')!;
    act(() => trigger.click());
    const opt = [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find((b) => b.textContent?.includes('Subagent'))!;
    act(() => opt.click());
    expect(useStore.getState().settings.defaultProfileId).toBe(sub.id);

    // Sent user message transforms @Subagent into a clickable button opening that profile.
    const opened: string[] = [];
    useStore.setState((st) => ({
      sessions: {
        ...st.sessions,
        [sid]: {
          ...st.sessions[sid],
          feed: [{ id: 'u1', type: 'user', mode: 'agent', text: '@Subagent hello', attachments: [], workspace: 'chat', createdAt: Date.now() }],
        },
      },
    }));
    act(() => root.render(createElement(FeedList, { sessionId: sid, studio: true, onOpenProfile: (id) => opened.push(id) })));
    const mentionBtn = host.querySelector<HTMLButtonElement>('button.cp-mention-link')!;
    expect(mentionBtn.textContent).toBe('@Subagent');
    act(() => mentionBtn.click());
    expect(opened).toEqual([sub.id]);
  });
});

describe('profile defaults and avatar assets', () => {
  it('profile defaults apply on the turn and leave the composer alone', async () => {
    useStore.setState((st) => ({ composer: { ...st.composer, skillId: null } }));
    const p = P.createChatProfile({ name: 'Photo', defaults: { skillId: 'product' } });
    P.assignSessionProfile(HOME, p.id);
    expect(useStore.getState().composer.skillId).toBeNull();
    expect(P.turnDefaults(useStore.getState(), HOME).skillId).toBe('product');
    await sendAgentMessage('hello');
    expect(sent()).toContain('Product photography');
    expect(useStore.getState().composer.skillId).toBeNull();
  });
  it('manual delete keeps an asset used as a chat-profile avatar', () => {
    const asset = { id: 'ast_avatar', kind: 'image' as const, mime: 'image/png', width: 8, height: 8, sessionId: HOME, origin: 'upload' as const, stored: true, favorite: false, createdAt: 1 };
    useStore.setState((st) => ({ assets: { ...st.assets, ast_avatar: asset }, ui: { ...st.ui, toasts: [] } }));
    P.createChatProfile({ name: 'Face', avatar: { kind: 'asset', value: 'ast_avatar' } });
    deleteAssets(['ast_avatar']);
    expect(useStore.getState().assets.ast_avatar).toBeDefined();
    expect(useStore.getState().ui.toasts.some((t) => t.text.includes('chat profile'))).toBe(true);
  });
});
