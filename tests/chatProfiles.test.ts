// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_PROFILE_ID,
  assignProjectProfile,
  assignSessionProfile,
  createChatProfile,
  createDefaultProfile,
  deleteChatProfile,
  duplicateChatProfile,
  ensureChatProfiles,
  findInvokedProfile,
  resolveSessionProfile,
  toggleStarredMessage,
  updateChatProfile,
} from '../src/store/chatProfiles';
import { createProject } from '../src/store/projects';
import { useStore } from '../src/store/store';
import { buildOfflineChatReply } from '../src/engine/agent/offlineChat';
import { isConversational, offlinePlan } from '../src/engine/agent/offline';

describe('chatProfiles store & resolution', () => {
  beforeEach(() => {
    const st = useStore.getState();
    const sid = st.activeSessionId;
    useStore.setState({
      chatProfiles: ensureChatProfiles(),
      projects: {},
      sessions: {
        [sid]: {
          ...st.sessions[sid],
          profileId: undefined,
          projectId: undefined,
          starredIds: [],
          chatNotes: undefined,
        },
      },
    });
  });

  it('always includes the built-in Default profile following the composer model', () => {
    const map = ensureChatProfiles({});
    expect(map[DEFAULT_PROFILE_ID]).toBeDefined();
    expect(map[DEFAULT_PROFILE_ID].name).toBe('Default');
    expect(map[DEFAULT_PROFILE_ID].modelMode).toBe('composer');
    expect(map[DEFAULT_PROFILE_ID].builtIn).toBe(true);
    expect(deleteChatProfile(DEFAULT_PROFILE_ID)).toBe(false);
  });

  it('creates, updates, duplicates, assigns to session/project, and deletes custom profiles', () => {
    const sid = useStore.getState().activeSessionId;
    const art = createChatProfile({
      name: 'Art Director',
      description: 'Editorial & brand visuals',
      color: '#6366f1',
      avatar: { kind: 'emoji', value: '🎨' },
      modelMode: 'offline',
      functions: { video: false },
    });

    expect(art.name).toBe('Art Director');
    expect(art.color).toBe('#6366f1');
    expect(art.functions.video).toBe(false);
    expect(art.functions.image).toBe(true);

    // Project default cascade
    const prj = createProject({ name: 'Campaign Q4' });
    assignProjectProfile(prj.id, art.id);
    useStore.setState((st) => ({
      sessions: { ...st.sessions, [sid]: { ...st.sessions[sid], projectId: prj.id } },
    }));
    expect(resolveSessionProfile(useStore.getState(), sid).id).toBe(art.id);

    // Session override beats project default
    const copy = duplicateChatProfile(art.id)!;
    expect(copy.name).toBe('Art Director copy');
    assignSessionProfile(sid, copy.id);
    expect(resolveSessionProfile(useStore.getState(), sid).id).toBe(copy.id);

    updateChatProfile(copy.id, { name: 'Motion Lead', color: '#ec4899' });
    expect(useStore.getState().chatProfiles[copy.id].name).toBe('Motion Lead');

    // Deleting resets session back to project default, then deleting art resets to Default
    expect(deleteChatProfile(copy.id)).toBe(true);
    expect(resolveSessionProfile(useStore.getState(), sid).id).toBe(art.id);
    expect(deleteChatProfile(art.id)).toBe(true);
    expect(resolveSessionProfile(useStore.getState(), sid).id).toBe(DEFAULT_PROFILE_ID);
  });

  it('detects @ProfileName subagent invocations across global profiles', () => {
    const p = createChatProfile({ name: 'Copywriter', description: 'Headlines & brand voice' });
    const hit = findInvokedProfile(useStore.getState().chatProfiles, '@Copywriter dame ideas de titulares');
    expect(hit?.profile.id).toBe(p.id);
    expect(hit?.strippedText).toBe('dame ideas de titulares');
    expect(findInvokedProfile(useStore.getState().chatProfiles, 'hola sin mencion')).toBeNull();
  });

  it('toggles starred messages on the session', () => {
    const sid = useStore.getState().activeSessionId;
    toggleStarredMessage(sid, 'msg_1');
    expect(useStore.getState().sessions[sid].starredIds).toEqual(['msg_1']);
    toggleStarredMessage(sid, 'msg_1');
    expect(useStore.getState().sessions[sid].starredIds).toEqual([]);
  });
});

describe('bilingual offline chat engine (ES & EN with variations)', () => {
  const baseProfile = createDefaultProfile();

  it('answers in Spanish and English with varied responses across turns', () => {
    const es0 = buildOfflineChatReply({ text: 'Hola!', profile: baseProfile, modelLabel: 'Local · Offline', turnIndex: 0 });
    const es1 = buildOfflineChatReply({ text: 'Hola!', profile: baseProfile, modelLabel: 'Local · Offline', turnIndex: 1 });
    expect(es0).toMatch(/Default/);
    expect(es0).not.toBe(es1);

    const en0 = buildOfflineChatReply({ text: 'Hello!', profile: baseProfile, modelLabel: 'Local · Offline', turnIndex: 0 });
    const en1 = buildOfflineChatReply({ text: 'Hello!', profile: baseProfile, modelLabel: 'Local · Offline', turnIndex: 1 });
    expect(en0).toMatch(/Default/);
    expect(en0).not.toBe(en1);
  });

  it('handles app knowledge questions as conversational instead of forcing a creative plan', () => {
    expect(isConversational('¿Cómo creo una imagen?')).toBe(true);
    expect(isConversational('How do I use Designer layers?')).toBe(true);
    expect(isConversational('Crea una imagen de un perro espacial 1:1')).toBe(false);

    const actionEs = offlinePlan({
      request: '¿Cómo funciona Designer?',
      answers: {},
      round: 0,
      maxRounds: 2,
      style: 'auto',
      workspace: 'chat',
      attachments: [],
      profile: baseProfile,
    });
    expect(actionEs.kind).toBe('reply');
    if (actionEs.kind === 'reply') expect(actionEs.text).toMatch(/Designer/i);

    const actionEn = offlinePlan({
      request: 'What can you do?',
      answers: {},
      round: 0,
      maxRounds: 2,
      style: 'auto',
      workspace: 'chat',
      attachments: [],
      profile: baseProfile,
    });
    expect(actionEn.kind).toBe('reply');
    if (actionEn.kind === 'reply') expect(actionEn.text).toMatch(/images|Designer|offline/i);
  });

  it('applies custom profile offline rules with bilingual replies and variable interpolation', () => {
    const custom = {
      ...baseProfile,
      id: 'prf_custom',
      name: 'Studio Bot',
      offlineRules: [
        {
          id: 'r1',
          triggers: ['/brief', 'tarifas'],
          repliesEs: ['Soy {name}: envía objetivo, formato y fecha límite.', 'Aquí {name} — dime producto, canal y plazo.'],
          repliesEn: ['I am {name}: send goal, format, and deadline.'],
        },
      ],
    };

    const rEs0 = buildOfflineChatReply({ text: '¿Cuáles son tus tarifas?', profile: custom, modelLabel: 'Local', turnIndex: 0 });
    const rEs1 = buildOfflineChatReply({ text: '¿Cuáles son tus tarifas?', profile: custom, modelLabel: 'Local', turnIndex: 1 });
    const rEn = buildOfflineChatReply({ text: 'Can you run /brief please?', profile: custom, modelLabel: 'Local', turnIndex: 0 });

    expect(rEs0).toContain('Studio Bot');
    expect(rEs0).not.toBe(rEs1);
    expect(rEn).toBe('I am Studio Bot: send goal, format, and deadline.');
  });
});
