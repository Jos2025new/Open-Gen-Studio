import { useEffect, useState } from 'react';
import { Bell, BellRing, Eye, EyeOff, ExternalLink, KeyRound, Link2, PanelTop, Sparkles, Users } from '../../ui/icons';
import { WAVE2_ACCOUNT_SLOTS, type OpenRouterKeyQuota } from '../../../engine/accessTypes';
import { askNotifyPermission } from '../../../lib/doneNotice';
import { saveKey, useKeyWarning } from '../../../engine/providerKeys';
import { loadCatalogs, loadLlmCatalog, repickAgentModel } from '../../../engine/catalog';
import { activateOpenRouterFreeAgent } from '../../../engine/llmCatalog';
import { fetchOpenRouterQuota } from '../../../engine/providers/llm';
import { NVIDIA_KEYS_URL } from '../../../engine/providers/nvidia';
import { isFreeLlmModel, openUrl, startOpenRouterPkce } from '../../../engine/providers/openrouterFree';
import { PROVIDER_SITES, REMOTE_PROVIDERS } from '../../../engine/providers/registry';
import { PROVIDER_LABELS } from '../../../engine/providers/types';
import type { KeyProviderId, RemoteProviderId } from '../../../engine/types';
import { setCatalog, setSettings, toast, useStore } from '../../../store/store';
import { AccessBadge } from '../../ui/AccessBadge';
import { AccessBrandIcon } from '../../ui/AccessBrandIcon';
import { Button, Toggle } from '../../ui/primitives';
import { LocalGatewaysSection } from './LocalGatewaysSection';
import { SetGroup, SetRow } from './SettingsRows';

function providerMeta(id: KeyProviderId, openrouterFreeOnly: boolean) {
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
    accessKind: id === 'openrouter' && openrouterFreeOnly ? ('free' as const) : ('api' as const),
  };
}

export function ProviderRow({ id, autoFocus = false }: { id: KeyProviderId; autoFocus?: boolean }) {
  const saved = useStore((s) => s.settings.keys[id] ?? '');
  const openrouterFreeOnly = useStore((s) => Boolean(s.settings.openrouterFreeOnly));
  const status = useStore((s) => (id === 'nvidia' ? s.catalog.llmStatus.nvidia : s.catalog.status[id]));
  const error = useStore((s) => (id === 'nvidia' ? undefined : s.catalog.errors[id]));
  const count = useStore((s) =>
    id === 'nvidia'
      ? (s.catalog.llm.nvidia?.length ?? 0)
      : Object.values(s.catalog.models).filter((m) => m.provider === id).length,
  );
  const [value, setValue] = useState(saved);
  const [show, setShow] = useState(false);
  useEffect(() => setValue(saved), [saved]);

  const meta = providerMeta(id, openrouterFreeOnly);

  const commit = async () => {
    const v = value.trim();
    if (v === saved) return;
    const wasConnected = Boolean(saved);
    if (id === 'nvidia') {
      await saveKey('nvidia', v);
      if (v) void loadLlmCatalog('nvidia');
      toast(v ? 'NVIDIA NIM key saved' : 'NVIDIA NIM disconnected', 'success');
      return;
    }
    const remoteId: RemoteProviderId = id;
    await saveKey(remoteId, v);
    setCatalog((c) => ({ schemas: Object.fromEntries(Object.entries(c.schemas).filter(([ref]) => !ref.startsWith(`${remoteId}::`))) }));
    void loadCatalogs({ force: true, preferRemote: Boolean(v) && !wasConnected });
    if (v && (remoteId === 'openrouter' || remoteId === 'nanogpt' || remoteId === 'atlas')) void loadLlmCatalog(remoteId);
    toast(v ? `${PROVIDER_LABELS[remoteId]} key saved` : `${PROVIDER_LABELS[remoteId]} disconnected`, 'success');
  };

  const dot = !saved ? 'off' : status === 'ready' ? 'ready' : status === 'error' ? 'error' : 'busy';
  return (
    <div className="prov-row" data-provider={id}>
      <div className="prov-head">
        <span className={`dot dot-${dot}`} />
        <span className="prov-name">{meta.label}</span>
        <AccessBadge kind={meta.accessKind} />
        <span className="prov-status faint">
          {!saved ? 'Not connected' : status === 'ready' ? `Connected · ${count} models` : status === 'error' ? 'Catalog error' : 'Loading…'}
        </span>
        <a className="prov-link" href={meta.keysUrl} target="_blank" rel="noreferrer" data-tip={meta.tip} aria-label={`${meta.label} keys page`}>
          <ExternalLink size={13} />
        </a>
      </div>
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
      </div>
      {saved && status === 'error' ? <div className="prov-error">{error || 'Could not load model catalog.'}</div> : null}
    </div>
  );
}

