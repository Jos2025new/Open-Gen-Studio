import { uid } from '../lib/id';
import { downloadBlob } from '../lib/media';
import { brandSlug } from '../lib/format';
import { escapeMention } from '../engine/params/mentions';
import type { AgentStyle, LlmProviderId, Session } from '../engine/types';
import { useStore, type AppState } from './store';
import { toast } from './toasts';
import { resetSessionLanes } from '../engine/agent/lanes';
import {
  DEFAULT_FUNCTIONS,
  DEFAULT_PROFILE_ID,
  ensureChatProfiles,
  normalizeProfileColor,
  sanitizeAgentStyle,
  sanitizeChatTheme,
  sanitizeOfflineRules,
  sanitizeProfileAvatar,
  sanitizeProfileDefaults,
  sanitizeProfileFunctions,
  sanitizeProfileModel,
  sanitizeProfileName,
  sanitizeQuickReplies,
  sanitizeRingStyle,
  type AvatarRingStyle,
  type ChatProfile,
  type ChatProfileAvatar,
  type ChatProfileFunctions,
  type ChatThemeId,
  type OfflineCustomRule,
} from './chatProfileModel';

export {
  CHAT_THEME_PRESETS,
  DEFAULT_FUNCTIONS,
  DEFAULT_PROFILE_ID,
  PROFILE_COLOR_PRESETS,
  PROFILE_EMOJI_PRESETS,
  createDefaultProfile,
  ensureChatProfiles,
  normalizeProfileColor,
  profileInitials,
  type AvatarRingStyle,
  type ChatProfile,
  type ChatProfileAvatar,
  type ChatProfileFunctions,
  type ChatThemeId,
  type OfflineCustomRule,
} from './chatProfileModel';

/**
 * Global Chat Profiles (reusable across projects and sessions, and invocable via @Name).
 * Fields on Session and Project are declared via module augmentation to keep core types lean.
 */
declare module '../engine/types' {
  interface Session {
    profileId?: string;
    starredIds?: string[];
    chatTheme?: ChatThemeId;
    chatNotes?: string;
  }
}

declare module './projects' {
  interface Project {
    defaultProfileId?: string;
  }
}

/** Resolves the effective profile for a session: session.profileId → project.defaultProfileId → Default. */
export function resolveSessionProfile(
  state: Pick<AppState, 'chatProfiles' | 'sessions' | 'projects'>,
  sessionId: string,
): ChatProfile {
  const profiles = ensureChatProfiles(state.chatProfiles);
  const session = state.sessions[sessionId];
  if (session?.profileId && profiles[session.profileId]) return profiles[session.profileId];
  const project = session?.projectId ? state.projects[session.projectId] : undefined;
  if (project?.defaultProfileId && profiles[project.defaultProfileId]) return profiles[project.defaultProfileId];
  return profiles[DEFAULT_PROFILE_ID];
}


/** Detects `@ProfileName` invocation at the start of a message (for reusing profiles as subagents). */
export function findInvokedProfile(
  profiles: Record<string, ChatProfile>,
  text: string,
): { profile: ChatProfile; strippedText: string } | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('@')) return null;
  const list = Object.values(profiles)
    .filter((p) => p.name.trim().length > 0)
    .sort((a, b) => b.name.length - a.name.length);
  for (const p of list) {
    const m = new RegExp(`^@${escapeMention(p.name.trim())}(?![\\p{L}\\p{N}_-])`, 'iu').exec(trimmed);
    if (!m) continue;
    return { profile: p, strippedText: trimmed.slice(m[0].length).replace(/^[\s:.,;!?]+/, '').trim() };
  }
  return null;
}

