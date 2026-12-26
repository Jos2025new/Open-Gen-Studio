import { useEffect, useState, useSyncExternalStore } from 'react';
import { Check, ChevronDown, KeyRound, Plus, Settings, Users, X } from '../ui/icons';
import type { RemoteProviderId } from '../../engine/types';
import { WAVE2_ACCOUNT_SLOTS, type HostAccountSlot } from '../../engine/accessTypes';
import { activateHostAccount, deactivateHostAccount } from '../../engine/llmCatalog';
import { fetchHostAccounts, getCachedHostAccounts, getHostAccountHealth, subscribeHostAccountHealth } from '../../engine/providers/hostAccount';
import { REMOTE_PROVIDERS } from '../../engine/providers/registry';
import { PROVIDER_LABELS } from '../../engine/providers/types';
import { setUi, useStore } from '../../store/store';
import { Button, MenuItem } from '../ui/primitives';
import { Popover, usePopover } from '../ui/Popover';
import { ProviderRow } from './settings/ProvidersTab';
import './ConnectedProviders.css';

const SUB_BADGE: Record<HostAccountSlot['status'], string> = {
  available: 'Ready',
  connected: 'Active',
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
  const agentProvider = useStore((s) => s.settings.agent.provider);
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

  const activeSlot = agentProvider === 'host_account' && activeHostId
    ? slots.find((s) => s.id === activeHostId) ?? WAVE2_ACCOUNT_SLOTS.find((s) => s.id === activeHostId)
    : undefined;

  const openModelsAccess = () => {
    onDone?.();
    try { localStorage.setItem('ogs:settings-tab', 'providers'); } catch { /* ignore */ }
    setUi({ settingsOpen: true });
  };

  return <div className="pool-details provider-connections">
      {activeSlot && (
        <div className="provider-sub-active" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', padding: '0.35rem 0.5rem', borderRadius: '0.5rem', background: 'var(--bg-2, rgba(255,255,255,0.04))' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem' }}>
            <span className={`pool-dot ${health === 'error' ? '' : 'is-on'}`} style={health === 'error' ? { background: 'var(--warn, #e5993e)' } : undefined} aria-hidden="true" />
            <span>{activeSlot.label}</span>
            <span className="faint" style={{ fontSize: '0.72rem' }}>{health === 'error' ? 'Needs attention' : health === 'ok' ? 'Active' : 'Selected'}</span>
          </span>
          <Button size="sm" variant="ghost" onClick={deactivateHostAccount} aria-label={`Stop using ${activeSlot.label}`}>
            <X size={12} />
          </Button>
        </div>
      )}
      <Button ref={subChooser.ref} size="sm" variant="ghost" className="provider-add" aria-haspopup="menu" aria-expanded={subChooser.open} onClick={subChooser.toggle}>
        <span className="provider-add-mark"><Plus size={12} /></span> Add subscription <Users size={13} /><ChevronDown size={12} />
      </Button>
      <Popover open={subChooser.open} anchor={subChooser.ref} onClose={subChooser.close} width={210} label="Choose subscription" placement="bottom-start" className="provider-chooser-popover">
        <div className="menu" role="menu">
          {slots.map((slot) => {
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
      <Button size="sm" variant="ghost" className="provider-add" onClick={openModelsAccess}>
        <Settings size={13} /> Models &amp; Access…
      </Button>
  </div>;
}
