import { uid } from '../lib/id';
import type { AgentStyle, LlmProviderId, Session } from '../engine/types';
import { setComposer, useStore, type AppState } from './store';
import { toast } from './toasts';
import { resetSessionLanes } from '../engine/agent/lanes';
import {
  DEFAULT_FUNCTIONS,
  DEFAULT_PROFILE_ID,
  ensureChatProfiles,
  normalizeProfileColor,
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
  const low = trimmed.toLowerCase();
  for (const p of list) {
    const token = `@${p.name.trim().toLowerCase()}`;
    if (low === token || low.startsWith(`${token} `) || low.startsWith(`${token}:`) || low.startsWith(`${token},`)) {
      const rest = trimmed.slice(token.length).replace(/^[\s:,]+/, '').trim();
      return { profile: p, strippedText: rest };
    }
  }
  return null;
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
    name: input.name.replace(/\s+/g, ' ').trim().slice(0, 60) || 'New profile',
    description: input.description?.trim().slice(0, 240) || undefined,
    instructions: input.instructions?.trim().slice(0, 4000) || undefined,
    color: normalizeProfileColor(input.color),
    ringStyle: input.ringStyle ?? 'solid',
    avatar: input.avatar ?? { kind: 'model', value: '' },
    chatTheme: input.chatTheme ?? 'doodle',
    modelMode: input.modelMode ?? 'composer',
    model: input.modelMode === 'custom' ? input.model : undefined,
    agentStyle: input.agentStyle ?? 'composer',
    functions: { ...DEFAULT_FUNCTIONS, ...input.functions },
    defaults: input.defaults,
    offlineRules: input.offlineRules?.length ? input.offlineRules : undefined,
    quickReplies: input.quickReplies?.filter((q) => q.trim()).slice(0, 8),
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
    const nextModelMode = patch.modelMode ?? cur.modelMode;
    const next: ChatProfile = {
      ...cur,
      ...patch,
      id: cur.id,
      builtIn: cur.builtIn,
      name: patch.name !== undefined ? (patch.name.replace(/\s+/g, ' ').trim().slice(0, 60) || cur.name) : cur.name,
      description: patch.description !== undefined ? (patch.description.trim().slice(0, 240) || undefined) : cur.description,
      instructions: patch.instructions !== undefined ? (patch.instructions.trim().slice(0, 4000) || undefined) : cur.instructions,
      color: patch.color !== undefined ? normalizeProfileColor(patch.color) : cur.color,
      functions: patch.functions ? { ...cur.functions, ...patch.functions } : cur.functions,
      modelMode: nextModelMode,
      model: nextModelMode === 'custom' ? (patch.model ?? cur.model) : undefined,
      quickReplies: patch.quickReplies !== undefined ? patch.quickReplies.map((q) => q.trim()).filter(Boolean).slice(0, 8) : cur.quickReplies,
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
  useStore.setState({ chatProfiles: ensureChatProfiles(rest), sessions, projects });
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
  // Apply profile defaults into composer when explicitly configured on the profile.
  const composerPatch: Partial<AppState['composer']> = {};
  if (profile.agentStyle && profile.agentStyle !== 'composer') composerPatch.agentStyle = profile.agentStyle;
  if (profile.defaults?.skillId !== undefined) composerPatch.skillId = profile.defaults.skillId;
  if (profile.defaults?.workflowId !== undefined) composerPatch.workflowId = profile.defaults.workflowId;
  if (profile.defaults?.kitId !== undefined) composerPatch.kitId = profile.defaults.kitId;
  if (profile.defaults?.styleId !== undefined) composerPatch.styleId = profile.defaults.styleId;
  if (Object.keys(composerPatch).length) setComposer(composerPatch);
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
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug = (s.title || 'chat').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'chat';
  a.href = url;
  a.download = `${slug}-chat.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Chat exported as Markdown', 'success');
}
