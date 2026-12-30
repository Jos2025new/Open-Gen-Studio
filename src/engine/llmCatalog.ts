import { setCatalog, setSettings, useStore } from '../store/store';
import { activeLocalGateway, type HostAccountId } from './accessTypes';
import {
  activeConnection,
  isConnectionFreeOnly,
  resolveProviderConnections,
  type ProviderConnection,
} from './providerConnections';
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
    const settingsNow = get().settings;
    const agent = settingsNow.agent;
    const freeOnly = isConnectionFreeOnly(settingsNow, activeConnection(settingsNow));
    const blockedPaid = provider === 'openrouter' && freeOnly && agent.model && !isFreeLlmModel('openrouter', { id: agent.model });
    const hostUpgrade = provider === 'host_account' && !agent.modelPinned && models.length > 0 && agent.model === `host:${hostId}` && models[0].id !== agent.model;
    if (agent.provider === provider && (!agent.model || blockedPaid || hostUpgrade || !models.some((m) => m.id === agent.model))) {
      const pick = pickAgentLlm(provider, models, agent.tier, freeOnly);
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
  const settingsNow = get().settings;
  const agent = settingsNow.agent;
  const freeOnly = isConnectionFreeOnly(settingsNow, activeConnection(settingsNow));
  const models = get().catalog.llm[provider];
  const pick = agent.provider === provider && models ? pickAgentLlm(provider, models, agent.tier, freeOnly) : undefined;
  if (pick !== undefined) setSettings((s) => ({ agent: { ...s.agent, model: pick, modelPinned: false } }));
  else if (models && provider === 'openrouter' && freeOnly && agent.model) {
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
  const st = get().settings;
  const conns = resolveProviderConnections(st, getCachedHostAccounts() ?? undefined);
  const match = conns.find((c) => c.provider === 'openrouter' && c.freeOnly)
    ?? conns.find((c) => c.provider === 'openrouter');
  setSettings((prev) => ({
    openrouterFreeOnly: true,
    agent: {
      ...prev.agent,
      provider: 'openrouter',
      connectionId: match?.id ?? 'key:openrouter',
      model: OPENROUTER_FREE_ROUTER,
      modelPinned: false,
    },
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
  const st = get().settings;
  const conns = resolveProviderConnections(st, getCachedHostAccounts() ?? undefined);
  const match = conns.find((c) => c.provider === 'host_account' && c.hostAccountId === id);
  setSettings((s) => ({
    activeHostAccountId: id,
    agent: { ...s.agent, provider: 'host_account', connectionId: match?.id ?? `host:${id}`, model: `host:${id}`, modelPinned: false },
  }));
  void loadLlmCatalog('host_account', { force: true });
}

/** Disconnects the active local subscription account and falls back to offline if it was the active Director. */
export function deactivateHostAccount(): void {
  setSettings((s) => ({
    activeHostAccountId: '',
    ...(s.agent.provider === 'host_account'
      ? { agent: { ...s.agent, provider: 'offline', connectionId: undefined, model: '', modelPinned: false } }
      : {}),
  }));
}

/** Switches the Director agent to offline (local planner) and clears any active host account link. */
export function stopActiveAgent(): void {
  setSettings((s) => {
    const nextAgent = { ...s.agent, provider: 'offline' as const, connectionId: undefined, model: '', modelPinned: false };
    return s.agent.provider === 'host_account'
      ? { activeHostAccountId: '', agent: nextAgent }
      : { agent: nextAgent };
  });
}

/** Switches the Director agent to a key-backed LLM provider (e.g. NVIDIA NIM) and loads its catalog. */
export function activateLlmProvider(provider: LlmProviderId, opts?: { loadCatalog?: boolean }): void {
  const existing = get().catalog.llm[provider];
  const st = get().settings;
  const conns = resolveProviderConnections(st, getCachedHostAccounts() ?? undefined);
  const match = conns.find((c) => c.provider === provider);
  const freeOnly = isConnectionFreeOnly(st, match);
  const pick = existing?.length ? pickAgentLlm(provider, existing, st.agent.tier, freeOnly) : undefined;
  setSettings((s) => {
    const nextAgent = { ...s.agent, provider, connectionId: match?.id, model: pick ?? '', modelPinned: false };
    if (provider === 'openrouter' && match) return { openrouterFreeOnly: freeOnly, agent: nextAgent };
    return { agent: nextAgent };
  });
  if (opts?.loadCatalog !== false) void loadLlmCatalog(provider, { force: true });
}

/** Activates a specific parallel ProviderConnection (preserving all other connected providers/policies). */
export function activateConnection(
  conn: ProviderConnection,
  opts?: { loadCatalog?: boolean; modelId?: string },
): void {
  const st = get().settings;
  const freeOnly = isConnectionFreeOnly(st, conn);
  const existing = get().catalog.llm[conn.provider];
  let model = '';
  let modelPinned = false;
  if (opts?.modelId) {
    model = opts.modelId;
    modelPinned = true;
  } else if (conn.provider === 'host_account' && conn.hostAccountId) {
    model = `host:${conn.hostAccountId}`;
  } else if (conn.provider === 'openrouter' && freeOnly) {
    model = (existing?.length ? pickAgentLlm('openrouter', existing, st.agent.tier, true) : undefined) ?? OPENROUTER_FREE_ROUTER;
  } else if (existing?.length) {
    model = pickAgentLlm(conn.provider, existing, st.agent.tier, freeOnly) ?? '';
  }
  setSettings((s) => {
    const nextAgent = {
      ...s.agent,
      provider: conn.provider,
      connectionId: conn.id,
      model,
      modelPinned,
    };
    const patch: Partial<typeof s> = { agent: nextAgent };
    if (conn.provider === 'host_account' && conn.hostAccountId) patch.activeHostAccountId = conn.hostAccountId;
    if (conn.provider === 'local_gateway' && conn.gatewayId) patch.activeLocalGatewayId = conn.gatewayId;
    if (conn.provider === 'openrouter') patch.openrouterFreeOnly = freeOnly;
    return patch;
  });
  if (opts?.loadCatalog !== false) void loadLlmCatalog(conn.provider, { force: true });
}

/** Activates `conn` and pins `modelId` (`connectionId + modelId`) without affecting other connections. */
export function pickConnectionModel(conn: ProviderConnection, modelId: string): void {
  const hasModels = Boolean(get().catalog.llm[conn.provider]?.length);
  activateConnection(conn, { modelId, loadCatalog: !hasModels });
}

/** Adds or updates an explicit ProviderConnection without clearing or deduplicating parallel connections. */
export function addProviderConnection(conn: ProviderConnection): ProviderConnection {
  setSettings((s) => {
    const current = s.providerConnections?.length
      ? s.providerConnections
      : resolveProviderConnections(s, getCachedHostAccounts() ?? undefined);
    const idx = current.findIndex((c) => c.id === conn.id);
    const next = idx >= 0
      ? current.map((c, i) => (i === idx ? conn : c))
      : [...current, conn];
    return { providerConnections: next };
  });
  return conn;
}

/** Updates `freeOnly` for one connection without mutating sibling connections of the same provider. */
export function setConnectionFreeOnly(connId: string, freeOnly: boolean): void {
  const before = get().settings;
  const currentActive = activeConnection(before, getCachedHostAccounts() ?? undefined);
  const isActive = currentActive?.id === connId;
  const hasExplicit = Boolean(before.providerConnections?.some((c) => c.id === connId));
  setSettings((s) => {
    const patch: Partial<typeof s> = {};
    if (s.providerConnections?.length) {
      patch.providerConnections = s.providerConnections.map((c) => (c.id === connId ? { ...c, freeOnly } : c));
    }
    if (isActive || (!hasExplicit && connId === 'key:openrouter')) {
      patch.openrouterFreeOnly = freeOnly;
    }
    return patch;
  });
  const after = get().settings;
  if (freeOnly && after.agent.provider === 'openrouter' && (!hasExplicit || isActive) && after.agent.model && !isFreeLlmModel('openrouter', { id: after.agent.model })) {
    void repickAgentModel();
  }
}
