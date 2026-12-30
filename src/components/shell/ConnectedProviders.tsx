import { useEffect, useState, useSyncExternalStore } from 'react';
import { Check, ChevronDown, KeyRound, Plus, Settings, Users, X } from '../ui/icons';
import type { KeyProviderId, RemoteProviderId } from '../../engine/types';
import { WAVE2_ACCOUNT_SLOTS, type HostAccountSlot } from '../../engine/accessTypes';
import {
  activateConnection,
  activateHostAccount,
  deactivateHostAccount,
  setConnectionFreeOnly,
  stopActiveAgent,
} from '../../engine/llmCatalog';
import {
  activeConnection,
  isConnectionFreeOnly,
  resolveProviderConnections,
  type ProviderConnection,
} from '../../engine/providerConnections';
import { fetchHostAccounts, getCachedHostAccounts, getHostAccountHealth, sortHostAccountSlots, subscribeHostAccountHealth } from '../../engine/providers/hostAccount';
import { REMOTE_PROVIDERS } from '../../engine/providers/registry';
import { PROVIDER_LABELS } from '../../engine/providers/types';
import { setUi, useStore } from '../../store/store';
import { Button, MenuItem, Toggle } from '../ui/primitives';
import { Popover, usePopover } from '../ui/Popover';
import { OriginBadge, ProviderKeyInput } from './settings/ParallelConnectionsBlock';
import { ProviderRow } from './settings/ProvidersTab';
import './ConnectedProviders.css';

const SUB_BADGE: Record<HostAccountSlot['status'], string> = {
  available: 'Connected',
  connected: 'In use',
  login_required: 'Sign in',
  expired: 'Expired',
  not_detected: 'Not installed',
};

function editableKeyProvider(conn: ProviderConnection): KeyProviderId | null {
  if (conn.credentialOrigin === 'oauth') return null;
  if (conn.provider === 'openrouter' || conn.provider === 'nvidia' || conn.provider === 'nanogpt' || conn.provider === 'atlas') {
    return conn.provider;
  }
  return null;
}

