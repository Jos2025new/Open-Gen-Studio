import type { AgentStyle, LlmProviderId } from '../engine/types';
import { COLOR_PRESETS } from '../lib/colorPresets';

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

const PROFILE_COLOR_ORDER = ['emerald', 'blue', 'indigo', 'violet', 'rose', 'amber', 'teal', 'slate'] as const;
export const PROFILE_COLOR_PRESETS: ReadonlyArray<{ id: string; label: string; value: string }> = PROFILE_COLOR_ORDER.map((id) => COLOR_PRESETS.find((p) => p.id === id)!);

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

const VALID_THEMES = new Set<ChatThemeId>(['default', 'subtle-grid', 'warm', 'doodle', 'minimal']);
const VALID_AGENT_STYLES = new Set<AgentStyle | 'composer'>(['composer', 'auto', 'guided', 'direct']);
const FUNCTION_KEYS = Object.keys(DEFAULT_FUNCTIONS) as Array<keyof ChatProfileFunctions>;

export function sanitizeProfileFunctions(raw: unknown, base: ChatProfileFunctions = DEFAULT_FUNCTIONS): ChatProfileFunctions {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  const out = { ...base };
  if (!src) return out;
  for (const k of FUNCTION_KEYS) {
    if (typeof src[k] === 'boolean') out[k] = src[k];
  }
  return out;
}

export function sanitizeQuickReplies(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const list = raw
    .filter((q): q is string => typeof q === 'string')
    .map((q) => q.trim())
    .filter(Boolean)
    .slice(0, 8);
  return list.length ? list : undefined;
}

export function sanitizeChatTheme(raw: unknown, fallback: ChatThemeId = 'doodle'): ChatThemeId {
  return typeof raw === 'string' && VALID_THEMES.has(raw as ChatThemeId) ? (raw as ChatThemeId) : fallback;
}

export function sanitizeAgentStyle(raw: unknown, fallback: AgentStyle | 'composer' = 'composer'): AgentStyle | 'composer' {
  return typeof raw === 'string' && VALID_AGENT_STYLES.has(raw as AgentStyle | 'composer') ? (raw as AgentStyle | 'composer') : fallback;
}

export function sanitizeProfileAvatar(raw: unknown, fallback: ChatProfileAvatar): ChatProfileAvatar {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...fallback };
  const a = raw as Partial<ChatProfileAvatar>;
  const kind = a.kind === 'model' || a.kind === 'initials' || a.kind === 'emoji' || a.kind === 'asset' ? a.kind : fallback.kind;
  return { kind, value: typeof a.value === 'string' ? a.value : '' };
}

export function sanitizeRingStyle(raw: unknown, fallback: AvatarRingStyle): AvatarRingStyle {
  return raw === 'none' || raw === 'solid' || raw === 'multicolor' ? raw : fallback;
}

export function sanitizeProfileName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  return raw.replace(/\s+/g, ' ').trim().slice(0, 60) || fallback;
}

export function sanitizeProfileDefaults(raw: unknown): ChatProfile['defaults'] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const d = raw as Record<string, unknown>;
  const pick = (v: unknown) => (typeof v === 'string' || v === null ? v : undefined);
  const out = {
    ...(pick(d.skillId) !== undefined ? { skillId: pick(d.skillId) } : {}),
    ...(pick(d.workflowId) !== undefined ? { workflowId: pick(d.workflowId) } : {}),
    ...(pick(d.kitId) !== undefined ? { kitId: pick(d.kitId) } : {}),
    ...(pick(d.styleId) !== undefined ? { styleId: pick(d.styleId) } : {}),
  };
  return Object.keys(out).length ? out : undefined;
}

export function sanitizeProfileModel(raw: unknown): ChatProfile['model'] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const m = raw as Record<string, unknown>;
  if (typeof m.provider !== 'string' || !m.provider.trim() || typeof m.model !== 'string' || !m.model.trim()) return undefined;
  return { provider: m.provider as LlmProviderId | 'offline', model: m.model.trim() };
}

