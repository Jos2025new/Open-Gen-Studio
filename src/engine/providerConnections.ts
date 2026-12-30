import {
  WAVE2_ACCOUNT_SLOTS,
  type HostAccountId,
  type HostAccountSlot,
  type LocalGatewayConfig,
} from './accessTypes';
import { PROVIDER_LABELS } from './providers/types';
import type { KeyProviderId, LlmProviderId } from './types';

export type CredentialOrigin = 'subscription' | 'oauth' | 'keyring' | 'env' | 'local';

export interface ProviderConnection {
  id: string;
  provider: LlmProviderId;
  label: string;
  credentialOrigin: CredentialOrigin;
  freeOnly?: boolean;
  hostAccountId?: HostAccountId;
  gatewayId?: string;
}

export const CREDENTIAL_ORIGIN_LABELS: Record<CredentialOrigin, string> = {
  subscription: 'Subscription',
  oauth: 'OAuth',
  keyring: 'API key',
  env: 'Env',
  local: 'Local',
};

export interface ProviderConnectionsSettingsView {
  keys: Record<string, string | undefined>;
  keySources?: Partial<Record<KeyProviderId, 'env' | 'keyring' | 'oauth'>>;
  openrouterFreeOnly?: boolean;
  localGateways?: LocalGatewayConfig[];
  activeLocalGatewayId?: string;
  activeHostAccountId?: HostAccountId | '';
  providerConnections?: ProviderConnection[];
  agent: { provider: LlmProviderId | 'offline'; model: string; connectionId?: string };
}

const KEY_LLM_PROVIDERS = ['openrouter', 'nvidia', 'nanogpt', 'atlas'] as const;
const KEY_CONN_LABELS: Record<(typeof KEY_LLM_PROVIDERS)[number], string> = {
  openrouter: PROVIDER_LABELS.openrouter,
  nvidia: 'NVIDIA NIM',
  nanogpt: PROVIDER_LABELS.nanogpt,
  atlas: PROVIDER_LABELS.atlas,
};

function keyOriginOf(
  provider: (typeof KEY_LLM_PROVIDERS)[number],
  keySources?: Partial<Record<KeyProviderId, 'env' | 'keyring' | 'oauth'>>,
): CredentialOrigin {
  const src = keySources?.[provider];
  if (src === 'env') return 'env';
  if (src === 'oauth') return 'oauth';
  return 'keyring';
}

/**
 * Resolves all active/available LLM connections in parallel without catalog or balance deduplication.
 * Preserves explicit `settings.providerConnections` and remains 100% backward-compatible with legacy settings.
 */
export function resolveProviderConnections(
  settings: ProviderConnectionsSettingsView,
  hostAccounts?: readonly HostAccountSlot[],
): ProviderConnection[] {
  const out: ProviderConnection[] = [...(settings.providerConnections ?? [])];
  const ids = new Set(out.map((c) => c.id));
  const hasExplicitHost = new Set(out.filter((c) => c.provider === 'host_account' && c.hostAccountId).map((c) => c.hostAccountId!));
  const hasExplicitKeyProvider = new Set(
    out.filter((c) => c.provider !== 'host_account' && c.provider !== 'local_gateway').map((c) => c.provider),
  );
  const hasExplicitGateway = new Set(out.filter((c) => c.provider === 'local_gateway' && c.gatewayId).map((c) => c.gatewayId!));

  const slots = hostAccounts?.length ? hostAccounts : WAVE2_ACCOUNT_SLOTS;
  for (const slot of slots) {
    const active = settings.agent.provider === 'host_account' && settings.activeHostAccountId === slot.id;
    const ready = slot.status === 'available' || slot.status === 'connected';
    if (!ready && !active) continue;
    const id = `host:${slot.id}`;
    if (ids.has(id) || hasExplicitHost.has(slot.id)) continue;
    ids.add(id);
    out.push({
      id,
      provider: 'host_account',
      label: slot.label,
      credentialOrigin: 'subscription',
      hostAccountId: slot.id,
    });
  }

  for (const p of KEY_LLM_PROVIDERS) {
    if (!settings.keys[p]?.trim()) continue;
    if (hasExplicitKeyProvider.has(p)) continue;
    const id = `key:${p}`;
    if (ids.has(id)) continue;
    ids.add(id);
    out.push({
      id,
      provider: p,
      label: KEY_CONN_LABELS[p],
      credentialOrigin: keyOriginOf(p, settings.keySources),
      ...(p === 'openrouter' && settings.openrouterFreeOnly !== undefined ? { freeOnly: Boolean(settings.openrouterFreeOnly) } : {}),
    });
  }

  for (const gw of settings.localGateways ?? []) {
    if (!gw.enabled || !gw.baseUrl.trim()) continue;
    const id = `gw:${gw.id}`;
    if (ids.has(id) || hasExplicitGateway.has(gw.id)) continue;
    ids.add(id);
    out.push({
      id,
      provider: 'local_gateway',
      label: gw.name,
      credentialOrigin: 'local',
      gatewayId: gw.id,
    });
  }

  return out;
}

/** Resolves the currently active connection by `agent.connectionId`, falling back to legacy provider/host/gateway fields. */
export function activeConnection(
  settings: ProviderConnectionsSettingsView,
  hostAccounts?: readonly HostAccountSlot[],
): ProviderConnection | undefined {
  if (settings.agent.provider === 'offline') return undefined;
  const conns = resolveProviderConnections(settings, hostAccounts);
  if (settings.agent.connectionId) {
    const byId = conns.find((c) => c.id === settings.agent.connectionId);
    if (byId) return byId;
  }
  if (settings.agent.provider === 'host_account' && settings.activeHostAccountId) {
    return conns.find((c) => c.provider === 'host_account' && c.hostAccountId === settings.activeHostAccountId);
  }
  if (settings.agent.provider === 'local_gateway') {
    return (
      (settings.activeLocalGatewayId && conns.find((c) => c.provider === 'local_gateway' && c.gatewayId === settings.activeLocalGatewayId))
      || conns.find((c) => c.provider === 'local_gateway')
    );
  }
  return conns.find((c) => c.provider === settings.agent.provider);
}

/** Returns whether free-only filtering is active for `conn` (falling back to global `openrouterFreeOnly` for legacy state). */
export function isConnectionFreeOnly(
  settings: Pick<ProviderConnectionsSettingsView, 'openrouterFreeOnly'>,
  conn?: Pick<ProviderConnection, 'provider' | 'freeOnly'>,
): boolean {
  if (!conn) return Boolean(settings.openrouterFreeOnly);
  if (typeof conn.freeOnly === 'boolean') return conn.freeOnly;
  return conn.provider === 'openrouter' ? Boolean(settings.openrouterFreeOnly) : false;
}

/** Formats `"Model · Provider · Origin"` provenance label for header/composer summaries. */
export function formatConnectionProvenance(
  modelName: string,
  conn?: Pick<ProviderConnection, 'provider' | 'label' | 'credentialOrigin'>,
): string {
  if (!conn) return modelName;
  const origin = CREDENTIAL_ORIGIN_LABELS[conn.credentialOrigin];
  return `${modelName} · ${conn.label} · ${origin}`;
}
