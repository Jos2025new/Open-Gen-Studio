import { useEffect, useState, useSyncExternalStore } from 'react';
import { Check, ChevronDown, KeyRound, Plus, Settings, Users, X } from '../ui/icons';
import type { RemoteProviderId } from '../../engine/types';
import { activeLocalGateway, WAVE2_ACCOUNT_SLOTS, type HostAccountSlot } from '../../engine/accessTypes';
import { activateHostAccount, deactivateHostAccount, stopActiveAgent } from '../../engine/llmCatalog';
import { activeConnection, resolveProviderConnections } from '../../engine/providerConnections';
import { fetchHostAccounts, getCachedHostAccounts, getHostAccountHealth, sortHostAccountSlots, subscribeHostAccountHealth } from '../../engine/providers/hostAccount';
import { LLM_LABELS } from '../../engine/providers/llm';
import { REMOTE_PROVIDERS } from '../../engine/providers/registry';
import { PROVIDER_LABELS } from '../../engine/providers/types';
import { setUi, useStore } from '../../store/store';
import { Button, MenuItem } from '../ui/primitives';
import { Popover, usePopover } from '../ui/Popover';
import { OriginBadge, ParallelConnectionsSwitch } from './settings/ParallelConnectionsBlock';
import { ProviderRow } from './settings/ProvidersTab';
import './ConnectedProviders.css';

const SUB_BADGE: Record<HostAccountSlot['status'], string> = {
  available: 'Connected',
  connected: 'In use',
  login_required: 'Sign in',
  expired: 'Expired',
  not_detected: 'Not installed',
};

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
  const [slots, setSlots] = useState<HostAccountSlot[]>(() => getCachedHostAccounts() ?? WAVE2_ACCOUNT_SLOTS);
  const [probing, setProbing] = useState(() => !getCachedHostAccounts());
  const health = useSyncExternalStore(
    subscribeHostAccountHealth,
    () => getHostAccountHealth(activeHostId || undefined).state,
  );

  useEffect(() => {
    if (!subChooser.open) return;
    const cached = getCachedHostAccounts();
    if (cached) {
      setSlots(cached);
      setProbing(false);
      return;
    }
    let alive = true;
    setProbing(true);
    void fetchHostAccounts({ preferCache: true }).then((res) => {
      if (!alive) return;
      setSlots(res.accounts);
      setProbing(false);
    });
    return () => { alive = false; };
  }, [subChooser.open]);

  const connections = resolveProviderConnections(settings, slots);
  const activeConn = activeConnection(settings, slots);
  const activeSlot = agentProvider === 'host_account' && activeHostId
    ? slots.find((s) => s.id === activeHostId) ?? WAVE2_ACCOUNT_SLOTS.find((s) => s.id === activeHostId)
    : undefined;
  const activeAgentLabel = activeConn?.label ?? (
    agentProvider === 'host_account'
      ? activeSlot?.label ?? 'Account'
      : agentProvider === 'local_gateway'
        ? activeLocalGateway(settings)?.name ?? LLM_LABELS.local_gateway
        : agentProvider !== 'offline'
          ? LLM_LABELS[agentProvider]
          : 'Local offline'
  );
  const showParallelSwitch = connections.length > 1
    || (connections.length === 1 && !providers.includes(connections[0].provider as RemoteProviderId));

  const openModelsAccess = () => {
    onDone?.();
    try { localStorage.setItem('ogs:settings-tab', 'providers'); } catch { /* ignore */ }
    setUi({ settingsOpen: true });
  };

  return <div className="pool-details provider-connections">
      {agentProvider === 'offline' ? (
        <div className="conn-agent-banner is-offline">
          <span className="conn-agent-lead">
            <span className="pool-dot" aria-hidden="true" />
            <span className="faint">Agent:</span>
            <span className="conn-agent-name">Local offline</span>
          </span>
        </div>
      ) : (
        <div className="conn-agent-banner is-active">
          <span className="conn-agent-lead">
            <span className={`pool-dot ${agentProvider === 'host_account' && health === 'error' ? 'is-warn' : 'is-on'}`} aria-hidden="true" />
            <span className="conn-agent-name">{activeAgentLabel}</span>
            {activeConn ? <OriginBadge origin={activeConn.credentialOrigin} /> : null}
            <span className={`acc-status ${agentProvider === 'host_account' && health === 'error' ? '' : 'is-in-use'}`}>
              {agentProvider === 'host_account' && health === 'error' ? 'Needs attention' : 'In use'}
            </span>
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={agentProvider === 'host_account' ? deactivateHostAccount : stopActiveAgent}
            aria-label={`Stop using ${activeAgentLabel}`}
          >
            <X size={12} />
          </Button>
        </div>
      )}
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
      {!!providers.length && <div className="settings">
        <section className="set-section">{providers.map((p) => <ProviderRow key={p} id={p} autoFocus />)}</section>
      </div>}
      {showParallelSwitch ? (
        <ParallelConnectionsSwitch connections={connections} activeConnId={activeConn?.id} settings={settings} />
      ) : null}
      <Button size="sm" variant="ghost" className="provider-add" onClick={openModelsAccess}>
        <Settings size={13} /> Models &amp; Access…
      </Button>
  </div>;
}