function sanitizeProfileEntry(id: string, raw: unknown, fallback: ChatProfile): ChatProfile | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Partial<ChatProfile>;
  const name = sanitizeProfileName(r.name, fallback.name);
  const modelMode = r.modelMode === 'custom' || r.modelMode === 'offline' ? r.modelMode : 'composer';
  const custom = id !== DEFAULT_PROFILE_ID;
  return {
    id,
    name,
    description: typeof r.description === 'string' && r.description.trim() ? r.description.trim().slice(0, 240) : (custom ? undefined : fallback.description),
    instructions: typeof r.instructions === 'string' && r.instructions.trim() ? r.instructions.trim().slice(0, 4000) : undefined,
    color: normalizeProfileColor(r.color),
    ringStyle: sanitizeRingStyle(r.ringStyle, fallback.ringStyle ?? 'solid'),
    avatar: sanitizeProfileAvatar(r.avatar, fallback.avatar),
    chatTheme: sanitizeChatTheme(r.chatTheme, fallback.chatTheme ?? 'doodle'),
    modelMode,
    model: modelMode === 'custom' ? sanitizeProfileModel(r.model) : undefined,
    agentStyle: sanitizeAgentStyle(r.agentStyle, fallback.agentStyle ?? 'composer'),
    functions: sanitizeProfileFunctions(r.functions, DEFAULT_FUNCTIONS),
    defaults: sanitizeProfileDefaults(r.defaults),
    offlineRules: sanitizeOfflineRules(r.offlineRules),
    quickReplies: sanitizeQuickReplies(r.quickReplies),
    builtIn: id === DEFAULT_PROFILE_ID,
    createdAt: typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : fallback.createdAt,
    updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : fallback.updatedAt,
  };
}

export function sanitizeOfflineRules(raw: unknown): OfflineCustomRule[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: OfflineCustomRule[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<OfflineCustomRule>;
    const triggers = Array.isArray(r.triggers) ? r.triggers.filter((t): t is string => typeof t === 'string' && t.trim().length > 0) : [];
    const repliesEs = Array.isArray(r.repliesEs) ? r.repliesEs.filter((t): t is string => typeof t === 'string') : [];
    const repliesEn = Array.isArray(r.repliesEn) ? r.repliesEn.filter((t): t is string => typeof t === 'string') : [];
    if (!triggers.length || (!repliesEs.length && !repliesEn.length)) continue;
    out.push({ id: typeof r.id === 'string' && r.id ? r.id : `rule_${out.length}`, triggers, repliesEs, repliesEn });
  }
  return out.length ? out : undefined;
}

export function ensureChatProfiles(map?: Record<string, ChatProfile> | null): Record<string, ChatProfile> {
  const base = createDefaultProfile();
  const existing = map && typeof map === 'object' && !Array.isArray(map) ? map : {};
  const existingDefault = existing[DEFAULT_PROFILE_ID];
  const out: Record<string, ChatProfile> = {};
  for (const [id, entry] of Object.entries(existing)) {
    if (id === DEFAULT_PROFILE_ID) continue;
    const clean = sanitizeProfileEntry(id, entry, { ...base, id, name: 'Profile', ringStyle: 'solid', builtIn: false });
    if (clean) out[id] = clean;
  }
  const mergedDefault = sanitizeProfileEntry(DEFAULT_PROFILE_ID, existingDefault, base) ?? base;
  const migratedAvatar: ChatProfileAvatar =
    mergedDefault.updatedAt === 0 && mergedDefault.avatar.kind === 'initials' && !mergedDefault.avatar.value
      ? base.avatar
      : mergedDefault.avatar;
  out[DEFAULT_PROFILE_ID] = { ...mergedDefault, id: DEFAULT_PROFILE_ID, builtIn: true, avatar: migratedAvatar };
  return out;
}
