import { providerFetch } from '../../lib/providerFetch';
import { AbortedError, HttpError, NetworkError, extractErrorMessage, isAbort, readSse, requestJson } from '../../lib/http';
import type { HostAccountId, LocalGatewayConfig, OpenRouterKeyQuota } from '../accessTypes';
import type { LlmMessage, LlmProviderId } from '../types';
import { chatHostAccount, listHostAccountModels, setHostAccountHealth } from './hostAccount';
import { chatLocalGateway, listLocalGatewayModels } from './localGateway';
import { NANO_BASE } from './nanogpt';
import { nvidiaHeaders, parseNvidiaModels } from './nvidia';
import { orHeaders } from './openrouter';
import { OPENROUTER_FREE_ROUTER, OR_KEY_URL, assertNoPaidFallback, parseOpenRouterQuota } from './openrouterFree';
import { cachedJson } from './shared';
import { formatProviderNetworkError, withHttpErrorDetail } from './llmError';

/* OpenAI-compatible chat completions for the agent (OpenRouter, NanoGPT, Atlas Cloud). */

export interface LlmModel {
  id: string;
  name: string;
  tools: boolean;
  /** Accepts image input (undefined when the catalog does not say). */
  vision?: boolean;
  /** Thinks before answering (reasoning tokens); undefined when the catalog does not say. */
  reasoning?: boolean;
  videoInput?: boolean;
  audioInput?: boolean;
  description?: string;
  contextLength?: number;
  /** USD per million tokens. */
  inputPrice?: number;
  outputPrice?: number;
}

export interface ToolSpec {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface ChatResult {
  text: string;
  /** OpenRouter `reasoning_details`, exactly as streamed (no merging); present only when the model sent some. */
  reasoningDetails?: unknown[];
  toolCalls: Array<{ id: string; name: string; arguments: string }>;
  finishReason: string | null;
  usage?: { inputTokens: number; outputTokens: number; costUsd?: number; reasoningTokens?: number; cachedTokens?: number };
  /** Milliseconds from sending: first byte of the response, first reasoning fragment, first text or tool call (L4). */
  timing: { ttfbMs: number; reasoningMs?: number; outputMs?: number; /** First fragment of a tool call (the plan starts being written). */ toolMs?: number; totalMs: number };
}

export type ReasoningEffort = 'none' | 'low' | 'medium' | 'high';

/**
 * Reasoning fields per provider (L1–L2). NanoGPT documents `reasoning_effort` (none…high) and `reasoning.exclude`;
 * OpenRouter the `reasoning` object. Atlas documents neither, so nothing is sent there.
 */
export function reasoningBody(provider: LlmProviderId, effort: ReasoningEffort | undefined, show: boolean): Record<string, unknown> {
  // Nothing asked when nothing is set: the request stays as it was before these options existed.
  if (provider === 'nanogpt') return { ...(effort ? { reasoning_effort: effort } : {}), ...(show ? { reasoning: { exclude: false } } : {}) };
  if (provider === 'openrouter') {
    if (effort === 'none') return { reasoning: { enabled: false, exclude: true } };
    return { reasoning: { ...(effort ? { effort } : {}), exclude: !show } };
  }
  return {};
}

const ENDPOINTS: Record<LlmProviderId, { chat: string; models: string }> = {
  openrouter: { chat: 'https://openrouter.ai/api/v1/chat/completions', models: 'https://openrouter.ai/api/v1/models' },
  nanogpt: { chat: `${NANO_BASE}/v1/chat/completions`, models: `${NANO_BASE}/v1/models?detailed=true` },
  atlas: { chat: 'https://api.atlascloud.ai/v1/chat/completions', models: 'https://api.atlascloud.ai/v1/models' },
  nvidia: { chat: 'https://integrate.api.nvidia.com/v1/chat/completions', models: 'https://integrate.api.nvidia.com/v1/models' },
  local_gateway: { chat: '', models: '' },
  host_account: { chat: '', models: '' },
};

export const LLM_LABELS: Record<LlmProviderId, string> = {
  openrouter: 'OpenRouter',
  nanogpt: 'NanoGPT',
  atlas: 'Atlas Cloud',
  nvidia: 'NVIDIA NIM',
  local_gateway: 'Local Gateway',
  host_account: 'Account',
};

export type AgentTier = 'normal' | 'top';

/*
 * Agent model priority, best first. Ids exactly as each provider lists them (OpenRouter and NanoGPT
 * share most ids; Atlas uses its own vendor prefixes); the first one in the live catalog wins.
 */
const NORMAL_LLM = [
  'z-ai/glm-5.3-flash', 'zai-org/glm-5.3-flash', // GLM 5.3 Flash
  'openai/gpt-6-luna', // GPT-6 Luna
  'deepseek/deepseek-v4.1-flash', 'deepseek-ai/deepseek-v4.1-flash', // DeepSeek V4.1 Flash
];
const TOP_LLM = [
  'openai/gpt-6-sol', 'openai/gpt-6-sol-codex', // GPT-6 Sol (Atlas lists it as gpt-6-sol-codex)
  'openai/gpt-5.6-sol', // GPT-5.6 Sol
  'anthropic/claude-opus-5.5', // Claude Opus 5.5
  'qwen/qwen3.8-max', 'qwen/qwen3.8-max-0902', // Qwen 3.8 Max (OpenRouter only has the dated id)
];

function headers(provider: LlmProviderId, key: string): Record<string, string> {
  if (provider === 'openrouter') return orHeaders(key);
  if (provider === 'nvidia') return nvidiaHeaders(key);
  return { Authorization: `Bearer ${key}` };
}

type Loose = Record<string, unknown>;

function perMillion(v: unknown, unit: 'token' | 'million'): number | undefined {
  const n = typeof v === 'string' ? parseFloat(v) : typeof v === 'number' ? v : NaN;
  if (!Number.isFinite(n)) return undefined;
  return unit === 'token' ? n * 1_000_000 : n;
}

/** Queries OpenRouter key quota and daily free-tier limits (`GET /api/v1/key`). Never throws. */
export async function fetchOpenRouterQuota(apiKey: string): Promise<OpenRouterKeyQuota | null> {
  const key = apiKey.trim();
  if (!key) return null;
  try {
    const res = await providerFetch(OR_KEY_URL, { method: 'GET', headers: orHeaders(key) });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: Record<string, unknown> } | null;
    return parseOpenRouterQuota(json);
  } catch {
    return null;
  }
}

