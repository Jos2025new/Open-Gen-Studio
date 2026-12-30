import { setCatalog, setSettings, useStore } from '../store/store';
import { activeLocalGateway, type HostAccountId } from './accessTypes';
import { fetchHostAccounts, getCachedHostAccounts } from './providers/hostAccount';
import { listLlmModels, pickDefaultLlm, type AgentTier, type LlmModel } from './providers/llm';
import { isFreeLlmModel, OPENROUTER_FREE_ROUTER } from './providers/openrouterFree';
import type { LlmProviderId } from './types';

const get = () => useStore.getState();
const llmInflight = new Map<LlmProviderId, Promise<void>>();
let loadedGwKey = '';
let loadedHostId = '';
const gwKey = () => {
  const g = activeLocalGateway(get().settings);
  return g ? `${g.id}|${g.baseUrl}` : '';
};
const hostKey = () => get().settings.activeHostAccountId || '';

function pickAgentLlm(provider: LlmProviderId, models: LlmModel[], tier: AgentTier, freeOnly?: boolean): string | undefined {
  if (provider === 'openrouter' && freeOnly) {
    const free = models.filter((m) => isFreeLlmModel('openrouter', m));
    return free.find((m) => m.id === OPENROUTER_FREE_ROUTER)?.id ?? pickDefaultLlm(free, tier) ?? free.find((m) => m.tools)?.id;
  }
  const picked = pickDefaultLlm(models, tier);
  if (picked) return picked;
  if (provider === 'local_gateway' || provider === 'nvidia' || provider === 'host_account') {
    return models.find((m) => m.tools)?.id ?? models[0]?.id;
  }
  return undefined;
}

/** All callers can await the same catalog load, including one started by the app at startup. */
export function loadLlmCatalog(provider: LlmProviderId, opts?: { force?: boolean }): Promise<void> {
  const staleGw = provider === 'local_gateway' && loadedGwKey !== gwKey();
  const staleHost = provider === 'host_account' && loadedHostId !== hostKey();
  if (!opts?.force && !staleGw && !staleHost) {
    const existing = llmInflight.get(provider);
    if (existing) return existing;
    if (get().catalog.llmStatus[provider] === 'ready') return Promise.resolve();
  }
  const run = refreshLlmCatalog(provider).finally(() => {
    if (llmInflight.get(provider) === run) llmInflight.delete(provider);
  });
  llmInflight.set(provider, run);
  setCatalog((c) => ({ llmStatus: { ...c.llmStatus, [provider]: 'loading' } }));
  return run;
}

async function refreshLlmCatalog(provider: LlmProviderId): Promise<void> {
  try {
    const settings = get().settings;
    const gw = provider === 'local_gateway' ? activeLocalGateway(settings) : undefined;
    const key = gw ? `${gw.id}|${gw.baseUrl}` : '';
    const hostId = provider === 'host_account' ? (settings.activeHostAccountId || '') : '';
    if (provider === 'host_account' && !getCachedHostAccounts()) {
      await fetchHostAccounts({ preferCache: true }).catch(() => undefined);
    }
    const models = await listLlmModels(provider, {
      gateway: gw,
      apiKey: provider === 'nvidia' ? settings.keys.nvidia : undefined,
      hostAccountId: provider === 'host_account' ? settings.activeHostAccountId : undefined,
    });
    if (provider === 'local_gateway' && key !== gwKey()) return;
    if (provider === 'host_account' && hostId !== hostKey()) return;
    if (provider === 'local_gateway') loadedGwKey = key;
    if (provider === 'host_account') loadedHostId = hostId;
    setCatalog((c) => ({ llm: { ...c.llm, [provider]: models }, llmStatus: { ...c.llmStatus, [provider]: 'ready' } }));
    const { agent, openrouterFreeOnly } = get().settings;
    const blockedPaid = provider === 'openrouter' && openrouterFreeOnly && agent.model && !isFreeLlmModel('openrouter', { id: agent.model });
    const hostUpgrade = provider === 'host_account' && !agent.modelPinned && models.length > 0 && agent.model === `host:${hostId}` && models[0].id !== agent.model;
    if (agent.provider === provider && (!agent.model || blockedPaid || hostUpgrade || !models.some((m) => m.id === agent.model))) {
      const pick = pickAgentLlm(provider, models, agent.tier, openrouterFreeOnly);
      if (pick) setSettings((s) => ({ agent: { ...s.agent, model: pick, modelPinned: false } }));
      else if (blockedPaid) setSettings((s) => ({ agent: { ...s.agent, model: '', modelPinned: false } }));
    }
  } catch {
    setCatalog((c) => ({ llmStatus: { ...c.llmStatus, [provider]: 'error' } }));
  }
}