/** Settings -> Models & Access: stepped, friendly sign-in flow from free start to advanced API keys. */
export function ProvidersTab() {
  const settings = useStore((s) => s.settings);
  const warning = useKeyWarning();
  const [orQuota, setOrQuota] = useState<OpenRouterKeyQuota | null>(null);
  const orKey = settings.keys.openrouter?.trim() ?? '';
  const allKeyProviders: KeyProviderId[] = ['openrouter', 'nvidia', ...REMOTE_PROVIDERS.filter((p) => p !== 'openrouter')];
  const connectedApiCount = allKeyProviders.filter((p) => Boolean(settings.keys[p]?.trim())).length;
  const [keysOpen, setKeysOpen] = useState(connectedApiCount > 0);

  useEffect(() => {
    if (!orKey) {
      setOrQuota(null);
      return;
    }
    let cancelled = false;
    void fetchOpenRouterQuota(orKey).then((q) => {
      if (!cancelled) setOrQuota(q);
    });
    return () => { cancelled = true; };
  }, [orKey]);

  const startOpenRouterOAuth = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ogs:openrouter-oauth'));
    }
    void startOpenRouterPkce()
      .then((url) => openUrl(url))
      .catch(() => toast('Could not start OpenRouter sign-in.', 'error'));
  };

  const isOrFreeActive = settings.agent.provider === 'openrouter' && isFreeLlmModel('openrouter', { id: settings.agent.model });

  return (
    <>
      <SetGroup icon={Sparkles} title="Start free">
        <div className="acc-hero">
          <div className="acc-hero-head">
            <AccessBrandIcon id="openrouter" />
            <div className="acc-hero-copy">
              <div className="acc-slot-title">
                <span className="prov-name">OpenRouter Free</span>
                <AccessBadge kind="free" />
                {orKey ? <span className="acc-status is-connected">Connected</span> : null}
              </div>
              <span className="acc-slot-detail faint">
                {orKey
                  ? 'Ready to chat with free models.'
                  : 'Free AI models, no credit card required.'}
              </span>
            </div>
          </div>

          <div className="acc-hero-actions">
            {!orKey ? (
              <Button size="sm" variant="primary" icon={Link2} onClick={startOpenRouterOAuth}>
                Continue with OpenRouter
              </Button>
            ) : !isOrFreeActive ? (
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  activateOpenRouterFreeAgent();
                  toast('OpenRouter Free is active for your agent', 'success');
                }}
              >
                Use OpenRouter Free for my agent
              </Button>
            ) : (
              <span className="acc-active-note">Active for your agent</span>
            )}
            {orKey ? (
              <Button size="sm" variant="ghost" icon={Link2} onClick={startOpenRouterOAuth}>
                Reconnect
              </Button>
            ) : null}
          </div>

          <div className="prov-sub-toggle">
            <div className="prov-sub-copy">
              <span className="prov-sub-label">Free agent models only</span>
              <span className="prov-sub-desc faint">Keeps your agent on $0 models (image/video billing unchanged)</span>
            </div>
            <Toggle
              checked={Boolean(settings.openrouterFreeOnly)}
              onChange={(v) => {
                setSettings({ openrouterFreeOnly: v });
                if (v && settings.agent.provider === 'openrouter' && settings.agent.model && !isFreeLlmModel('openrouter', { id: settings.agent.model })) {
                  void repickAgentModel();
                }
              }}
              label="Free models only (:free)"
            />
          </div>

          {orQuota && (typeof orQuota.freeModelDailyRequests === 'number' || typeof orQuota.freeModelDailyLimit === 'number') ? (
            <span className="faint acc-quota" data-testid="or-free-quota">
              Free daily requests: {orQuota.freeModelDailyRequests ?? 0}
              {typeof orQuota.freeModelDailyLimit === 'number' ? ` / ${orQuota.freeModelDailyLimit}` : ''}
              {typeof orQuota.freeModelDailyRemaining === 'number' ? ` (${orQuota.freeModelDailyRemaining} left)` : ''}
            </span>
          ) : null}
        </div>
      </SetGroup>

      <SetGroup icon={Users} title="Accounts on this computer">
        {WAVE2_ACCOUNT_SLOTS.map((slot) => (
          <div key={slot.id} className="acc-slot-row" data-account-slot={slot.id}>
            <div className="acc-slot-lead">
              <AccessBrandIcon id={slot.id} />
              <div className="acc-slot-main">
                <span className="prov-name">{slot.label}</span>
                <span className="acc-slot-detail faint">Use your existing subscription</span>
              </div>
            </div>
            <span className="acc-status is-not_detected" data-status="coming_soon">
              Soon
            </span>
          </div>
        ))}
      </SetGroup>

      <LocalGatewaysSection />

      <SetGroup icon={KeyRound} title="API keys">
        <details className="acc-keys-fold" open={keysOpen} onToggle={(e) => setKeysOpen((e.currentTarget as HTMLDetailsElement).open)}>
          <summary className="acc-keys-summary">
            <span>Have your own API key?</span>
            <span className="faint">
              {connectedApiCount > 0 ? `${connectedApiCount} connected` : 'NVIDIA NIM, OpenRouter, fal.ai, NanoGPT, Atlas'}
            </span>
          </summary>
          <div className="acc-keys-list">
            {warning ? <div className="prov-error" role="status">{warning}</div> : null}
            {allKeyProviders.map((p) => (
              <ProviderRow key={p} id={p} />
            ))}
          </div>
        </details>
      </SetGroup>

      <SetGroup icon={Bell} title="Notifications">
        <SetRow icon={BellRing} label="Browser notification" tip="When a generation finishes while this tab is in the background, show a browser notification.">
          <Toggle
            checked={Boolean(settings.notify)}
            onChange={(v) => {
              if (!v) return setSettings({ notify: false });
              void askNotifyPermission().then((granted) => setSettings({ notify: granted }));
            }}
            label="Browser notification"
          />
        </SetRow>
        <SetRow icon={PanelTop} label="In-app & tab-title notice" tip="When a generation finishes, show a short notice. While this tab is in the background, its title also shows the result and how many finished until you come back.">
          <Toggle checked={settings.notifications.tabTitle} onChange={(v) => setSettings({ notifications: { ...settings.notifications, tabTitle: v } })} label="In-app & tab-title notice" />
        </SetRow>
      </SetGroup>
    </>
  );
}