export async function listLlmModels(provider: LlmProviderId, opts?: { gateway?: LocalGatewayConfig | null; apiKey?: string; hostAccountId?: HostAccountId | '' }): Promise<LlmModel[]> {
  if (provider === 'local_gateway') {
    if (!opts?.gateway) return [];
    return listLocalGatewayModels(opts.gateway);
  }
  if (provider === 'host_account') {
    if (!opts?.hostAccountId) return [];
    return listHostAccountModels(opts.hostAccountId);
  }
  return (await cachedJson(`llm:v4:${provider}`, 12 * 3600 * 1000, () => fetchLlmModels(provider, opts?.apiKey)))!;
}

async function fetchLlmModels(provider: LlmProviderId, apiKey?: string): Promise<LlmModel[]> {
  if (provider === 'nvidia') {
    const res = await providerFetch(ENDPOINTS.nvidia.models, {
      method: 'GET',
      headers: apiKey ? nvidiaHeaders(apiKey) : undefined,
    });
    if (!res.ok) throw new HttpError(res.status, `NVIDIA NIM error ${res.status}`, undefined);
    const body = (await res.json()) as { data?: unknown[] };
    return parseNvidiaModels(body.data ?? []);
  }
  const res = await requestJson<{ data: Loose[] }>(ENDPOINTS[provider].models);
  const out: LlmModel[] = [];
  for (const m of res.data ?? []) {
    const id = String(m.id ?? '');
    if (!id) continue;
    let tools = false;
    let vision: boolean | undefined;
    let reasoning: boolean | undefined;
    let videoInput: boolean | undefined;
    let audioInput: boolean | undefined;
    let inputPrice: number | undefined;
    let outputPrice: number | undefined;
    const pricing = (m.pricing ?? {}) as Loose;
    if (provider === 'openrouter') {
      tools = Array.isArray(m.supported_parameters) && (m.supported_parameters as string[]).includes('tools');
      const mods = (m.architecture as Loose | undefined)?.input_modalities as string[] | undefined;
      vision = mods?.includes('image');
      videoInput = mods?.includes('video');
      audioInput = mods?.includes('audio');
      reasoning = Array.isArray(m.supported_parameters) ? (m.supported_parameters as string[]).includes('reasoning') : undefined;
      inputPrice = perMillion(pricing.prompt, 'token');
      outputPrice = perMillion(pricing.completion, 'token');
    } else if (provider === 'nanogpt') {
      tools = Boolean((m.capabilities as Loose | undefined)?.tool_calling);
      const caps = m.capabilities as Loose | undefined;
      vision = caps?.vision as boolean | undefined;
      reasoning = caps?.reasoning as boolean | undefined;
      videoInput = caps?.video_input as boolean | undefined;
      audioInput = caps?.audio_input as boolean | undefined;
      inputPrice = perMillion(pricing.prompt, 'million');
      outputPrice = perMillion(pricing.completion, 'million');
    } else {
      tools = Array.isArray(m.supported_features) && (m.supported_features as string[]).includes('tools');
      const mods = m.input_modalities as string[] | undefined;
      vision = mods?.includes('image');
      videoInput = mods?.includes('video');
      audioInput = mods?.includes('audio');
      inputPrice = perMillion(pricing.prompt, 'token');
      outputPrice = perMillion(pricing.completion, 'token');
    }
    const outMods = (m.output_modalities ?? (m.architecture as Loose | undefined)?.output_modalities) as string[] | undefined;
    if (outMods && !outMods.includes('text')) continue;
    out.push({
      id,
      name: String(m.name ?? id).replace(/^[^:]+:\s*/, ''),
      tools,
      vision,
      ...(reasoning !== undefined ? { reasoning } : {}),
      ...(videoInput !== undefined ? { videoInput } : {}),
      ...(audioInput !== undefined ? { audioInput } : {}),
      ...(typeof m.description === 'string' && m.description.trim() ? { description: m.description.trim().slice(0, 240) } : {}),
      contextLength: typeof m.context_length === 'number' ? m.context_length : undefined,
      inputPrice,
      outputPrice,
    });
  }
  if (provider === 'openrouter' && !out.some((m) => m.id === OPENROUTER_FREE_ROUTER)) {
    out.unshift({
      id: OPENROUTER_FREE_ROUTER,
      name: 'Free Models Router',
      tools: true,
      vision: true,
      description: 'Automatically routes only across free OpenRouter models without falling back to paid models.',
      inputPrice: 0,
      outputPrice: 0,
    });
  }
  return out;
}