/** Connect subscriptions or API providers directly from the Connection popover without leaving the workspace. */
export function ConnectedProviders({
  providers,
  onAdd,
  onDone,
}: {
  providers: RemoteProviderId[];
  onAdd: (provider: RemoteProviderId) => void;
  onDone?: () => void;
}) {
  const chooser = usePopover();
  const subChooser = usePopover();
  const activeHostId = useStore((s) => s.settings.activeHostAccountId);
  const settings = useStore((s) => s.settings);
  const agentProvider = settings.agent.provider;
  const [editingConnId, setEditingConnId] = useState<string | null>(null);
  const [slots, setSlots] = useState<HostAccountSlot[]>(() => getCachedHostAccounts() ?? WAVE2_ACCOUNT_SLOTS);
  const [probing, setProbing] = useState(false);
  const [probeFailed, setProbeFailed] = useState(false);
  const health = useSyncExternalStore(
    subscribeHostAccountHealth,
    () => getHostAccountHealth(activeHostId || undefined).state,
  );

  const runSubProbe = (force = false) => {
    setProbing(true);
    setProbeFailed(false);
    void fetchHostAccounts({ preferCache: !force }).then((res) => {
      setSlots(res.accounts);
      setProbeFailed(!res.ok);
      setProbing(false);
    }).catch(() => {
      setProbeFailed(true);
      setProbing(false);
    });
  };

  useEffect(() => {
    if (!subChooser.open) return;
    const cached = getCachedHostAccounts();
    if (cached?.length) {
      setSlots(cached);
      setProbing(false);
      return;
    }
    let alive = true;
    setProbing(true);
    setProbeFailed(false);
    void fetchHostAccounts({ preferCache: true }).then((res) => {
      if (!alive) return;
      setSlots(res.accounts);
      setProbeFailed(!res.ok);
      setProbing(false);
    }).catch(() => {
      if (!alive) return;
      setProbeFailed(true);
      setProbing(false);
    });
    return () => { alive = false; };
  }, [subChooser.open]);

  const connections = resolveProviderConnections(settings, slots);
  const activeConn = activeConnection(settings, slots);
  const activeConns = activeConn ? connections.filter((c) => c.id === activeConn.id) : [];
  const otherConns = activeConn ? connections.filter((c) => c.id !== activeConn.id) : connections;
  const hasSubFailure = probeFailed || slots.some((s) => s.status === 'login_required' || s.status === 'expired' || s.status === 'not_detected');
  const activeSlot = agentProvider === 'host_account' && activeHostId
    ? slots.find((s) => s.id === activeHostId) ?? WAVE2_ACCOUNT_SLOTS.find((s) => s.id === activeHostId)
    : undefined;
  const draftOrMediaProviders = providers.filter((p) => p === 'fal' || !settings.keys[p]?.trim());

  const openModelsAccess = () => {
    onDone?.();
    try { localStorage.setItem('ogs:settings-tab', 'providers'); } catch { /* ignore */ }
    setUi({ settingsOpen: true });
  };

  return (
    <div className="pool-details provider-connections">
      {agentProvider === 'offline' ? (
        <div className="conn-agent-banner is-offline">
          <span className="conn-agent-lead">
            <span className="pool-dot" aria-hidden="true" />
            <span className="faint">Agent:</span>
            <span className="conn-agent-name">Local offline</span>
          </span>
        </div>
      ) : null}
      <Button ref={subChooser.ref} size="sm" variant="ghost" className="provider-add" aria-haspopup="menu" aria-expanded={subChooser.open} onClick={subChooser.toggle}>
        <span className="provider-add-mark"><Plus size={12} /></span> Add subscription <Users size={13} /><ChevronDown size={12} />
      </Button>
      <Popover open={subChooser.open} anchor={subChooser.ref} onClose={subChooser.close} width={210} label="Choose subscription" placement="bottom-start" className="provider-chooser-popover">
        <div className="menu" role="menu">
          {sortHostAccountSlots(slots, activeHostId, agentProvider === 'host_account').map((slot) => {
            const active = activeSlot?.id === slot.id;
            const ready = slot.status === 'available' || slot.status === 'connected';
            return (
              <MenuItem
                key={slot.id}
                label={slot.label}
                disabled={active || probing || !ready}
                right={active ? <Check size={13} /> : <span className="faint">{probing ? 'Checking…' : SUB_BADGE[slot.status]}</span>}
                onClick={() => { activateHostAccount(slot.id); subChooser.close(); }}
              />
            );
          })}
          {hasSubFailure && !probing ? (
            <MenuItem
              label="Recheck"
              right={<span className="faint">Retry</span>}
              onClick={() => runSubProbe(true)}
            />
          ) : null}
        </div>
      </Popover>
      <Button ref={chooser.ref} size="sm" variant="ghost" className="provider-add" aria-haspopup="menu" aria-expanded={chooser.open} onClick={chooser.toggle}>
        <span className="provider-add-mark"><Plus size={12} /></span> Add provider <KeyRound size={13} /><ChevronDown size={12} />
      </Button>
      <Popover open={chooser.open} anchor={chooser.ref} onClose={chooser.close} width={140} label="Choose providers" placement="bottom-start" className="provider-chooser-popover">
        <div className="menu" role="menu">
          {REMOTE_PROVIDERS.map((p) => <MenuItem key={p} label={PROVIDER_LABELS[p]} disabled={providers.includes(p)} right={providers.includes(p) ? <Check size={13} /> : undefined} onClick={() => { onAdd(p); chooser.close(); }} />)}
        </div>
      </Popover>

      {connections.length > 0 ? (
        <div className="conn-unified-list" role="group" aria-label="Connected providers">
          {activeConns.length > 0 ? <div className="conn-section-label faint">Active</div> : null}
          {activeConns.map((conn) => {
            const isHostError = conn.provider === 'host_account' && health === 'error';
            const freeOnly = isConnectionFreeOnly(settings, conn);
            const keyId = editableKeyProvider(conn);
            const isExpanded = editingConnId === conn.id;
            return (
              <div key={conn.id} className="conn-unified-row is-active" data-conn-id={conn.id} data-origin={conn.credentialOrigin}>
                <div className="conn-row-head">
                  <span className="conn-row-lead">
                    <span className={`dot ${isHostError ? 'dot-busy' : 'dot-ready'}`} aria-hidden="true" />
                    <span className="conn-item-name prov-name">{conn.label}</span>
                    <OriginBadge origin={conn.credentialOrigin} />
                  </span>
                  <span className="conn-row-actions">
                    <span className={`acc-status ${isHostError ? '' : 'is-in-use'}`}>
                      {isHostError ? 'Needs attention' : 'In use'}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={conn.provider === 'host_account' ? deactivateHostAccount : stopActiveAgent}
                      aria-label={`Stop using ${conn.label}`}
                    >
                      <X size={12} />
                    </Button>
                    {keyId ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-expanded={isExpanded}
                        aria-label={`Edit ${conn.label} API key`}
                        onClick={() => setEditingConnId(isExpanded ? null : conn.id)}
                      >
                        {isExpanded ? 'Done' : 'Key'}
                      </Button>
                    ) : null}
                  </span>
                </div>
                {conn.provider === 'openrouter' ? (
                  <div className="conn-row-sub">
                    <span>Free models only</span>
                    <Toggle
                      checked={freeOnly}
                      onChange={(v) => setConnectionFreeOnly(conn.id, v)}
                      label={`Free only (${conn.label})`}
                    />
                  </div>
                ) : null}
                {keyId && isExpanded ? (
                  <div className="conn-key-editor">
                    <ProviderKeyInput id={keyId} autoFocus showExternalLink onSaved={() => setEditingConnId(null)} />
                  </div>
                ) : null}
              </div>
            );
          })}
          {otherConns.length > 0 ? <div className="conn-section-label faint">Available in Models</div> : null}
          {otherConns.map((conn) => {
            const freeOnly = isConnectionFreeOnly(settings, conn);
            const keyId = editableKeyProvider(conn);
            const isExpanded = editingConnId === conn.id;
            return (
              <div key={conn.id} className="conn-unified-row" data-conn-id={conn.id} data-origin={conn.credentialOrigin}>
                <div className="conn-row-head">
                  <span className="conn-row-lead">
                    <span className="dot dot-standby" aria-hidden="true" />
                    <span className="conn-item-name prov-name">{conn.label}</span>
                    <OriginBadge origin={conn.credentialOrigin} />
                  </span>
                  <span className="conn-row-actions">
                    <span className="acc-status is-standby">Connected</span>
                    <Button
                      size="sm"
                      variant={agentProvider === 'offline' ? 'primary' : 'secondary'}
                      onClick={() => activateConnection(conn)}
                    >
                      Use
                    </Button>
                    {keyId ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-expanded={isExpanded}
                        aria-label={`Edit ${conn.label} API key`}
                        onClick={() => setEditingConnId(isExpanded ? null : conn.id)}
                      >
                        {isExpanded ? 'Done' : 'Key'}
                      </Button>
                    ) : null}
                  </span>
                </div>
                {conn.provider === 'openrouter' ? (
                  <div className="conn-row-sub">
                    <span>Free models only</span>
                    <Toggle
                      checked={freeOnly}
                      onChange={(v) => setConnectionFreeOnly(conn.id, v)}
                      label={`Free only (${conn.label})`}
                    />
                  </div>
                ) : null}
                {keyId && isExpanded ? (
                  <div className="conn-key-editor">
                    <ProviderKeyInput id={keyId} autoFocus showExternalLink onSaved={() => setEditingConnId(null)} />
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {!!draftOrMediaProviders.length && <div className="settings">
        <section className="set-section">{draftOrMediaProviders.map((p) => <ProviderRow key={p} id={p} autoFocus />)}</section>
      </div>}

      <Button size="sm" variant="ghost" className="provider-add" onClick={openModelsAccess}>
        <Settings size={13} /> Models &amp; Access…
      </Button>
    </div>
  );
}
