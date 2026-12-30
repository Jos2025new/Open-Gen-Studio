import {
  activeLocalGateway,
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

/** Resolves the currently active connection by `agent.connectionId`, failing closed if an explicit id is missing. */
export function activeConnection(
  settings: ProviderConnectionsSettingsView,
  hostAccounts?: readonly HostAccountSlot[],
): ProviderConnection | undefined {
  if (settings.agent.provider === 'offline') return undefined;
  const conns = resolveProviderConnections(settings, hostAccounts);
  const explicitId = settings.agent.connectionId?.trim();
  if (explicitId) {
    return conns.find((c) => c.id === explicitId);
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

export interface TurnRoutingChoice {
  provider: LlmProviderId;
  model: string;
  connectionId?: string;
  /** False when the turn comes from a custom profile or node override rather than `settings.agent`. */
  inheritsGlobalAgent?: boolean;
}

export interface TurnRoutingSnapshot {
  provider: LlmProviderId;
  model: string;
  connectionId?: string;
  freeOnly: boolean;
  hostAccountId?: HostAccountId;
  localGateway?: LocalGatewayConfig;
  error?: string;
}

/**
 * Captures an immutable fail-closed routing snapshot at turn start.
 * Rejects missing explicit `connectionId` and ambiguous multi-connection states with `error` instead of falling back.
 */
export function resolveTurnRoutingSnapshot(
  settings: ProviderConnectionsSettingsView,
  choice: TurnRoutingChoice,
  hostAccounts?: readonly HostAccountSlot[],
): TurnRoutingSnapshot {
  const conns = resolveProviderConnections(settings, hostAccounts);
  const inheritedConnId = choice.inheritsGlobalAgent !== false && settings.agent.provider === choice.provider
    ? settings.agent.connectionId?.trim() || undefined
    : undefined;
  const explicitConnId = choice.connectionId?.trim() || inheritedConnId;

  const modelHostId = choice.provider === 'host_account' && choice.model.startsWith('host:')
    ? (choice.model.slice(5).split('/')[0]?.trim() || undefined)
    : undefined;

  let conn: ProviderConnection | undefined;
  if (explicitConnId) {
    const found = conns.find((c) => c.id === explicitConnId);
    if (!found) {
      return {
        provider: choice.provider,
        model: choice.model,
        connectionId: explicitConnId,
        freeOnly: false,
        error: `Connection "${explicitConnId}" is not available. Select an active connection before retrying.`,
      };
    }
    if (found.provider !== choice.provider) {
      return {
        provider: choice.provider,
        model: choice.model,
        connectionId: explicitConnId,
        freeOnly: false,
        error: `Connection "${explicitConnId}" belongs to ${found.provider}, not ${choice.provider}.`,
      };
    }
    if (modelHostId && found.hostAccountId && found.hostAccountId !== modelHostId) {
      return {
        provider: choice.provider,
        model: choice.model,
        connectionId: explicitConnId,
        freeOnly: false,
        error: `Model "${choice.model}" requires host account "${modelHostId}", not "${found.hostAccountId}".`,
      };
    }
    conn = found;
  } else {
    const matches = conns.filter((c) => c.provider === choice.provider);
    if (modelHostId) {
      const hostMatch = matches.find((c) => c.hostAccountId === modelHostId);
      if (hostMatch) {
        conn = hostMatch;
      } else if (matches.length > 0 || settings.activeHostAccountId !== modelHostId) {
        return {
          provider: choice.provider,
          model: choice.model,
          freeOnly: false,
          error: `Host account "${modelHostId}" for model "${choice.model}" is not connected or available.`,
        };
      }
    } else if (matches.length === 1) {
      conn = matches[0];
    } else if (matches.length > 1) {
      if (choice.provider === 'host_account' && settings.activeHostAccountId) {
        conn = matches.find((c) => c.hostAccountId === settings.activeHostAccountId);
      } else if (choice.provider === 'local_gateway' && settings.activeLocalGatewayId) {
        conn = matches.find((c) => c.gatewayId === settings.activeLocalGatewayId);
      }
      if (!conn) {
        return {
          provider: choice.provider,
          model: choice.model,
          freeOnly: false,
          error: `Multiple connections are enabled for ${choice.provider}. Select a specific connection before sending.`,
        };
      }
    }
  }

  const freeOnly = choice.provider === 'openrouter' ? isConnectionFreeOnly(settings, conn) : false;

  if (choice.provider === 'local_gateway') {
    const gw = conn?.gatewayId
      ? (settings.localGateways ?? []).find((g) => g.id === conn.gatewayId && g.enabled && g.baseUrl.trim())
      : activeLocalGateway(settings) ?? undefined;
    if (conn?.gatewayId && !gw) {
      return {
        provider: choice.provider,
        model: choice.model,
        connectionId: conn.id,
        freeOnly: false,
        error: `Local gateway "${conn.gatewayId}" is not available or disabled.`,
      };
    }
    return {
      provider: choice.provider,
      model: choice.model,
      ...(conn ? { connectionId: conn.id } : {}),
      freeOnly: false,
      ...(gw ? { localGateway: { ...gw } } : {}),
    };
  }

  if (choice.provider === 'host_account') {
    const hostAccountId = conn?.hostAccountId ?? (settings.activeHostAccountId || undefined);
    return {
      provider: choice.provider,
      model: choice.model,
      ...(conn ? { connectionId: conn.id } : {}),
      freeOnly: false,
      ...(hostAccountId ? { hostAccountId } : {}),
    };
  }

  return {
    provider: choice.provider,
    model: choice.model,
    ...(conn ? { connectionId: conn.id } : {}),
    freeOnly,
  };
}

/** Resolves the API key or sentinel credential corresponding to an immutable `TurnRoutingSnapshot`. */
export function turnRoutingCredential(
  settings: ProviderConnectionsSettingsView,
  routing: TurnRoutingSnapshot,
): string {
  if (routing.provider === 'local_gateway') {
    return routing.localGateway ? (routing.localGateway.apiKey?.trim() || 'local-gateway') : '';
  }
  if (routing.provider === 'host_account') {
    return routing.hostAccountId ? `host:${routing.hostAccountId}` : '';
  }
  return settings.keys[routing.provider]?.trim() ?? '';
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
