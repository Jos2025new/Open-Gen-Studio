/** Access classification shown in Settings -> Models & Access and model selectors. */
export type AccessKind = 'subscription' | 'free' | 'api' | 'local';

/** Connection status for local accounts/agents (Wave 2: Antigravity, Codex, Claude Code) and services. */
export type AccountStatus = 'available' | 'connected' | 'expired' | 'not_detected' | 'login_required';

export type HostAccountId = 'antigravity' | 'codex' | 'claude';

export interface HostAccountSlot {
  id: HostAccountId;
  label: string;
  runtime: string;
  status: AccountStatus;
  detail: string;
  installUrl?: string;
  loginHint?: string;
  models?: Array<{ slug: string; name: string }>;
}

export type LocalGatewayPreset = 'omniroute' | 'freellm' | 'ollama' | 'lmstudio' | 'custom';

export type McpTransport = 'http' | 'stdio';
export type McpServerSource = 'manual' | 'claude' | 'cursor' | 'antigravity' | 'codex' | 'workspace' | 'chat';

export interface McpToolAnnotations {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface McpToolInfo {
  name: string;
  title?: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: McpToolAnnotations;
}

export type McpToolApprovalEntry = { policy: 'always'; schemaHash: string } | { policy: 'ask' };

/** User-configured or locally discovered MCP server stored in Settings (never executes until consented). */
export interface McpServerConfig {
  id: string;
  name: string;
  transport: McpTransport;
  source: McpServerSource;
  sourceLabel?: string;
  url?: string;
  /** True when the user supplied an ephemeral Bearer token on connect (never persisted in settings). */
  hasAuth?: boolean;
  command?: string;
  args?: string[];
  /** SHA-256 fingerprint of discovered stdio config; verified server-side on connect to prevent TOCTOU tampering. */
  configHash?: string;
  envKeys?: string[];
  headerNames?: string[];
  /** True only after explicit user consent to allow connecting this server. */
  consented: boolean;
  /** Capability-level consent: list of allowed tool names, or '*' for all tools of this server. */
  allowedTools: string[] | '*';
  /** Per-tool invocation approval policy ('ask' by default; 'always' is bound to schemaHash and auto-invalidates on rug-pull). */
  toolApproval?: Record<string, McpToolApprovalEntry>;
}

/** User-configured loopback OpenAI-compatible gateway (OmniRoute, FreeLLMAPI, Ollama, LM Studio, custom). */
export interface LocalGatewayConfig {
  id: string;
  name: string;
  preset: LocalGatewayPreset;
  /** Must be loopback http(s)://127.0.0.1:<port>/v1 or http(s)://localhost:<port>/v1 */
  baseUrl: string;
  /** Optional local token sent only to this loopback service (empty when no auth is required). */
  apiKey?: string;
  enabled: boolean;
}

export interface OpenRouterKeyQuota {
  label?: string;
  usageDaily?: number;
  limit?: number | null;
  limitRemaining?: number | null;
  isFreeTier?: boolean;
  /** Daily free-model requests reported by `GET /api/v1/key` (`free_model_daily_requests`). */
  freeModelDailyRequests?: number;
  freeModelDailyLimit?: number;
  freeModelDailyRemaining?: number;
  fetchedAt: number;
}

/** Built-in presets for local OpenAI-compatible gateways. */
export const LOCAL_GATEWAY_PRESETS: Record<LocalGatewayPreset, { label: string; defaultUrl: string; hint: string; docsUrl?: string }> = {
  omniroute: { label: 'OmniRoute', defaultUrl: 'http://127.0.0.1:20128/v1', hint: 'Open-source local multi-provider router', docsUrl: 'https://github.com/cheaper-inference/omniroute' },
  freellm: { label: 'FreeLLMAPI', defaultUrl: 'http://127.0.0.1:3001/v1', hint: 'Self-hosted router aggregating free LLM tiers', docsUrl: 'https://github.com/tashfeenahmed/freellmapi' },
  ollama: { label: 'Ollama', defaultUrl: 'http://127.0.0.1:11434/v1', hint: 'Local open-weights models on this machine', docsUrl: 'https://ollama.com' },
  lmstudio: { label: 'LM Studio', defaultUrl: 'http://127.0.0.1:1234/v1', hint: 'Local desktop inference server', docsUrl: 'https://lmstudio.ai' },
  custom: { label: 'Compatible service', defaultUrl: 'http://127.0.0.1:8000/v1', hint: 'Any local OpenAI-compatible /v1 endpoint' },
};

/** Built-in host subscription accounts shown in Models & Access -> Accounts on this computer. */
export const WAVE2_ACCOUNT_SLOTS: HostAccountSlot[] = [
  { id: 'antigravity', label: 'Antigravity', runtime: 'agy acp', status: 'not_detected', detail: 'Use your Google Antigravity subscription', installUrl: 'https://antigravity.google', loginHint: 'Open Antigravity and sign in, then click Check again.' },
  { id: 'codex', label: 'Codex / ChatGPT', runtime: 'codex exec', status: 'not_detected', detail: 'Use your ChatGPT / Codex subscription', installUrl: 'https://chatgpt.com/codex', loginHint: 'Run "codex login" or sign in to Codex, then click Check again.' },
  { id: 'claude', label: 'Claude Code', runtime: 'claude -p', status: 'not_detected', detail: 'Use your Claude subscription', installUrl: 'https://claude.com/product/claude-code', loginHint: 'Run "claude login" or open Claude Code, then click Check again.' },
];

export interface LlmAccessSettingsView {
  keys: Record<string, string | undefined>;
  localGateways?: LocalGatewayConfig[];
  activeLocalGatewayId?: string;
  activeHostAccountId?: HostAccountId | '';
}

/** Returns the active enabled local gateway (falling back to the first enabled gateway). */
export function activeLocalGateway(settings: LlmAccessSettingsView): LocalGatewayConfig | null {
  const list = (settings.localGateways ?? []).filter((g) => g.enabled && g.baseUrl.trim());
  if (!list.length) return null;
  if (settings.activeLocalGatewayId) {
    const found = list.find((g) => g.id === settings.activeLocalGatewayId);
    if (found) return found;
  }
  return list[0] ?? null;
}

/** True when the given LLM provider has credentials (or an active local gateway / host account) ready to call. */
export function hasLlmAccess(settings: LlmAccessSettingsView, provider: string): boolean {
  if (provider === 'offline') return true;
  if (provider === 'local_gateway') return Boolean(activeLocalGateway(settings));
  if (provider === 'host_account') return Boolean(settings.activeHostAccountId);
  return Boolean(settings.keys[provider]?.trim());
}

/** Returns the API key/marker for a provider (or sentinel for local_gateway / host_account). */
export function llmCredential(settings: LlmAccessSettingsView, provider: string): string {
  if (provider === 'local_gateway') {
    const gw = activeLocalGateway(settings);
    return gw ? (gw.apiKey?.trim() || 'local-gateway') : '';
  }
  if (provider === 'host_account') {
    return settings.activeHostAccountId ? `host:${settings.activeHostAccountId}` : '';
  }
  return settings.keys[provider]?.trim() ?? '';
}