export const capable = (m: LlmModel) => m.tools && m.vision !== false;

export type LlmCapability = 'vision' | 'reasoning' | 'videoInput' | 'audioInput';
export type LlmSort = 'recommended' | 'price' | 'context' | 'name';

/** Id prefixes (the part before "/") that name a maker, and the label shown for it. */
const MAKER_PREFIX: Record<string, string> = {
  anthropic: 'Anthropic', openai: 'OpenAI', google: 'Google', 'meta-llama': 'Meta', meta: 'Meta', mistralai: 'Mistral', mistral: 'Mistral',
  deepseek: 'DeepSeek', 'deepseek-ai': 'DeepSeek', qwen: 'Qwen', alibaba: 'Qwen', 'z-ai': 'Z.ai (GLM)', zai: 'Z.ai (GLM)', 'zai-org': 'Z.ai (GLM)', thudm: 'Z.ai (GLM)',
  moonshotai: 'Moonshot (Kimi)', moonshot: 'Moonshot (Kimi)', minimax: 'MiniMax', 'x-ai': 'xAI', xai: 'xAI', cohere: 'Cohere', nvidia: 'NVIDIA',
  microsoft: 'Microsoft', amazon: 'Amazon', perplexity: 'Perplexity', ai21: 'AI21', xiaomi: 'Xiaomi', baidu: 'Baidu', tencent: 'Tencent', bytedance: 'ByteDance', 'bytedance-seed': 'ByteDance', stepfun: 'StepFun', 'stepfun-ai': 'StepFun',
};
/** Prefixes that are routers or tiers, not makers. */
const MAKER_JUNK = new Set(['auto', 'free', 'openrouter', 'nanogpt', 'atlas', 'atlascloud', 'router', 'models', 'default', 'other']);
const MAKER_TEXT: Array<[RegExp, string]> = [
  [/claude|anthropic/, 'Anthropic'], [/deepseek/, 'DeepSeek'], [/\bglm\b|zhipu|z-ai/, 'Z.ai (GLM)'], [/kimi|moonshot/, 'Moonshot (Kimi)'], [/minimax/, 'MiniMax'],
  [/\bgpt\b|gpt-|openai|\bo[134]\b|\bo[134]-/, 'OpenAI'], [/gemini|gemma|google/, 'Google'], [/llama|meta-/, 'Meta'], [/mistral|mixtral|codestral|ministral|magistral/, 'Mistral'],
  [/qwen|qwq/, 'Qwen'], [/grok|\bxai\b/, 'xAI'], [/cohere|command-?[ra]|\bcommand\b/, 'Cohere'], [/nemotron|nvidia/, 'NVIDIA'], [/\bphi-?\d|microsoft/, 'Microsoft'],
  [/\bnova\b|amazon/, 'Amazon'], [/sonar|perplexity/, 'Perplexity'], [/jamba|ai21/, 'AI21'], [/mimo|xiaomi/, 'Xiaomi'], [/ernie|baidu/, 'Baidu'], [/hunyuan|tencent/, 'Tencent'], [/doubao|seed-|bytedance/, 'ByteDance'], [/step-|stepfun/, 'StepFun'],
];