/** Splits message text into plain segments and matched `@ProfileName` links. */
export function splitProfileMentions(
  profiles: Record<string, ChatProfile> | undefined,
  text: string,
): Array<{ text: string; profile?: ChatProfile }> {
  if (!text || !text.includes('@')) return [{ text }];
  const list = Object.values(ensureChatProfiles(profiles))
    .filter((p) => p.name.trim().length > 0)
    .sort((a, b) => b.name.length - a.name.length);
  if (!list.length) return [{ text }];
  const byLower = new Map<string, ChatProfile>();
  for (const p of list) {
    const k = p.name.trim().toLowerCase();
    if (!byLower.has(k)) byLower.set(k, p);
  }
  const pattern = list.map((p) => escapeMention(p.name.trim())).join('|');
  const re = new RegExp(`(^|[^\\p{L}\\p{N}_.+-])(@(?:${pattern}))(?![\\p{L}\\p{N}_-])`, 'giu');
  const out: Array<{ text: string; profile?: ChatProfile }> = [];
  let cursor = 0;
  for (const m of text.matchAll(re)) {
    const fullIdx = m.index ?? 0;
    const prefix = m[1] ?? '';
    const mention = m[2] ?? '';
    const mentionStart = fullIdx + prefix.length;
    if (mentionStart > cursor) out.push({ text: text.slice(cursor, mentionStart) });
    const prof = byLower.get(mention.slice(1).toLowerCase());
    out.push(prof ? { text: mention, profile: prof } : { text: mention });
    cursor = mentionStart + mention.length;
  }
  if (cursor < text.length) out.push({ text: text.slice(cursor) });
  return out.length ? out : [{ text }];
}

/** Session profile, or the profile invoked with `@Name` at the start of this request. */
export function turnProfile(
  state: Pick<AppState, 'chatProfiles' | 'sessions' | 'projects'>,
  sessionId: string,
  request?: string,
): ChatProfile {
  const invoked = request ? findInvokedProfile(ensureChatProfiles(state.chatProfiles), request) : null;
  return invoked?.profile ?? resolveSessionProfile(state, sessionId);
}

/** Profile mode when the profile pins one; otherwise the composer. */
export function agentStyleFor(
  state: Pick<AppState, 'chatProfiles' | 'sessions' | 'projects' | 'composer'>,
  sessionId: string,
  request?: string,
): AgentStyle {
  const style = turnProfile(state, sessionId, request).agentStyle;
  return style && style !== 'composer' ? style : state.composer.agentStyle;
}

type TurnSlice = Pick<AppState, 'chatProfiles' | 'sessions' | 'projects' | 'composer'>;

/** Skill, workflow, kit and style of this turn: the profile when it pins one, otherwise the composer. */
export function turnDefaults(state: TurnSlice, sessionId: string, request?: string): {
  skillId: string | null;
  workflowId: string | null;
  kitId: string | null;
  styleId: string | null;
} {
  const d = turnProfile(state, sessionId, request).defaults;
  return {
    skillId: (d?.skillId !== undefined ? d.skillId : state.composer.skillId) ?? null,
    workflowId: (d?.workflowId !== undefined ? d.workflowId : state.composer.workflowId) ?? null,
    kitId: (d?.kitId !== undefined ? d.kitId : state.composer.kitId) ?? null,
    styleId: (d?.styleId !== undefined ? d.styleId : state.composer.styleId) ?? null,
  };
}

/** Same state with this turn's profile defaults overlaid on the composer, without writing the store. */
export function turnState<S extends TurnSlice>(state: S, sessionId: string, request?: string): S {
  return { ...state, composer: { ...state.composer, ...turnDefaults(state, sessionId, request) } };
}

/** Why a plan cannot run on this profile, or null. */
export function blockedPlanReason(
  profile: ChatProfile,
  workspace: string,
  steps: ReadonlyArray<{ kind: string; op?: string }>,
): string | null {
  const fn = profile.functions;
  if (workspace === 'designer' && !fn.designer) return 'Designer is off on this chat profile.';
  if (workspace === 'node' && !fn.nodes) return 'Node Canvas is off on this chat profile.';
  for (const s of steps) {
    if (s.kind === 'image' && !fn.image) return 'Images are off on this chat profile.';
    if ((s.kind === 'video' || (s.kind === 'op' && s.op === 'animate')) && !fn.video) return 'Video is off on this chat profile.';
    if (s.kind === 'audio' && !fn.audio) return 'Audio is off on this chat profile.';
    if (s.kind === 'model3d' && !fn.model3d) return '3D is off on this chat profile.';
    if (s.kind === 'layer' && !fn.designer) return 'Designer is off on this chat profile.';
  }
  return null;
}