/** Pick the agent model again after the user changes the engine, tier, or free-only policy. */
export async function repickAgentModel(opts?: { force?: boolean }): Promise<void> {
  const { provider } = get().settings.agent;
  if (provider === 'offline') return;
  await loadLlmCatalog(provider, opts);
  const { agent, openrouterFreeOnly } = get().settings;
  const models = get().catalog.llm[provider];
  const pick = agent.provider === provider && models ? pickAgentLlm(provider, models, agent.tier, openrouterFreeOnly) : undefined;
  if (pick !== undefined) setSettings((s) => ({ agent: { ...s.agent, model: pick, modelPinned: false } }));
  else if (models && provider === 'openrouter' && openrouterFreeOnly && agent.model) {
    setSettings((s) => ({ agent: { ...s.agent, model: '', modelPinned: false } }));
  }
}

/** Pin one director model, or return to the tier's automatic pick. */
export function pickAgentModel(model: string): void {
  setSettings((s) => ({ agent: { ...s.agent, model, modelPinned: true } }));
}

export async function resetAgentModel(): Promise<void> {
  setSettings((s) => ({ agent: { ...s.agent, modelPinned: false } }));
  await repickAgentModel();
}

/** Switches the agent to OpenRouter Free (`openrouter/free`) with free-only protection enabled. */
export function activateOpenRouterFreeAgent(opts?: { loadCatalog?: boolean }): void {
  setSettings((prev) => ({
    openrouterFreeOnly: true,
    agent: { ...prev.agent, provider: 'openrouter', model: OPENROUTER_FREE_ROUTER, modelPinned: false },
  }));
  if (opts?.loadCatalog !== false) void loadLlmCatalog('openrouter', { force: true });
}

/** Auto-activates OpenRouter Free after OAuth when the user started free or has no active LLM yet. */
export function autoActivateOpenRouterAfterOAuth(): boolean {
  const st = get().settings;
  if (st.openrouterFreeOnly || st.agent.provider === 'offline') {
    activateOpenRouterFreeAgent();
    return true;
  }
  void loadLlmCatalog('openrouter', { force: true });
  return false;
}

/** Switches the Director agent to a local subscription account and reloads its live discovered models. */
export function activateHostAccount(id: HostAccountId): void {
  setSettings((s) => ({
    activeHostAccountId: id,
    agent: { ...s.agent, provider: 'host_account', model: `host:${id}`, modelPinned: false },
  }));
  void loadLlmCatalog('host_account', { force: true });
}

/** Disconnects the active local subscription account and falls back to offline if it was the active Director. */
export function deactivateHostAccount(): void {
  setSettings((s) => ({
    activeHostAccountId: '',
    ...(s.agent.provider === 'host_account'
      ? { agent: { ...s.agent, provider: 'offline', model: '', modelPinned: false } }
      : {}),
  }));
}

/** Switches the Director agent to offline (local planner) and clears any active host account link. */
export function stopActiveAgent(): void {
  setSettings((s) => {
    const nextAgent = { ...s.agent, provider: 'offline' as const, model: '', modelPinned: false };
    return s.agent.provider === 'host_account'
      ? { activeHostAccountId: '', agent: nextAgent }
      : { agent: nextAgent };
  });
}

/** Switches the Director agent to a key-backed LLM provider (e.g. NVIDIA NIM) and loads its catalog. */
export function activateLlmProvider(provider: LlmProviderId, opts?: { loadCatalog?: boolean }): void {
  const existing = get().catalog.llm[provider];
  const { agent, openrouterFreeOnly } = get().settings;
  const pick = existing?.length ? pickAgentLlm(provider, existing, agent.tier, openrouterFreeOnly) : undefined;
  setSettings((s) => ({ agent: { ...s.agent, provider, model: pick ?? '', modelPinned: false } }));
  if (opts?.loadCatalog !== false) void loadLlmCatalog(provider, { force: true });
}