/** The maker of an agent model, from the id prefix ("z-ai/…") and then the name. Routers and unknown names are "Other". */
export function llmMaker(id: string, name = ''): string {
  const slash = id.indexOf('/');
  const prefix = (slash > 0 ? id.slice(0, slash) : '').toLowerCase();
  if (MAKER_PREFIX[prefix]) return MAKER_PREFIX[prefix];
  const text = `${id.slice(slash + 1)} ${name}`.toLowerCase();
  for (const [re, label] of MAKER_TEXT) if (re.test(text)) return label;
  if (prefix && !MAKER_JUNK.has(prefix) && /^[a-z][a-z0-9.-]{1,}$/.test(prefix)) return prefix[0].toUpperCase() + prefix.slice(1);
  return 'Other';
}

/** Makers present in a list, A–Z with "Other" last, each with its model count. */
export function llmMakers(models: LlmModel[]): Array<[string, number]> {
  const n = new Map<string, number>();
  for (const m of models) n.set(llmMaker(m.id, m.name), (n.get(llmMaker(m.id, m.name)) ?? 0) + 1);
  return [...n.entries()].sort(([a], [b]) => (a === 'Other' ? 1 : b === 'Other' ? -1 : a.localeCompare(b)));
}

/**
 * The agent model list: every checked capability confirmed by the catalog, an optional maker, words in the name,
 * id or description; sorted by price (input + output, unpriced last), context (largest first) or name.
 * 'recommended' keeps the given order. Models without tool calling are never dropped (the agent needs tools,
 * so the rows say "no tools"): they go after the rest, in the same order.
 */
