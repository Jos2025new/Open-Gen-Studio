import { Check, ChevronDown, KeyRound, Plus, Settings } from '../ui/icons';
import type { RemoteProviderId } from '../../engine/types';
import { WAVE2_ACCOUNT_SLOTS, type HostAccountId } from '../../engine/accessTypes';
import { activateHostAccount, deactivateHostAccount } from '../../engine/llmCatalog';
import { REMOTE_PROVIDERS } from '../../engine/providers/registry';
import { PROVIDER_LABELS } from '../../engine/providers/types';
import { setUi, useStore } from '../../store/store';
import { Button, MenuItem } from '../ui/primitives';
import { Popover, usePopover } from '../ui/Popover';
import { ProviderRow } from './settings/ProvidersTab';
import './ConnectedProviders.css';

/** Connect subscriptions or API providers directly from the Connection popover without leaving the workspace. */
export function ConnectedProviders({ providers, onAdd }: { providers: RemoteProviderId[]; onAdd: (provider: RemoteProviderId) => void }) {
  const chooser = usePopover();
  const activeHostId = useStore((s) => s.settings.activeHostAccountId);
  const agentProvider = useStore((s) => s.settings.agent.provider);
  const toggleSub = (id: HostAccountId) => {
    if (agentProvider === 'host_account' && activeHostId === id) deactivateHostAccount();
    else activateHostAccount(id);
  };
  const openModelsAccess = () => {
    try { localStorage.setItem('ogs:settings-tab', 'providers'); } catch { /* ignore */ }
    setUi({ settingsOpen: true });
  };

  return <div className="pool-details provider-connections">
      <div className="menu" role="menu" aria-label="Host subscriptions">
        {WAVE2_ACCOUNT_SLOTS.map((slot) => {
          const active = agentProvider === 'host_account' && activeHostId === slot.id;
          return (
            <MenuItem
              key={slot.id}
              label={slot.label}
              right={active ? <Check size={13} /> : <span className="faint">Sub</span>}
              onClick={() => toggleSub(slot.id)}
            />
          );
        })}
      </div>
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
