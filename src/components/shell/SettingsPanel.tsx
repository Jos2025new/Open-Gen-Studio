import { useEffect } from 'react';
import { Bot, Database, HelpCircle, Keyboard, MessagesSquare, Palette, Plug, Wallet, Workflow, X } from '../ui/icons';
import type { LucideIcon } from '../ui/icons';
import { loadCatalogs } from '../../engine/catalog';
import { setUi } from '../../store/store';
import { usePref } from '../ui/hooks';
import { PopoverHeader } from '../ui/Popover';
import { IconButton } from '../ui/primitives';
import { AppearanceSection } from './AppearanceSection';
import { AgentTab } from './settings/AgentTab';
import { BudgetTab } from './settings/BudgetTab';
import { DataTab, ShortcutsTab } from './settings/DataTab';
import { OpsTab } from './settings/OpsTab';
import { ProvidersTab } from './settings/ProvidersTab';
import { SessionsTab } from './settings/SessionsTab';
import { openWelcomeGuide } from './WelcomeModal';
import './settings/Settings.css';

type Tab = 'providers' | 'agent' | 'sessions' | 'ops' | 'budget' | 'look' | 'data' | 'keys';
const TABS: Array<{ value: Tab; label: string; sub: string; icon: LucideIcon }> = [
  { value: 'providers', label: 'Models & Access', sub: 'Keys stay on this computer and are sent only to their provider.', icon: Plug },
  { value: 'agent', label: 'Agent', sub: 'Choose how your agent plans, writes, and runs tools.', icon: Bot },
  { value: 'sessions', label: 'Sessions', sub: 'Control conversation history and context behavior.', icon: MessagesSquare },
  { value: 'ops', label: 'Operations', sub: 'Default models and parameters for image, video, and audio.', icon: Workflow },
  { value: 'budget', label: 'Budget', sub: 'Spending limits, fallback behavior, and price reference.', icon: Wallet },
  { value: 'look', label: 'Look', sub: 'Theme, contrast, and interface density.', icon: Palette },
  { value: 'data', label: 'Data', sub: 'Graphics, local library, storage, and reset controls.', icon: Database },
  { value: 'keys', label: 'Shortcuts', sub: 'Keyboard shortcuts across the studio.', icon: Keyboard },
];

/** Settings: a side rail of sections (icon and name; icons only when the popover is narrow), and the chosen section's groups. */
export function SettingsPanel() {
  const [tab, setTab] = usePref<Tab>('ogs:settings-tab', 'providers');
  const activeTab = TABS.find((t) => t.value === tab) ?? TABS[0];
  // Load missing catalogs when Settings opens.
  useEffect(() => {
    void loadCatalogs();
  }, []);

  return (
    <div className="settings set-shell">
      <PopoverHeader
        title="Settings"
        right={
          <span className="set-head-actions">
            <IconButton icon={HelpCircle} label="Welcome guide" size="sm" onClick={() => { setUi({ settingsOpen: false }); openWelcomeGuide(); }} />
            <IconButton icon={X} label="Close settings" size="sm" onClick={() => setUi({ settingsOpen: false })} />
          </span>
        }
      />
      <div className="set-body">
        <nav className="set-nav" role="tablist" aria-label="Settings sections" aria-orientation="vertical">
          {TABS.map(({ value, label, icon: Icon }) => (
            <button key={value} type="button" role="tab" aria-selected={tab === value} aria-controls="set-pane" title={label} className={tab === value ? 'is-on' : undefined} onClick={() => setTab(value)}>
              <Icon size={15} aria-hidden /><span className="set-nav-label">{label}</span>
            </button>
          ))}
        </nav>
        <div className="set-pane" id="set-pane" role="tabpanel" aria-label={activeTab.label}>
          <div className="set-pane-inner">
            <header className="set-pane-head">
              <h2 className="set-pane-title">{activeTab.label}</h2>
              <p className="set-pane-sub">{activeTab.sub}</p>
            </header>
            {tab === 'providers' ? <ProvidersTab /> : null}
            {tab === 'agent' ? <AgentTab /> : null}
            {tab === 'sessions' ? <SessionsTab /> : null}
            {tab === 'ops' ? <OpsTab /> : null}
            {tab === 'budget' ? <BudgetTab /> : null}
            {tab === 'look' ? <AppearanceSection /> : null}
            {tab === 'data' ? <DataTab /> : null}
            {tab === 'keys' ? <ShortcutsTab /> : null}
          </div>
        </div>
      </div>
    </div>
  );
}