export function filterLlm(models: LlmModel[], opts: { caps?: LlmCapability[]; q?: string; sort?: LlmSort; maker?: string } = {}): LlmModel[] {
  const words = (opts.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const out = models.filter((m) => (!opts.maker || llmMaker(m.id, m.name) === opts.maker) && (opts.caps ?? []).every((c) => m[c] === true) && words.every((w) => `${m.id} ${m.name} ${m.description ?? ''}`.toLowerCase().includes(w)));
  const cost = (m: LlmModel) => (m.inputPrice ?? Infinity) + (m.outputPrice ?? Infinity);
  if (opts.sort === 'price') out.sort((a, b) => cost(a) - cost(b));
  else if (opts.sort === 'context') out.sort((a, b) => (b.contextLength ?? 0) - (a.contextLength ?? 0));
  else if (opts.sort === 'name') out.sort((a, b) => a.name.localeCompare(b.name));
  return [...out.filter((m) => m.tools), ...out.filter((m) => !m.tools)];
}

/** "128K", "1M": a context window in tokens. */
export function contextLabel(n?: number): string {
  if (!n) return '';
  return n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1e3)}K`;
}

/** Priority lists by tier; the model picker shows these first. */
export const LLM_TIERS: Record<AgentTier, string[]> = { normal: NORMAL_LLM, top: TOP_LLM };

/** Cheapest by input + output price per million tokens; unpriced models last. */
function cheapest(models: LlmModel[]): LlmModel | undefined {
  const cost = (m: LlmModel) => (m.inputPrice ?? Infinity) + (m.outputPrice ?? Infinity);
  return [...models].sort((a, b) => cost(a) - cost(b))[0];
}

/**
 * Default agent model: the tier's priority list (top falls back to normal), then the cheapest model with tool
 * calling and confirmed image input. Never a model that cannot see images: that one the user must accept
 * (see limitedLlmFallback).
 */
export function pickDefaultLlm(models: LlmModel[], tier: AgentTier = 'normal'): string | undefined {
  const order = tier === 'top' ? [...TOP_LLM, ...NORMAL_LLM] : NORMAL_LLM;
  for (const id of order) if (models.some((m) => m.id === id && capable(m))) return id;
  return cheapest(models.filter((m) => m.tools && m.vision === true))?.id;
}

/** When no model has tools and vision: the cheapest with tools whose vision is unknown, else none, for the user to accept or not. */
export function limitedLlmFallback(models: LlmModel[]): LlmModel | undefined {
  if (pickDefaultLlm(models)) return undefined;
  return cheapest(models.filter((m) => m.tools && m.vision === undefined)) ?? cheapest(models.filter((m) => m.tools && m.vision === false));
}

/** Silence after which an agent call counts as stalled (no headers yet, or no chunk while streaming). */
export const STALL_MS = 120_000;

/** True for Anthropic models accessed directly or through a router (e.g. OpenRouter `anthropic/claude-...`). */
export function isAnthropicModel(model: string): boolean {
  const m = model.toLowerCase();
  return m.includes('anthropic/') || m.includes('claude');
}

/** Reads cached input token count across OpenAI/OpenRouter, Anthropic, and Responses usage shapes. */
function readCachedTokens(u: Loose): number | undefined {
  const promptDetails = u.prompt_tokens_details as Loose | undefined;
  const inputDetails = u.input_tokens_details as Loose | undefined;
  for (const v of [promptDetails?.cached_tokens, u.cache_read_input_tokens, inputDetails?.cached_tokens]) {
    if (typeof v === 'number') return v;
  }
  return undefined;
}

/** Marks the last user message as a cache breakpoint; a string content becomes one text block. Never mutates its input. */
function withLastUserBreakpoint(messages: LlmMessage[]): LlmMessage[] {
  const i = messages.map((m) => m.role).lastIndexOf('user');
  if (i < 0) return messages;
  const m = messages[i];
  const mark = { type: 'ephemeral' as const };
  let content: unknown = m.content;
  if (typeof content === 'string') {
    if (!content) return messages;
    content = [{ type: 'text', text: content, cache_control: mark }];
  } else if (Array.isArray(content) && content.length) {
    content = [...content.slice(0, -1), { ...(content[content.length - 1] as object), cache_control: mark }];
  } else return messages;
  const out = messages.slice();
  out[i] = { ...m, content } as LlmMessage;
  return out;
}

/** Only OpenRouter reads `reasoning_details` back, and only those of the current turn (after the last user message); older ones add input tokens for nothing. */
function withoutDetails(messages: LlmMessage[], provider: LlmProviderId): LlmMessage[] {
  const lastUser = provider === 'openrouter' ? messages.map((m) => m.role).lastIndexOf('user') : messages.length;
  return messages.map((m, i) => {
    if (!m.reasoning_details || (provider === 'openrouter' && i > lastUser)) return m;
    const { reasoning_details: _drop, ...rest } = m;
    return rest;
  });
}

/** Stream a chat completion, reporting text deltas. */
export async function chat(opts: {
  provider: LlmProviderId;
  apiKey: string;
  model: string;
  system: string;
  messages: LlmMessage[];
  tools: ToolSpec[];
  effort?: ReasoningEffort;
  /** Ask the provider to stream the model's reasoning instead of hiding it (it thinks the same either way). */
  showReasoning?: boolean;
  /** When true on OpenRouter, block any paid model or silent fallback to a paid model. */
  openrouterFreeOnly?: boolean;
  /** Active local gateway config when provider === 'local_gateway'. */
  localGateway?: LocalGatewayConfig | null;
  /** Active host subscription account id when provider === 'host_account'. */
  hostAccountId?: HostAccountId | '';
  signal: AbortSignal;
  onText?: (delta: string, full: string) => void;
  /** Reasoning fragments, when the provider streams them. */
  onReasoning?: (delta: string, full: string) => void;
  /** Called once, when the first tool-call fragment arrives (the plan is being written). */
  onToolCall?: () => void;
  /** Told when the provider refused the reasoning settings and the answer runs without them. */
  onNotice?: (text: string) => void;
}): Promise<ChatResult> {
  assertNoPaidFallback({
    provider: opts.provider,
    requestedModel: opts.model,
    openrouterFreeOnly: opts.openrouterFreeOnly,
  });
  const anthropic = isAnthropicModel(opts.model);
  const systemMessage = anthropic && opts.system
    ? { role: 'system' as const, content: [{ type: 'text' as const, text: opts.system, cache_control: { type: 'ephemeral' as const } }] }
    : { role: 'system' as const, content: opts.system };
  // Anthropic caches tools, then system, then messages, up to each breakpoint: the system breakpoint covers the tools,
  // and the one on the last user message covers the history, which every call of the tool loop resends.
  const tools = opts.tools.length ? opts.tools : undefined;
  const history = withoutDetails(opts.messages, opts.provider);
  const body: Record<string, unknown> = {
    model: opts.model,
    messages: [systemMessage, ...(anthropic ? withLastUserBreakpoint(history) : history)],
    // A call without tools (the plan card's prompt rewrite) sends none: some providers reject an empty list.
    ...(tools ? { tools, tool_choice: 'auto' } : {}),
    stream: true,
    max_tokens: 16000,
  };
  if (opts.provider === 'openrouter') {
    body.usage = { include: true };
    if (opts.model.endsWith(':free')) body.provider = { allow_fallbacks: false };
  }
  if (opts.provider !== 'openrouter' && opts.provider !== 'local_gateway' && opts.provider !== 'host_account') body.stream_options = { include_usage: true };
  const reasoning = reasoningBody(opts.provider, opts.effort, opts.showReasoning === true);

  // A provider that goes silent (no headers, or no chunk mid-stream) would hang the turn forever: after STALL_MS of
  // silence the call ends as a network error, which the agent offers to Retry.
  const watch = new AbortController();
  let stalled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      stalled = true;
      watch.abort();
    }, STALL_MS);
  };
  const onAbort = () => watch.abort();
  opts.signal.addEventListener('abort', onAbort);
  arm();
  try {
    return await stream();
  } catch (err) {
    if (stalled && !opts.signal.aborted) throw new NetworkError(`no response for ${STALL_MS / 1000} s (the provider stalled)`);
    throw err;
  } finally {
    clearTimeout(timer);
    opts.signal.removeEventListener('abort', onAbort);
  }

  async function stream(): Promise<ChatResult> {
  const t0 = Date.now();
  const send = async (withReasoning: boolean): Promise<Response> => {
    const payload = withReasoning ? { ...body, ...reasoning } : body;
    try {
      if (opts.provider === 'local_gateway') {
        if (!opts.localGateway) throw new NetworkError('No active local gateway configured.');
        return await chatLocalGateway(opts.localGateway, payload, watch.signal);
      }
      if (opts.provider === 'host_account') {
        if (!opts.hostAccountId) throw new NetworkError('No local subscription account selected.');
        return await chatHostAccount(opts.hostAccountId, { model: opts.model, system: opts.system, messages: history, tools: opts.tools }, watch.signal);
      }
      return await providerFetch(ENDPOINTS[opts.provider].chat, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers(opts.provider, opts.apiKey) },
        body: JSON.stringify(payload),
        signal: watch.signal,
      });
    } catch (err) {
      if (err instanceof AbortedError || ((opts.signal.aborted || stalled) && isAbort(err))) throw new AbortedError();
      if (err instanceof NetworkError) throw err;
      throw formatProviderNetworkError(LLM_LABELS[opts.provider], err);
    }
  };
  const failure = async (r: Response) => {
    const text = await r.text().catch(() => '');
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      /* raw text */
    }
    return withHttpErrorDetail(new HttpError(r.status, extractErrorMessage(parsed, `${LLM_LABELS[opts.provider]} error ${r.status}`), parsed));
  };
  let res = await send(Object.keys(reasoning).length > 0);
  if (!res.ok && res.status === 400 && Object.keys(reasoning).length) {
    // A model that refuses the reasoning fields still answers without them (one retry, same request otherwise).
    const err = await failure(res);
    if (!/reason|effort|think/i.test(err.message)) throw err;
    opts.onNotice?.(`${LLM_LABELS[opts.provider]} refused the reasoning setting (${err.message}); this answer runs without it.`);
    res = await send(false);
  }
  if (!res.ok || !res.body) throw await failure(res);
  const ttfbMs = Date.now() - t0;
  let reasoningMs: number | undefined;
  let outputMs: number | undefined;
  let toolMs: number | undefined;
  let thought = '';

  let text = '';
  let toolCallSeen = false;
  let finishReason: string | null = null;
  let usage: ChatResult['usage'];
  const calls = new Map<number, { id: string; name: string; arguments: string }>();
  const details: unknown[] = [];
  for await (const payload of readSse(res.body, watch.signal)) {
    arm();
    if (payload === '[DONE]') break;
    let chunk: Loose;
    try {
      chunk = JSON.parse(payload) as Loose;
    } catch {
      continue;
    }
    if (chunk.error) {
      const errMsg = extractErrorMessage(chunk, 'Model error');
      if (opts.provider === 'host_account' && opts.hostAccountId) setHostAccountHealth(opts.hostAccountId, 'error', errMsg);
      throw withHttpErrorDetail(new HttpError(500, errMsg, chunk));
    }
    if (opts.provider === 'openrouter' && typeof chunk.model === 'string') {
      assertNoPaidFallback({
        provider: opts.provider,
        requestedModel: opts.model,
        actualModel: chunk.model,
        openrouterFreeOnly: opts.openrouterFreeOnly,
      });
    }
    const u = chunk.usage as Loose | undefined;
    if (u && (typeof u.cost === 'number' || (typeof u.prompt_tokens === 'number' && typeof u.completion_tokens === 'number'))) {
      const out = u.completion_tokens_details as Loose | undefined;
      usage = {
        inputTokens: Number(u.prompt_tokens ?? 0),
        outputTokens: Number(u.completion_tokens ?? 0),
        costUsd: typeof u.cost === 'number' ? u.cost : undefined,
        reasoningTokens: typeof out?.reasoning_tokens === 'number' ? out.reasoning_tokens : undefined,
        cachedTokens: readCachedTokens(u),
      };
    }
    const choice = (chunk.choices as Loose[] | undefined)?.[0];
    if (!choice) continue;
    if (choice.finish_reason) finishReason = String(choice.finish_reason);
    const delta = (choice.delta ?? {}) as Loose;
    const r = typeof delta.reasoning === 'string' ? delta.reasoning : typeof delta.reasoning_content === 'string' ? delta.reasoning_content : '';
    if (r) {
      reasoningMs ??= Date.now() - t0;
      thought += r;
      opts.onReasoning?.(r, thought);
    }
    if (typeof delta.content === 'string' && delta.content) {
      outputMs ??= Date.now() - t0;
      text += delta.content;
      opts.onText?.(delta.content, text);
    }
    if (Array.isArray(delta.reasoning_details)) details.push(...delta.reasoning_details);
    const tcs = delta.tool_calls as Array<Loose> | undefined;
    if (tcs?.length && !toolCallSeen) {
      outputMs ??= Date.now() - t0;
      toolMs = Date.now() - t0;
      toolCallSeen = true;
      opts.onToolCall?.();
    }
    for (const tc of tcs ?? []) {
      const idx = typeof tc.index === 'number' ? tc.index : calls.size;
      const fn = (tc.function ?? {}) as Loose;
      const cur = calls.get(idx) ?? { id: '', name: '', arguments: '' };
      if (typeof tc.id === 'string' && tc.id) cur.id = tc.id;
      if (typeof fn.name === 'string' && fn.name) cur.name = fn.name;
      if (typeof fn.arguments === 'string') cur.arguments += fn.arguments;
      calls.set(idx, cur);
    }
  }
  const toolCalls = [...calls.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([i, c]) => ({ ...c, id: c.id || `call_${Date.now().toString(36)}_${i}` }))
    .filter((c) => c.name);
  return {
    text,
    ...(details.length ? { reasoningDetails: details } : {}),
    toolCalls,
    finishReason,
    usage,
    timing: { ttfbMs, reasoningMs, outputMs, toolMs, totalMs: Date.now() - t0 },
  };
  }
}