/** `@Name` choices for the composer mention menu. */
export function profileMentionChoices(profiles: Record<string, ChatProfile>): Array<{ id: string; label: string; mention: string }> {
  return listChatProfiles(profiles).map((p) => ({ id: `profile:${p.id}`, label: p.name, mention: `@${p.name}` }));
}

export function listChatProfiles(profiles: Record<string, ChatProfile>): ChatProfile[] {
  const ensured = ensureChatProfiles(profiles);
  return Object.values(ensured).sort((a, b) => {
    if (a.id === DEFAULT_PROFILE_ID) return -1;
    if (b.id === DEFAULT_PROFILE_ID) return 1;
    return a.name.localeCompare(b.name);
  });
}

export function createChatProfile(input: {
  name: string;
  description?: string;
  instructions?: string;
  color?: string;
  ringStyle?: AvatarRingStyle;
  avatar?: ChatProfileAvatar;
  chatTheme?: ChatThemeId;
  modelMode?: 'composer' | 'custom' | 'offline';
  model?: { provider: LlmProviderId | 'offline'; model: string };
  agentStyle?: AgentStyle | 'composer';
  functions?: Partial<ChatProfileFunctions>;
  defaults?: ChatProfile['defaults'];
  offlineRules?: OfflineCustomRule[];
  quickReplies?: string[];
}): ChatProfile {
  const now = Date.now();
  const profile: ChatProfile = {
    id: uid('prf'),
    name: sanitizeProfileName(input.name, 'New profile'),
    description: input.description?.trim().slice(0, 240) || undefined,
    instructions: input.instructions?.trim().slice(0, 4000) || undefined,
    color: normalizeProfileColor(input.color),
    ringStyle: sanitizeRingStyle(input.ringStyle, 'solid'),
    avatar: sanitizeProfileAvatar(input.avatar, { kind: 'model', value: '' }),
    chatTheme: sanitizeChatTheme(input.chatTheme, 'doodle'),
    modelMode: input.modelMode === 'custom' || input.modelMode === 'offline' ? input.modelMode : 'composer',
    model: input.modelMode === 'custom' ? sanitizeProfileModel(input.model) : undefined,
    agentStyle: sanitizeAgentStyle(input.agentStyle, 'composer'),
    functions: sanitizeProfileFunctions(input.functions, DEFAULT_FUNCTIONS),
    defaults: sanitizeProfileDefaults(input.defaults),
    offlineRules: sanitizeOfflineRules(input.offlineRules),
    quickReplies: sanitizeQuickReplies(input.quickReplies),
    builtIn: false,
    createdAt: now,
    updatedAt: now,
  };
  useStore.setState((st) => ({
    chatProfiles: { ...ensureChatProfiles(st.chatProfiles), [profile.id]: profile },
  }));
  toast(`Profile "${profile.name}" created`, 'success');
  return profile;
}

