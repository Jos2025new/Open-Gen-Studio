import { useMemo } from 'react';
import { Check, ChevronDown, Plus, Search, SquarePen, X } from '../ui/icons';
import { assignSessionProfile, listChatProfiles, type ChatProfile } from '../../store/chatProfiles';
import { newSession, useStore } from '../../store/store';
import { shortModelName } from '../../engine/feedMeta';
import {
  activeConnection,
  CREDENTIAL_ORIGIN_LABELS,
  formatConnectionProvenance,
  resolveProviderConnections,
  type ProviderConnection,
} from '../../engine/providerConnections';
import { getCachedHostAccounts } from '../../engine/providers/hostAccount';
import { LLM_LABELS } from '../../engine/providers/llm';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { TopbarActions } from '../shell/TopBar';
import { useStudioHub } from '../../lib/studioHub';
import { ChatAvatar } from './ChatAvatar';

function formatHostModelLabel(model: string): string {
  if (!model.startsWith('host:')) return shortModelName(model);
  const rest = model.slice(5);
  const [acct, sub] = rest.split('/');
  const label = acct === 'antigravity' ? 'Antigravity' : acct === 'codex' ? 'Codex' : acct === 'claude' ? 'Claude' : acct;
  return sub ? `${label} · ${sub}` : label;
}

export function resolveProfileModelSubtitle(
  profile: ChatProfile,
  settingsAgent: { provider: string; model: string; connectionId?: string },
  hasKey: (provider: string) => boolean,
  conn?: Pick<ProviderConnection, 'label' | 'credentialOrigin' | 'provider'>,
): string {
  if (profile.modelMode === 'offline') return 'Local · Offline';
  if (profile.modelMode === 'custom') {
    if (!profile.model || profile.model.provider === 'offline' || !profile.model.model?.trim()) return 'No model selected (Offline)';
    const short = formatHostModelLabel(profile.model.model);
    const prov = LLM_LABELS[profile.model.provider as keyof typeof LLM_LABELS] ?? profile.model.provider;
    return hasKey(profile.model.provider) ? `${short} · ${prov}` : `${short} (Offline)`;
  }
  if (settingsAgent.provider === 'offline' || !hasKey(settingsAgent.provider)) {
    return 'Composer · Local offline';
  }
  if (!settingsAgent.model) {
    if (conn) return `${conn.label} · ${CREDENTIAL_ORIGIN_LABELS[conn.credentialOrigin]} · Composer`;
    const prov = LLM_LABELS[settingsAgent.provider as keyof typeof LLM_LABELS] ?? settingsAgent.provider;
    return `${prov} · Composer`;
  }
  const short = formatHostModelLabel(settingsAgent.model);
  return conn ? `${formatConnectionProvenance(short, conn)} · Composer` : `${short} · Composer`;
}

