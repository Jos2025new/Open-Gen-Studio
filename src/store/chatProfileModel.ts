import type { AgentStyle, LlmProviderId } from '../engine/types';

export const DEFAULT_PROFILE_ID = 'default';

export type ChatThemeId = 'default' | 'subtle-grid' | 'warm' | 'doodle' | 'minimal';

export type AvatarRingStyle = 'none' | 'solid' | 'multicolor';

export interface ChatProfileAvatar {
  kind: 'model' | 'initials' | 'emoji' | 'asset';
  /** Emoji character(s), asset id, or empty string for auto model icon / initials. */
  value: string;
}

export interface ChatProfileFunctions {
  image: boolean;
  video: boolean;
  audio: boolean;
  model3d: boolean;
  nodes: boolean;
  designer: boolean;
  offlineReplies: boolean;
}

export interface OfflineCustomRule {
  id: string;
  /** Comma/newline triggers or slash commands, matched case-insensitively. */
  triggers: string[];
  /** Varied Spanish replies (one chosen per turn). */
  repliesEs: string[];
  /** Varied English replies (one chosen per turn). */
  repliesEn: string[];
}

export interface ChatProfile {
  id: string;
  name: string;
  description?: string;
  /** Persona or system instructions injected into LLM context and referenced offline. */
  instructions?: string;
  /** Accent hex color for avatar ring, user bubbles, and highlights. */
  color: string;
  /** Optional outer ring around the avatar: none, solid color, or multicolor gradient. */
  ringStyle?: AvatarRingStyle;
  avatar: ChatProfileAvatar;
  chatTheme?: ChatThemeId;
  /** 'composer' follows the composer/global Director model; 'custom' pins a model; 'offline' forces local engine. */
  modelMode: 'composer' | 'custom' | 'offline';
  model?: { provider: LlmProviderId | 'offline'; model: string };
  agentStyle?: AgentStyle | 'composer';
  functions: ChatProfileFunctions;
  defaults?: {
    skillId?: string | null;
    workflowId?: string | null;
    kitId?: string | null;
    styleId?: string | null;
  };
  offlineRules?: OfflineCustomRule[];
  quickReplies?: string[];
  builtIn?: boolean;
  createdAt: number;
  updatedAt: number;
}

export const DEFAULT_FUNCTIONS: ChatProfileFunctions = {
  image: true,
  video: true,
  audio: true,
  model3d: true,
  nodes: true,
  designer: true,
  offlineReplies: true,
};

export const PROFILE_COLOR_PRESETS: ReadonlyArray<{ id: string; label: string; value: string }> = [
  { id: 'emerald', label: 'Emerald', value: '#10b981' },
  { id: 'blue', label: 'Blue', value: '#3b82f6' },
  { id: 'indigo', label: 'Indigo', value: '#6366f1' },
  { id: 'violet', label: 'Violet', value: '#8b5cf6' },
  { id: 'rose', label: 'Rose', value: '#ec4899' },
  { id: 'amber', label: 'Amber', value: '#f59e0b' },
  { id: 'teal', label: 'Teal', value: '#14b8a6' },
  { id: 'slate', label: 'Slate', value: '#64748b' },
];

export const PROFILE_EMOJI_PRESETS = ['✨', '🎨', '🎬', '📸', '🧠', '⚡', '📐', '🎵', '🧊', '🤖', '🌿', '🔥'] as const;

export const CHAT_THEME_PRESETS: ReadonlyArray<{ id: ChatThemeId; label: string; desc: string }> = [
  { id: 'default', label: 'Default', desc: 'Clean Studio surface' },
  { id: 'doodle', label: 'Soft Pattern', desc: 'Subtle messenger dot & motif texture' },
  { id: 'subtle-grid', label: 'Studio Grid', desc: 'Fine architectural grid lines' },
  { id: 'warm', label: 'Warm Paper', desc: 'Gentle warm tint' },
  { id: 'minimal', label: 'Minimal', desc: 'Flat distraction-free canvas' },
];

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function normalizeProfileColor(color?: string | null): string {
  const s = (color ?? '').trim();
  return HEX_RE.test(s) ? s.toLowerCase() : '#10b981';
}

export function profileInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 'D';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function createDefaultProfile(): ChatProfile {
  return {
    id: DEFAULT_PROFILE_ID,
    name: 'Default',
    description: 'Studio creative assistant · follows the active composer model',
    color: '#10b981',
    ringStyle: 'multicolor',
    avatar: { kind: 'model', value: '' },
    chatTheme: 'doodle',
    modelMode: 'composer',
    agentStyle: 'composer',
    functions: { ...DEFAULT_FUNCTIONS },
    builtIn: true,
    createdAt: 0,
    updatedAt: 0,
  };
}

function sanitizeProfileEntry(id: string, raw: unknown, fallback: ChatProfile): ChatProfile | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Partial<ChatProfile>;
  const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 60) : fallback.name;
  const modelMode = r.modelMode === 'custom' || r.modelMode === 'offline' ? r.modelMode : 'composer';
  const avatarKind = r.avatar?.kind === 'model' || r.avatar?.kind === 'initials' || r.avatar?.kind === 'emoji' || r.avatar?.kind === 'asset'
    ? r.avatar.kind
    : fallback.avatar.kind;
  const ringStyle = r.ringStyle === 'none' || r.ringStyle === 'solid' || r.ringStyle === 'multicolor'
    ? r.ringStyle
    : fallback.ringStyle;
  return {
    ...fallback,
    ...r,
    id,
    name,
    color: normalizeProfileColor(r.color),
    ringStyle,
    avatar: { kind: avatarKind, value: typeof r.avatar?.value === 'string' ? r.avatar.value : '' },
    modelMode,
    functions: { ...DEFAULT_FUNCTIONS, ...(r.functions && typeof r.functions === 'object' ? r.functions : {}) },
    builtIn: id === DEFAULT_PROFILE_ID,
  };
}

export function ensureChatProfiles(map?: Record<string, ChatProfile> | null): Record<string, ChatProfile> {
  const base = createDefaultProfile();
  const existing = map && typeof map === 'object' && !Array.isArray(map) ? map : {};
  const existingDefault = existing[DEFAULT_PROFILE_ID];
  const existingAvatar = existingDefault?.avatar;
  const migratedAvatar: ChatProfileAvatar =
    existingAvatar && !(existingDefault?.updatedAt === 0 && existingAvatar.kind === 'initials' && !existingAvatar.value)
      ? existingAvatar
      : base.avatar;
  const out: Record<string, ChatProfile> = {};
  for (const [id, entry] of Object.entries(existing)) {
    if (id === DEFAULT_PROFILE_ID) continue;
    const clean = sanitizeProfileEntry(id, entry, { ...base, id, name: 'Profile', ringStyle: 'solid', builtIn: false });
    if (clean) out[id] = clean;
  }
  const mergedDefault = sanitizeProfileEntry(DEFAULT_PROFILE_ID, existingDefault, base) ?? base;
  out[DEFAULT_PROFILE_ID] = { ...mergedDefault, id: DEFAULT_PROFILE_ID, builtIn: true, avatar: migratedAvatar };
  return out;
}