export function updateChatProfile(id: string, patch: Partial<Omit<ChatProfile, 'id' | 'builtIn' | 'createdAt'>>): void {
  useStore.setState((st) => {
    const profiles = ensureChatProfiles(st.chatProfiles);
    const cur = profiles[id];
    if (!cur) return {};
    const nextModelMode = patch.modelMode === 'custom' || patch.modelMode === 'offline' || patch.modelMode === 'composer' ? patch.modelMode : cur.modelMode;
    const next: ChatProfile = {
      ...cur,
      id: cur.id,
      builtIn: cur.builtIn,
      name: patch.name !== undefined ? sanitizeProfileName(patch.name, cur.name) : cur.name,
      description: 'description' in patch ? (patch.description?.trim().slice(0, 240) || undefined) : cur.description,
      instructions: 'instructions' in patch ? (patch.instructions?.trim().slice(0, 4000) || undefined) : cur.instructions,
      color: patch.color !== undefined ? normalizeProfileColor(patch.color) : cur.color,
      ringStyle: patch.ringStyle !== undefined ? sanitizeRingStyle(patch.ringStyle, cur.ringStyle ?? 'solid') : cur.ringStyle,
      avatar: patch.avatar !== undefined ? sanitizeProfileAvatar(patch.avatar, cur.avatar) : cur.avatar,
      chatTheme: patch.chatTheme !== undefined ? sanitizeChatTheme(patch.chatTheme, cur.chatTheme ?? 'doodle') : cur.chatTheme,
      agentStyle: patch.agentStyle !== undefined ? sanitizeAgentStyle(patch.agentStyle, cur.agentStyle ?? 'composer') : cur.agentStyle,
      functions: patch.functions ? sanitizeProfileFunctions(patch.functions, cur.functions) : cur.functions,
      modelMode: nextModelMode,
      model: nextModelMode === 'custom' ? ('model' in patch ? sanitizeProfileModel(patch.model) : cur.model) : undefined,
      defaults: 'defaults' in patch ? sanitizeProfileDefaults(patch.defaults) : cur.defaults,
      quickReplies: 'quickReplies' in patch ? sanitizeQuickReplies(patch.quickReplies) : cur.quickReplies,
      offlineRules: 'offlineRules' in patch ? sanitizeOfflineRules(patch.offlineRules) : cur.offlineRules,
      updatedAt: Date.now(),
    };
    return { chatProfiles: { ...profiles, [id]: next } };
  });
}

export function duplicateChatProfile(id: string): ChatProfile | null {
  const profiles = ensureChatProfiles(useStore.getState().chatProfiles);
  const src = profiles[id];
  if (!src) return null;
  return createChatProfile({
    name: `${src.name} copy`,
    description: src.description,
    instructions: src.instructions,
    color: src.color,
    ringStyle: src.ringStyle,
    avatar: { ...src.avatar },
    chatTheme: src.chatTheme,
    modelMode: src.modelMode,
    model: src.model ? { ...src.model } : undefined,
    agentStyle: src.agentStyle,
    functions: { ...src.functions },
    defaults: src.defaults ? { ...src.defaults } : undefined,
    offlineRules: src.offlineRules?.map((r) => ({ ...r, id: uid('rule'), triggers: [...r.triggers], repliesEs: [...r.repliesEs], repliesEn: [...r.repliesEn] })),
    quickReplies: src.quickReplies ? [...src.quickReplies] : undefined,
  });
}

export function deleteChatProfile(id: string): boolean {
  if (id === DEFAULT_PROFILE_ID) {
    toast('The Default profile cannot be deleted.', 'info');
    return false;
  }
  const st = useStore.getState();
  const target = st.chatProfiles[id];
  if (!target) return false;
  const { [id]: _removed, ...rest } = st.chatProfiles;
  const sessions = Object.fromEntries(
    Object.entries(st.sessions).map(([sid, s]) => (s.profileId === id ? [sid, { ...s, profileId: undefined }] : [sid, s])),
  );
  const projects = Object.fromEntries(
    Object.entries(st.projects).map(([pid, p]) => (p.defaultProfileId === id ? [pid, { ...p, defaultProfileId: undefined }] : [pid, p])),
  );
  const nextSettings = st.settings.defaultProfileId === id
    ? { ...st.settings, defaultProfileId: undefined }
    : st.settings;
  useStore.setState({ chatProfiles: ensureChatProfiles(rest), sessions, projects, settings: nextSettings });
  toast(`Profile "${target.name}" deleted`, 'info');
  return true;
}

