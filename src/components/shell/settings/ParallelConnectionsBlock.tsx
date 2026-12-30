import { useEffect, useState } from 'react';
import { Bot, ExternalLink, Eye, EyeOff } from '../../ui/icons';
import { activeLocalGateway, WAVE2_ACCOUNT_SLOTS } from '../../../engine/accessTypes';
import { loadCatalogs, loadLlmCatalog } from '../../../engine/catalog';
import { activateConnection, activateLlmProvider, activateOpenRouterFreeAgent, setConnectionFreeOnly, stopActiveAgent } from '../../../engine/llmCatalog';
import {
  CREDENTIAL_ORIGIN_LABELS,
  isConnectionFreeOnly,
  type CredentialOrigin,
  type ProviderConnection,
  type ProviderConnectionsSettingsView,
} from '../../../engine/providerConnections';
import { saveKey } from '../../../engine/providerKeys';
import { NVIDIA_KEYS_URL } from '../../../engine/providers/nvidia';
import { isFreeLlmModel } from '../../../engine/providers/openrouterFree';
import { PROVIDER_SITES } from '../../../engine/providers/registry';
import { PROVIDER_LABELS } from '../../../engine/providers/types';
import type { KeyProviderId, RemoteProviderId } from '../../../engine/types';
import type { Settings } from '../../../store/storeTypes';
import { setCatalog, toast, useStore } from '../../../store/store';
import { AccessBadge } from '../../ui/AccessBadge';
import { AccessBrandIcon } from '../../ui/AccessBrandIcon';
import { Button, Toggle } from '../../ui/primitives';
import { SetGroup } from './SettingsRows';

export function providerMeta(id: KeyProviderId) {
  if (id === 'nvidia') {
    return {
      label: 'NVIDIA NIM (Dev credits)',
      keysUrl: NVIDIA_KEYS_URL,
      tip: 'Free developer credits on build.nvidia.com',
      accessKind: 'free' as const,
    };
  }
  return {
    label: PROVIDER_LABELS[id],
    keysUrl: PROVIDER_SITES[id].keys,
    tip: 'Get an API key',
    accessKind: 'api' as const,
  };
}

export function refreshCatalogsForProviders(providers: KeyProviderId[], opts: { connected: boolean; preferRemote: boolean }) {
  const remoteIds = providers.filter((p): p is RemoteProviderId => p !== 'nvidia');
  if (remoteIds.length > 0) {
    setCatalog((c) => ({
      schemas: Object.fromEntries(
        Object.entries(c.schemas).filter(([ref]) => !remoteIds.some((id) => ref.startsWith(`${id}::`))),
      ),
    }));
    void loadCatalogs({ force: true, preferRemote: opts.preferRemote });
  }
  if (!opts.connected) return;
  for (const id of providers) {
    if (id === 'nvidia' || id === 'openrouter' || id === 'nanogpt' || id === 'atlas') {
      void loadLlmCatalog(id);
    }
  }
}

export function activateProviderById(id: KeyProviderId, loadCatalog = true) {
  if (id === 'fal') return;
  const openrouterFreeOnly = Boolean(useStore.getState().settings.openrouterFreeOnly);
  if (id === 'openrouter' && openrouterFreeOnly) {
    activateOpenRouterFreeAgent({ loadCatalog });
    toast('OpenRouter Free is active for your agent', 'success');
  } else {
    activateLlmProvider(id, { loadCatalog });
    toast(`${providerMeta(id).label.replace(' (Dev credits)', '')} is active for your agent`, 'success');
  }
}

