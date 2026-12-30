import { Bot } from '../../ui/icons';
import { activeLocalGateway, WAVE2_ACCOUNT_SLOTS } from '../../../engine/accessTypes';
import { activateConnection, activateLlmProvider, setConnectionFreeOnly, stopActiveAgent } from '../../../engine/llmCatalog';
import {
  CREDENTIAL_ORIGIN_LABELS,
  isConnectionFreeOnly,
  type CredentialOrigin,
  type ProviderConnection,
  type ProviderConnectionsSettingsView,
} from '../../../engine/providerConnections';
import { saveKey } from '../../../engine/providerKeys';
import { isFreeLlmModel } from '../../../engine/providers/openrouterFree';
import { PROVIDER_LABELS } from '../../../engine/providers/types';
import type { RemoteProviderId } from '../../../engine/types';
import type { Settings } from '../../../store/storeTypes';
import { toast } from '../../../store/store';
import { AccessBadge } from '../../ui/AccessBadge';
import { AccessBrandIcon } from '../../ui/AccessBrandIcon';
import { Button, Toggle } from '../../ui/primitives';
import { SetGroup } from './SettingsRows';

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
            <AccessBadge kind="free" />
            {hasNvidia ? (
              <>
                <OriginBadge origin={nvidiaConn?.credentialOrigin ?? (settings.keySources?.nvidia === 'env' ? 'env' : 'keyring')} />
                <span className={`acc-status ${isNvidiaActive ? 'is-in-use' : 'is-standby'}`}>
                  {isNvidiaActive ? 'In use' : 'Connected'}
                </span>
              </>
            ) : null}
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
                  <AccessBadge kind={freeOnly ? 'free' : 'api'} />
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

/** Compact parallel switcher inside the Connection popover for 1-click switching without losing sibling connections. */
export function ParallelConnectionsSwitch({
  connections,
  activeConnId,
  settings,
}: {
  connections: readonly ProviderConnection[];
  activeConnId?: string;
  settings: Pick<ProviderConnectionsSettingsView, 'openrouterFreeOnly'>;
}) {
  if (!connections.length) return null;
  return (
    <div className="conn-parallel-list" role="group" aria-label="Connected providers">
      {connections.map((conn) => {
        const isInUse = activeConnId === conn.id;
        const freeOnly = isConnectionFreeOnly(settings, conn);
        return (
          <div key={conn.id} className="conn-parallel-row" data-conn-id={conn.id} data-origin={conn.credentialOrigin}>
            <span className="conn-parallel-lead">
              <span className="conn-item-name">{conn.label}</span>
              <OriginBadge origin={conn.credentialOrigin} />
            </span>
            <span className="conn-parallel-actions">
              {conn.provider === 'openrouter' ? (
                <Toggle
                  checked={freeOnly}
                  onChange={(v) => setConnectionFreeOnly(conn.id, v)}
                  label={`Free only (${conn.label})`}
                />
              ) : null}
              {isInUse ? (
                <span className="acc-status is-in-use">In use</span>
              ) : (
                <Button size="sm" variant="secondary" onClick={() => activateConnection(conn)}>
                  Use
                </Button>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}