export function assignSessionProfile(sessionId: string, profileId: string): void {
  const st = useStore.getState();
  const profiles = ensureChatProfiles(st.chatProfiles);
  const profile = profiles[profileId];
  const session = st.sessions[sessionId];
  if (!profile || !session) return;
  useStore.setState((cur) => {
    const s = cur.sessions[sessionId];
    if (!s) return {};
    return {
      sessions: {
        ...cur.sessions,
        [sessionId]: { ...s, profileId: profile.id, updatedAt: Date.now() },
      },
    };
  });
}

export function assignProjectProfile(projectId: string, profileId: string | undefined): void {
  useStore.setState((st) => {
    const p = st.projects[projectId];
    if (!p) return {};
    return {
      projects: {
        ...st.projects,
        [projectId]: { ...p, defaultProfileId: profileId || undefined, updatedAt: Date.now() },
      },
    };
  });
}

export function toggleStarredMessage(sessionId: string, feedItemId: string): void {
  useStore.setState((st) => {
    const s = st.sessions[sessionId];
    if (!s) return {};
    const cur = s.starredIds ?? [];
    const next = cur.includes(feedItemId) ? cur.filter((x) => x !== feedItemId) : [...cur, feedItemId];
    return { sessions: { ...st.sessions, [sessionId]: { ...s, starredIds: next } } };
  });
}

export function setSessionChatNotes(sessionId: string, notes: string): void {
  useStore.setState((st) => {
    const s = st.sessions[sessionId];
    if (!s) return {};
    return { sessions: { ...st.sessions, [sessionId]: { ...s, chatNotes: notes.slice(0, 2000) } } };
  });
}

export function setSessionChatTheme(sessionId: string, theme: ChatThemeId | undefined): void {
  useStore.setState((st) => {
    const s = st.sessions[sessionId];
    if (!s) return {};
    return { sessions: { ...st.sessions, [sessionId]: { ...s, chatTheme: theme } } };
  });
}

export function clearSessionChat(sessionId: string): void {
  const s = useStore.getState().sessions[sessionId];
  if (!s) return;
  if (!resetSessionLanes(sessionId)) {
    toast('Stop the active response before clearing the chat.', 'info');
    return;
  }
  useStore.setState((st) => {
    const cur = st.sessions[sessionId];
    if (!cur) return {};
    return {
      sessions: {
        ...st.sessions,
        [sessionId]: {
          ...cur,
          feed: [],
          starredIds: [],
          updatedAt: Date.now(),
        },
      },
    };
  });
  toast('Chat cleared', 'info');
}

export function formatSessionChatMarkdown(session: Session, profileName: string): string {
  const lines: string[] = [
    `# ${session.title || 'Untitled session'}`,
    `Profile: ${profileName}`,
    `Exported: ${new Date().toISOString()}`,
    '',
  ];
  for (const item of session.feed) {
    const time = new Date(item.createdAt).toLocaleString();
    if (item.type === 'user') {
      lines.push(`### You (${time})`, '', item.text || '_(attachment)_', '');
    } else if (item.type === 'assistant') {
      const who = item.meta?.agent || profileName;
      lines.push(`### ${who} (${time})`, '', item.text, '');
    } else if (item.type === 'plan') {
      lines.push(`### Plan: ${item.plan.title} (${time})`, '', item.plan.summary || '', '');
    } else if (item.type === 'notice') {
      lines.push(`> **Notice (${time}):** ${item.text}`, '');
    }
  }
  return lines.join('\n');
}

export function exportSessionChatMarkdown(sessionId: string): void {
  const st = useStore.getState();
  const s = st.sessions[sessionId];
  if (!s) return;
  const profile = resolveSessionProfile(st, sessionId);
  const md = formatSessionChatMarkdown(s, profile.name);
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  downloadBlob(blob, `${brandSlug(s.title || 'chat', 'chat')}-chat.md`);
  toast('Chat exported as Markdown', 'success');
}