/** Shared API key input with visibility toggle, save-on-Enter/blur, auto-activation from offline, and error line. */
export function ProviderKeyInput({
  id,
  autoFocus = false,
  showExternalLink = false,
  onSaved,
}: {
  id: KeyProviderId;
  autoFocus?: boolean;
  showExternalLink?: boolean;
  onSaved?: (savedValue: string) => void;
}) {
  const saved = useStore((s) => s.settings.keys[id] ?? '');
  const agentProvider = useStore((s) => s.settings.agent.provider);
  const status = useStore((s) => (id === 'nvidia' ? s.catalog.llmStatus.nvidia : s.catalog.status[id]));
  const error = useStore((s) => (id === 'nvidia' ? undefined : s.catalog.errors[id]));
  const [value, setValue] = useState(saved);
  const [show, setShow] = useState(false);
  useEffect(() => setValue(saved), [saved]);

  const meta = providerMeta(id);
  const isAgentLlm = id !== 'fal';

  const commit = async () => {
    const v = value.trim();
    if (v === saved) return;
    const wasConnected = Boolean(saved);
    const shouldActivate = Boolean(v) && isAgentLlm && (!wasConnected || agentProvider === 'offline');
    await saveKey(id, v);
    refreshCatalogsForProviders([id], { connected: Boolean(v), preferRemote: Boolean(v) && !wasConnected });
    onSaved?.(v);
    if (shouldActivate) {
      activateProviderById(id, false);
      return;
    }
    if (!v && isAgentLlm && useStore.getState().settings.agent.provider === id) {
      stopActiveAgent();
    }
    const label = id === 'nvidia' ? 'NVIDIA NIM' : PROVIDER_LABELS[id];
    toast(v ? `${label} key saved` : `${label} disconnected`, 'success');
  };

  return (
    <>
      <div className="key-input">
        <input
          type={show ? 'text' : 'password'}
          value={value}
          placeholder="Paste API key"
          spellCheck={false}
          autoComplete="off"
          autoFocus={autoFocus}
          onChange={(e) => setValue(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
          aria-label={`${meta.label} API key`}
        />
        <button type="button" aria-label={show ? 'Hide key' : 'Show key'} onClick={() => setShow((v) => !v)}>
          {show ? <EyeOff size={14} /> : <Eye size={14} />}
        </button>
        {showExternalLink ? (
          <a className="prov-link" href={meta.keysUrl} target="_blank" rel="noreferrer" data-tip={meta.tip} aria-label={`${meta.label} keys page`}>
            <ExternalLink size={13} />
          </a>
        ) : null}
      </div>
      {saved && status === 'error' ? <div className="prov-error">{error || 'Could not load model catalog.'}</div> : null}
    </>
  );
}

export function OriginBadge({ origin }: { origin: CredentialOrigin }) {
  return (
    <span className="acc-origin" data-origin={origin}>
      {CREDENTIAL_ORIGIN_LABELS[origin]}
    </span>
  );
}

/** Active agent summary card shown at the top of Settings -> Models & Access. */
export function ActiveAgentCard({
  settings,
  activeConn,
}: {
  settings: Settings;
  activeConn?: ProviderConnection;
}) {
  const p = settings.agent.provider;
  if (p === 'offline') return null;

  const isOrFreeActive = p === 'openrouter' && isFreeLlmModel('openrouter', { id: settings.agent.model });
  let brand: 'antigravity' | 'codex' | 'claude' | 'local' | 'openrouter' | 'nvidia' = 'openrouter';
  let title = '';
  let detail = '';
  let origin = activeConn?.credentialOrigin;

  if (p === 'host_account') {
    const slot = WAVE2_ACCOUNT_SLOTS.find((s) => s.id === settings.activeHostAccountId);
    const subModel = settings.agent.model?.includes('/') ? settings.agent.model.split('/')[1] : '';
    brand = (slot?.id ?? 'antigravity') as 'antigravity' | 'codex' | 'claude';
    title = slot?.label ?? 'Local account';
    detail = subModel ? `${subModel} · Full agent with tools and images` : 'Full agent with tools and images';
    origin = origin ?? 'subscription';
  } else if (p === 'local_gateway') {
    const gw = activeLocalGateway(settings);
    brand = 'local';
    title = gw?.name ?? 'Local service';
    detail = settings.agent.model || 'Local OpenAI-compatible gateway';
    origin = origin ?? 'local';
  } else if (p === 'openrouter') {
    brand = 'openrouter';
    title = activeConn?.label ?? (isOrFreeActive ? 'OpenRouter Free' : 'OpenRouter');
    detail = settings.agent.model || 'OpenRouter agent';
  } else {
    brand = p === 'nvidia' ? 'nvidia' : 'openrouter';
    title = p === 'nvidia' ? 'NVIDIA NIM' : (PROVIDER_LABELS[p as RemoteProviderId] ?? p);
    detail = settings.agent.model || 'API agent';
  }

  return (
    <SetGroup icon={Bot} title="Your agent">
      <div className="acc-slot-row" data-testid="active-agent-summary">
        <div className="acc-slot-lead">
          <AccessBrandIcon id={brand} />
          <div className="acc-slot-main">
            <div className="acc-slot-title">
              <span className="prov-name">{title}</span>
              {origin ? <OriginBadge origin={origin} /> : null}
              <span className="acc-status is-connected">Active</span>
            </div>
            <span className="acc-slot-detail faint">{detail}</span>
          </div>
        </div>
        <Button size="sm" variant="ghost" onClick={stopActiveAgent}>
          Stop
        </Button>
      </div>
    </SetGroup>
  );
}

/** NVIDIA NIM card inside Settings -> AI access. */
export function NvidiaNimRow({
  settings,
  nvidiaConn,
  onAddKey,
}: {
  settings: Settings;
  nvidiaConn?: ProviderConnection;
  onAddKey: () => void;
}) {
  const nvidiaKey = settings.keys.nvidia?.trim() ?? '';
  const hasNvidia = Boolean(nvidiaKey || nvidiaConn);
  const isNvidiaActive = settings.agent.provider === 'nvidia';
  return (
    <div className="acc-slot-row" data-tip="Free developer credits with an NVIDIA key">
      <div className="acc-slot-lead">
        <AccessBrandIcon id="nvidia" />
        <div className="acc-slot-main">
          <div className="acc-slot-title">
            <span className="prov-name">NVIDIA NIM</span>
            {hasNvidia ? (
              <>
                <OriginBadge origin={nvidiaConn?.credentialOrigin ?? (settings.keySources?.nvidia === 'env' ? 'env' : 'keyring')} />
                <span className={`acc-status ${isNvidiaActive ? 'is-in-use' : 'is-standby'}`}>
                  {isNvidiaActive ? 'In use' : 'Connected'}
                </span>
              </>
            ) : (
              <AccessBadge kind="free" />
            )}
          </div>
        </div>
      </div>
      <div className="gw-actions">
        {hasNvidia && !isNvidiaActive ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              if (nvidiaConn) activateConnection(nvidiaConn);
              else activateLlmProvider('nvidia');
              toast('NVIDIA NIM is active for your agent', 'success');
            }}
          >
            Use
          </Button>
        ) : !hasNvidia ? (
          <Button size="sm" variant="secondary" onClick={onAddKey}>
            Add key
          </Button>
        ) : (
          <span className="acc-active-note">In use</span>
        )}
        {nvidiaKey ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              void saveKey('nvidia', '');
              if (settings.agent.provider === 'nvidia') stopActiveAgent();
              toast('NVIDIA NIM disconnected', 'info');
            }}
          >
            Disconnect
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** Per-connection OpenRouter list shown when multiple OpenRouter connections exist in parallel. */
export function OpenRouterConnectionsList({
  connections,
  activeConnId,
  settings,
}: {
  connections: readonly ProviderConnection[];
  activeConnId?: string;
  settings: Pick<ProviderConnectionsSettingsView, 'openrouterFreeOnly'>;
}) {
  return (
    <div className="acc-keys-list" data-testid="or-parallel-connections">
      {connections.map((conn) => {
        const freeOnly = isConnectionFreeOnly(settings, conn);
        const isInUse = activeConnId === conn.id;
        return (
          <div key={conn.id} className="acc-slot-row" data-conn-id={conn.id} data-origin={conn.credentialOrigin}>
            <div className="acc-slot-lead">
              <div className="acc-slot-main">
                <div className="acc-slot-title">
                  <span className="prov-name">{conn.label}</span>
                  <OriginBadge origin={conn.credentialOrigin} />
                  {freeOnly ? <AccessBadge kind="free" /> : null}
                  <span className={`acc-status ${isInUse ? 'is-in-use' : 'is-standby'}`}>
                    {isInUse ? 'In use' : 'Connected'}
                  </span>
                </div>
              </div>
            </div>
            <div className="gw-actions">
              <Toggle
                checked={freeOnly}
                onChange={(v) => setConnectionFreeOnly(conn.id, v)}
                label={`Free models only (${conn.label})`}
              />
              {!isInUse ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    activateConnection(conn);
                    toast(`${conn.label} is active for your agent`, 'success');
                  }}
                >
                  Use
                </Button>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