export function ChatHeader({
  sessionId,
  profile,
  searchOpen,
  searchQuery,
  matchCount,
  onToggleSearch,
  onSearchChange,
  onOpenInfo,
  onCreateProfile,
}: {
  sessionId: string;
  profile: ChatProfile;
  searchOpen: boolean;
  searchQuery: string;
  matchCount: number;
  onToggleSearch: () => void;
  onSearchChange: (q: string) => void;
  onOpenInfo: () => void;
  onCreateProfile: () => void;
}) {
  const settings = useStore((s) => s.settings);
  const chatProfiles = useStore((s) => s.chatProfiles);
  const home = useStore((s) => s.ui.home);
  const space = useStore((s) => s.ui.space);
  const omni = useStore((s) => s.ui.omni);
  const studioHubOpen = useStudioHub();
  const profiles = useMemo(() => listChatProfiles(chatProfiles), [chatProfiles]);
  const pop = usePopover();

  const hostAccounts = getCachedHostAccounts() ?? undefined;
  const conns = resolveProviderConnections(settings, hostAccounts);
  const conn = activeConnection(settings, hostAccounts);
  const showConnProvenance = Boolean(conn && (conns.length > 1 || Boolean(settings.providerConnections?.length)));
  const subtitle = resolveProfileModelSubtitle(
    profile,
    settings.agent,
    (p) => {
      if (p === 'host_account') return Boolean(settings.activeHostAccountId);
      if (p === 'local_gateway') {
        return Boolean(settings.activeLocalGatewayId && settings.localGateways?.some((g) => g.id === settings.activeLocalGatewayId && g.enabled));
      }
      return Boolean(settings.keys[p as keyof typeof settings.keys]?.trim());
    },
    showConnProvenance ? conn : undefined,
  );

  const inChatBar = !home && !space && !omni && !studioHubOpen;

  return (
    <>
      {inChatBar ? (
        <>
          <TopbarActions side="start">
            <div className="cp-header-profile-group">
              <button
                type="button"
                className="cp-header-profile is-topbar"
                onClick={onOpenInfo}
                aria-label={`Open ${profile.name} chat info and settings`}
                title="Chat & profile info"
              >
                <ChatAvatar profile={profile} size="sm" />
                <span className="cp-header-meta">
                  <span className="cp-header-name">{profile.name}</span>
                  <span className="cp-header-sub">{subtitle}</span>
                </span>
              </button>
              <button
                ref={pop.ref}
                type="button"
                className={`cp-header-profile-caret ${pop.open ? 'is-active' : ''}`}
                onClick={pop.toggle}
                aria-label="Switch chat profile"
                aria-expanded={pop.open}
                title="Switch profile"
              >
                <ChevronDown size={13} />
              </button>
            </div>

            <Popover open={pop.open} anchor={pop.ref} onClose={pop.close} width={280} align="start" label="Chat profiles">
              <PopoverHeader title="Chat profiles" sub="Global profiles reusable across chats & projects." />
              <div className="pick-list">
                {profiles.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`pick-row ${p.id === profile.id ? 'is-active' : ''}`}
                    onClick={() => {
                      assignSessionProfile(sessionId, p.id);
                      pop.close();
                    }}
                  >
                    <ChatAvatar profile={p} size="xs" />
                    <span className="pick-text">
                      <span className="pick-name">{p.name}</span>
                      <span className="pick-desc">
                        {p.modelMode === 'offline' ? 'Local · Offline' : p.modelMode === 'custom' && p.model ? shortModelName(p.model.model) : 'Composer model'}
                      </span>
                    </span>
                    {p.id === profile.id ? <Check size={14} className="pick-check" /> : null}
                  </button>
                ))}
                <button
                  type="button"
                  className="pick-row cp-pop-new"
                  onClick={() => {
                    pop.close();
                    onCreateProfile();
                  }}
                >
                  <Plus size={14} />
                  <span className="pick-text">
                    <span className="pick-name">New profile</span>
                    <span className="pick-desc">Name, avatar, color, functions &amp; offline rules</span>
                  </span>
                </button>
              </div>
            </Popover>
          </TopbarActions>

          <TopbarActions side="right">
            <div className="cp-header-actions is-topbar">
              <button
                type="button"
                className="cp-pill-btn"
                onClick={() => newSession()}
                aria-label="New session"
                data-tip="New session"
              >
                <SquarePen size={14} />
              </button>
              <button
                type="button"
                className={`cp-pill-btn ${searchOpen ? 'is-active' : ''}`}
                onClick={onToggleSearch}
                aria-label="Search in chat"
                title="Search in chat"
              >
                <Search size={14} />
              </button>
            </div>
          </TopbarActions>
        </>
      ) : null}

      {searchOpen ? (
        <div className="cp-search-wrap">
          <div className="cp-search-bar" role="search">
            <Search size={14} className="faint" />
            <input
              autoFocus
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search messages in this chat…"
              aria-label="Search messages in this chat"
            />
            {searchQuery.trim() ? (
              <span className="cp-search-count num">{matchCount} {matchCount === 1 ? 'match' : 'matches'}</span>
            ) : null}
            <button
              type="button"
              className="cp-search-close"
              onClick={() => { onSearchChange(''); onToggleSearch(); }}
              aria-label="Close search"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
