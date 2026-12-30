import { useEffect, useState } from 'react';
import { Bell, BellRing, Bot, Eye, EyeOff, ExternalLink, KeyRound, Link2, PanelTop, Plus, WandSparkles } from '../../ui/icons';
import { activeLocalGateway, WAVE2_ACCOUNT_SLOTS, type OpenRouterKeyQuota } from '../../../engine/accessTypes';
import { askNotifyPermission } from '../../../lib/doneNotice';
import { importEnvKeys, probeEnvKeys, saveKey, useKeyWarning, type EnvKeyCandidate } from '../../../engine/providerKeys';
import { loadCatalogs, loadLlmCatalog, repickAgentModel } from '../../../engine/catalog';
import { activateLlmProvider, activateOpenRouterFreeAgent, stopActiveAgent } from '../../../engine/llmCatalog';
import { fetchOpenRouterQuota } from '../../../engine/providers/llm';
import { NVIDIA_KEYS_URL } from '../../../engine/providers/nvidia';
import { isFreeLlmModel, openUrl, startOpenRouterPkce } from '../../../engine/providers/openrouterFree';
import { PROVIDER_SITES, REMOTE_PROVIDERS } from '../../../engine/providers/registry';
import { PROVIDER_LABELS } from '../../../engine/providers/types';
import type { KeyProviderId, LlmProviderId, RemoteProviderId } from '../../../engine/types';
import { setCatalog, setSettings, toast, useStore } from '../../../store/store';
import { AccessBadge } from '../../ui/AccessBadge';
import { AccessBrandIcon } from '../../ui/AccessBrandIcon';
import { Button, Toggle } from '../../ui/primitives';
import { HostAccountsSection } from './HostAccountsSection';
import { LocalGatewaysSection } from './LocalGatewaysSection';
import { McpServersSection } from './McpServersSection';
import { SetGroup, SetRow } from './SettingsRows';
import { TavilyKeySection } from './TavilyKeySection';

function providerMeta(id: KeyProviderId) {
  if (id === 'nvidia') {
    return {
      label: 'NVIDIA NIM (Dev credits)',
      keysUrl: NVIDIA_KEYS_URL,
      tip: 'Free developer credits on build.nvidia.com',
      accessKind: 'free' as const,
    };
  }
  if (id === 'tavily') {
    return {
      label: 'Tavily',
      keysUrl: 'https://app.tavily.com/home',
      tip: 'Get a free Tavily API key (1,000 searches/month)',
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

function refreshCatalogsForProviders(providers: KeyProviderId[], opts: { connected: boolean; preferRemote: boolean }) {
  const remoteIds = providers.filter((p): p is RemoteProviderId => p !== 'nvidia' && p !== 'tavily');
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

export function ProviderRow({ id, autoFocus = false, showAgentUse = true }: { id: KeyProviderId; autoFocus?: boolean; showAgentUse?: boolean }) {
  const saved = useStore((s) => s.settings.keys[id] ?? '');
  const agentProvider = useStore((s) => s.settings.agent.provider);
  const openrouterFreeOnly = useStore((s) => Boolean(s.settings.openrouterFreeOnly));
  const status = useStore((s) => (id === 'nvidia' ? s.catalog.llmStatus.nvidia : id === 'tavily' ? 'ready' : s.catalog.status[id]));
  const error = useStore((s) => (id === 'nvidia' || id === 'tavily' ? undefined : s.catalog.errors[id]));
  const count = useStore((s) =>
    id === 'nvidia'
      ? (s.catalog.llm.nvidia?.length ?? 0)
      : id === 'tavily'
        ? 0
        : Object.values(s.catalog.models).filter((m) => m.provider === id).length,
  );
  const [value, setValue] = useState(saved);
  const [show, setShow] = useState(false);
  useEffect(() => setValue(saved), [saved]);

  const meta = providerMeta(id);
  const isAgentLlm = id !== 'fal' && id !== 'tavily';
  const isInUse = isAgentLlm && agentProvider === id;

  const activateThisProvider = (loadCatalog = true) => {
    if (id === 'fal' || id === 'tavily') return;
    if (id === 'openrouter' && openrouterFreeOnly) {
      activateOpenRouterFreeAgent({ loadCatalog });
      toast('OpenRouter Free is active for your agent', 'success');
    } else {
      activateLlmProvider(id, { loadCatalog });
      toast(`${meta.label.replace(' (Dev credits)', '')} is active for your agent`, 'success');
    }
  };

  const commit = async () => {
    const v = value.trim();
    if (v === saved) return;
    const wasConnected = Boolean(saved);
    const shouldActivate = Boolean(v) && isAgentLlm && (!wasConnected || agentProvider === 'offline');
    await saveKey(id, v);
    refreshCatalogsForProviders([id], { connected: Boolean(v), preferRemote: Boolean(v) && !wasConnected });
    if (shouldActivate) {
      activateThisProvider(false);
      return;
    }
    if (!v && isAgentLlm && useStore.getState().settings.agent.provider === id) {
      stopActiveAgent();
    }
    const label = id === 'nvidia' ? 'NVIDIA NIM' : id === 'tavily' ? 'Tavily' : PROVIDER_LABELS[id];
    toast(v ? `${label} key saved` : `${label} disconnected`, 'success');
  };

  const dot = !saved ? 'off' : status === 'error' ? 'error' : isAgentLlm && !isInUse ? 'standby' : status === 'ready' ? 'ready' : 'busy';
  return (
    <div className="prov-row" data-provider={id}>
      <div className="prov-head">
        <span className={`dot dot-${dot}`} />
        <span className="prov-name">{meta.label}</span>
        <AccessBadge kind={meta.accessKind} />
        {saved && isAgentLlm ? (
          <span className={`acc-status ${isInUse ? 'is-in-use' : 'is-standby'}`}>
            {isInUse ? 'In use' : 'Connected'}
          </span>
        ) : null}
        <span className="prov-status faint">
          {!saved
            ? (id === 'tavily' ? 'Keyless fallback' : 'Not connected')
            : id === 'tavily'
              ? 'Connected'
              : status === 'ready'
                ? (isAgentLlm ? `${count} models` : `Connected · ${count} models`)
                : status === 'error'
                  ? 'Catalog error'
                  : 'Loading…'}
        </span>
        {showAgentUse && saved && isAgentLlm && !isInUse ? (
          <Button size="sm" variant={agentProvider === 'offline' ? 'primary' : 'secondary'} onClick={() => activateThisProvider()}>
            Use
          </Button>
        ) : null}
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
  const extraKeyProviders: KeyProviderId[] = [...REMOTE_PROVIDERS.filter((p) => p !== 'openrouter')];
  const connectedExtra = extraKeyProviders.filter((p) => Boolean(settings.keys[p]?.trim()));
  const unconnectedExtra = extraKeyProviders.filter((p) => !settings.keys[p]?.trim());
  const [manageOr, setManageOr] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [editingKey, setEditingKey] = useState<KeyProviderId | null>(null);
  const [envState, setEnvState] = useState<'idle' | 'scanning' | 'done' | 'error'>('idle');
  const [envFound, setEnvFound] = useState<EnvKeyCandidate[]>([]);
  const [importingEnv, setImportingEnv] = useState<string | null>(null);

  const scanEnvKeys = async () => {
    setEnvState('scanning');
    const res = await probeEnvKeys();
    if (!res.ok) {
      setEnvState('error');
      setEnvFound([]);
      return;
    }
    setEnvFound(res.detected);
    setEnvState('done');
  };

  const runImportEnv = async (targets: KeyProviderId[]) => {
    if (!targets.length) return;
    setImportingEnv(targets.length === 1 ? targets[0] : 'all');
    try {
      const res = await importEnvKeys(targets);
      if (!res.ok || !res.imported.length) {
        toast('Could not import environment key.', 'error');
        return;
      }
      const importedList = res.imported.map((item) => item.provider);
      const importedIds = new Set(importedList);
      refreshCatalogsForProviders(importedList, { connected: true, preferRemote: true });
      const curSettings = useStore.getState().settings;
      if (curSettings.agent.provider === 'offline') {
        const firstLlm = importedList.find((p): p is Extract<KeyProviderId, LlmProviderId> => p === 'openrouter' || p === 'nvidia' || p === 'nanogpt' || p === 'atlas');
        if (firstLlm === 'openrouter' && curSettings.openrouterFreeOnly) activateOpenRouterFreeAgent({ loadCatalog: false });
        else if (firstLlm) activateLlmProvider(firstLlm, { loadCatalog: false });
      }
      setEnvFound((prev) => prev.map((c) => (importedIds.has(c.provider) ? { ...c, alreadySaved: true, sameAsSaved: true } : c)));
      const dest = res.imported.some((item) => item.where === 'file') ? 'local keys.json' : 'keyring';
      toast(
        res.imported.length === 1
          ? `Imported ${res.imported[0].envVar} into ${dest}`
          : `Imported ${res.imported.length} keys into ${dest}`,
        'success',
      );
    } finally {
      setImportingEnv(null);
    }
  };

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

  const isOrActive = settings.agent.provider === 'openrouter';
  const isOrFreeActive = isOrActive && isFreeLlmModel('openrouter', { id: settings.agent.model });
  const hasActiveAgent = settings.agent.provider !== 'offline';
  const nvidiaKey = settings.keys.nvidia?.trim() ?? '';
  const isNvidiaActive = settings.agent.provider === 'nvidia';
  const connectedAbove = [
    ...(orKey ? ['OpenRouter'] : []),
    ...(nvidiaKey ? ['NVIDIA NIM'] : []),
  ];

  const activeAgentSummary = (() => {
    const p = settings.agent.provider;
    if (p === 'offline') return null;
    if (p === 'host_account') {
      const slot = WAVE2_ACCOUNT_SLOTS.find((s) => s.id === settings.activeHostAccountId);
      const subModel = settings.agent.model?.includes('/') ? settings.agent.model.split('/')[1] : '';
      return {
        brand: (slot?.id ?? 'antigravity') as 'antigravity' | 'codex' | 'claude',
        title: slot?.label ?? 'Local account',
        detail: subModel ? `${subModel} · Full agent with tools and images` : 'Full agent with tools and images',
      };
    }
    if (p === 'local_gateway') {
      const gw = activeLocalGateway(settings);
      return {
        brand: 'local' as const,
        title: gw?.name ?? 'Local service',
        detail: settings.agent.model || 'Local OpenAI-compatible gateway',
      };
    }
    if (p === 'openrouter') {
      return {
        brand: 'openrouter' as const,
        title: isOrFreeActive ? 'OpenRouter Free' : 'OpenRouter',
        detail: settings.agent.model || 'OpenRouter agent',
      };
    }
    return {
      brand: (p === 'nvidia' ? 'nvidia' : 'openrouter') as 'nvidia' | 'openrouter',
      title: p === 'nvidia' ? 'NVIDIA NIM' : (PROVIDER_LABELS[p as RemoteProviderId] ?? p),
      detail: settings.agent.model || 'API agent',
    };
  })();

  const newEnvProviders = envFound.filter((c) => !c.alreadySaved).map((c) => c.provider);

  const orQuotaText = orQuota && (typeof orQuota.freeModelDailyRequests === 'number' || typeof orQuota.freeModelDailyLimit === 'number')
    ? typeof orQuota.freeModelDailyRemaining === 'number'
      ? `${orQuota.freeModelDailyRemaining} free requests left today (${orQuota.freeModelDailyRequests ?? 0}/${orQuota.freeModelDailyLimit ?? ''})`
      : `Free daily requests: ${orQuota.freeModelDailyRequests ?? 0}${typeof orQuota.freeModelDailyLimit === 'number' ? ` / ${orQuota.freeModelDailyLimit}` : ''}`
    : '';

  return (
    <>
      {activeAgentSummary ? (
        <SetGroup icon={Bot} title="Your agent">
          <div className="acc-slot-row" data-testid="active-agent-summary">
            <div className="acc-slot-lead">
              <AccessBrandIcon id={activeAgentSummary.brand} />
              <div className="acc-slot-main">
                <div className="acc-slot-title">
                  <span className="prov-name">{activeAgentSummary.title}</span>
                  <span className="acc-status is-connected">Active</span>
                </div>
                <span className="acc-slot-detail faint">{activeAgentSummary.detail}</span>
              </div>
            </div>
            <Button size="sm" variant="ghost" onClick={stopActiveAgent}>
              Stop
            </Button>
          </div>
        </SetGroup>
      ) : null}

      <SetGroup icon={WandSparkles} title="AI access">
        <div className="acc-hero">
          <div className="acc-hero-head">
            <AccessBrandIcon id="openrouter" />
            <div className="acc-hero-copy">
              <div className="acc-slot-title">
                <span className="prov-name">OpenRouter</span>
                <AccessBadge kind={settings.openrouterFreeOnly ? 'free' : 'api'} />
                {orKey ? (
                  <span className={`acc-status ${isOrActive ? 'is-in-use' : 'is-standby'}`}>
                    {isOrActive ? 'In use' : 'Connected'}
                  </span>
                ) : null}
              </div>
              {orQuotaText || !orKey ? (
                <span className="acc-slot-detail faint" data-testid={orQuotaText ? 'or-free-quota' : undefined}>
                  {orQuotaText || 'Free models via OAuth'}
                </span>
              ) : null}
            </div>
          </div>

          <div className="acc-hero-actions">
            {!orKey ? (
              <Button size="sm" variant={hasActiveAgent ? 'secondary' : 'primary'} icon={Link2} onClick={startOpenRouterOAuth}>
                Sign in
              </Button>
            ) : !isOrActive ? (
              <Button
                size="sm"
                variant={hasActiveAgent ? 'secondary' : 'primary'}
                onClick={() => {
                  if (settings.openrouterFreeOnly) {
                    activateOpenRouterFreeAgent();
                    toast('OpenRouter Free is active for your agent', 'success');
                  } else {
                    activateLlmProvider('openrouter');
                    toast('OpenRouter is active for your agent', 'success');
                  }
                }}
              >
                Use
              </Button>
            ) : (
              <span className="acc-active-note">In use</span>
            )}
            <Button size="sm" variant="ghost" onClick={() => setManageOr((v) => !v)}>
              {manageOr ? 'Done' : orKey ? 'Manage' : 'API key'}
            </Button>
          </div>

          <div className="prov-sub-toggle" title="Keeps your agent on $0 models (image/video billing unchanged)">
            <div className="prov-sub-copy">
              <span className="prov-sub-label">Free agent models only <span className="faint">(optional filter)</span></span>
              <span className="acc-slot-detail faint">Optional filter for OpenRouter models — does not connect or activate your API key.</span>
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

          {manageOr ? (
            <div className="acc-keys-list">
              <ProviderRow id="openrouter" autoFocus={!orKey} showAgentUse={false} />
              {orKey ? (
                <div className="gw-actions">
                  <Button size="sm" variant="ghost" icon={Link2} onClick={startOpenRouterOAuth}>
                    Reconnect OAuth
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      void saveKey('openrouter', '');
                      if (settings.agent.provider === 'openrouter') stopActiveAgent();
                      setManageOr(false);
                      toast('OpenRouter disconnected', 'info');
                    }}
                  >
                    Disconnect
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="acc-slot-row" data-tip="Free developer credits with an NVIDIA key">
          <div className="acc-slot-lead">
            <AccessBrandIcon id="nvidia" />
            <div className="acc-slot-main">
              <div className="acc-slot-title">
                <span className="prov-name">NVIDIA NIM</span>
                <AccessBadge kind="free" />
                {nvidiaKey ? (
                  <span className={`acc-status ${isNvidiaActive ? 'is-in-use' : 'is-standby'}`}>
                    {isNvidiaActive ? 'In use' : 'Connected'}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
          <div className="gw-actions">
            {nvidiaKey && !isNvidiaActive ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  activateLlmProvider('nvidia');
                  toast('NVIDIA NIM is active for your agent', 'success');
                }}
              >
                Use
              </Button>
            ) : !nvidiaKey ? (
              <Button size="sm" variant="secondary" onClick={() => setEditingKey('nvidia')}>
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
      </SetGroup>

      <HostAccountsSection />

      <LocalGatewaysSection />

      <McpServersSection />

      <SetGroup icon={KeyRound} title="API keys">
        {warning ? (
          <div className="set-warn" role="status" title={warning}>
            Using local keys.json (system keyring unavailable)
          </div>
        ) : null}
        <TavilyKeySection
          saved={Boolean(settings.keys.tavily?.trim())}
          renderEditor={() => <ProviderRow id="tavily" autoFocus={!settings.keys.tavily?.trim()} showAgentUse={false} />}
        />
        {connectedExtra.length > 0 && connectedAbove.length > 0 ? (
          <p className="set-note">Connected in AI access above: {connectedAbove.join(', ')}.</p>
        ) : null}
        {connectedExtra.length === 0 && !editingKey && !pickerOpen && !(envState === 'done' && envFound.length > 0) && envState !== 'error' ? (
          <p className="set-note">
            {envState === 'done' && envFound.length === 0
              ? (connectedAbove.length
                ? `${connectedAbove.join(', ')} connected in AI access · No extra keys found in environment`
                : 'No keys found in environment')
              : (connectedAbove.length
                ? `${connectedAbove.join(', ')} connected in AI access · No other provider keys saved`
                : 'No API keys saved · Scan environment or add a provider')}
          </p>
        ) : null}
        {connectedExtra.map((p) => {
          const meta = providerMeta(p);
          const isEditing = editingKey === p;
          if (isEditing) {
            return (
              <div key={p} className="gw-row">
                <ProviderRow key={p} id={p} />
                <div className="gw-form-actions">
                  <Button size="sm" variant="ghost" onClick={() => setEditingKey(null)}>Done</Button>
                </div>
              </div>
            );
          }
          return (
            <div key={p} className="acc-slot-row" data-provider-status={p}>
              <div className="acc-slot-lead">
                <div className="acc-slot-title">
                  <span className="dot dot-ready" role="img" aria-label="Connected" data-tip="Connected" />
                  <span className="prov-name">{meta.label}</span>
                  <AccessBadge kind={meta.accessKind} />
                </div>
              </div>
              <div className="gw-actions">
                <Button size="sm" variant="ghost" onClick={() => setEditingKey(p)}>Replace</Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    void saveKey(p, '');
                    if (settings.agent.provider === p) stopActiveAgent();
                    toast(`${meta.label} disconnected`, 'info');
                  }}
                >
                  Disconnect
                </Button>
              </div>
            </div>
          );
        })}

        {editingKey && !connectedExtra.includes(editingKey) ? (
          <div className="gw-row">
            <ProviderRow id={editingKey} autoFocus showAgentUse={editingKey !== 'nvidia'} />
            <div className="gw-form-actions">
              <Button size="sm" variant="ghost" onClick={() => setEditingKey(null)}>Cancel</Button>
            </div>
          </div>
        ) : null}

        {pickerOpen && unconnectedExtra.length > 0 ? (
          <div className="gw-actions" role="group" aria-label="Choose API provider">
            {unconnectedExtra.map((p) => (
              <Button
                key={p}
                size="sm"
                variant="ghost"
                onClick={() => {
                  setEditingKey(p);
                  setPickerOpen(false);
                }}
              >
                {providerMeta(p).label.replace(' (Dev credits)', '')}
              </Button>
            ))}
          </div>
        ) : null}

        {envState === 'error' ? (
          <div className="gw-test-status is-error" role="status">Could not check local environment variables.</div>
        ) : null}

        {envState === 'done' && envFound.length > 0 ? (
          envFound.map((c) => {
            const label = providerMeta(c.provider).label.replace(' (Dev credits)', '');
            const busy = importingEnv === c.provider || importingEnv === 'all';
            const hasBrand = c.provider === 'nvidia' || c.provider === 'openrouter';
            return (
              <div key={c.provider} className="acc-slot-row" data-env-provider={c.provider}>
                <div className="acc-slot-lead">
                  {hasBrand ? <AccessBrandIcon id={c.provider as 'nvidia' | 'openrouter'} /> : null}
                  <div className="acc-slot-main">
                    <div className="acc-slot-title">
                      <span className="prov-name">{label}</span>
                      {c.alreadySaved && !c.sameAsSaved ? (
                        <span className="acc-slot-detail faint">Different key</span>
                      ) : null}
                    </div>
                    <code className="env-key-meta">{c.last4 ? `${c.envVar} · ••••${c.last4}` : c.envVar}</code>
                  </div>
                </div>
                <div className="gw-actions">
                  {c.sameAsSaved ? (
                    <span className="dot dot-ready" role="img" aria-label="Saved" data-tip="Saved" />
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => void runImportEnv([c.provider])}
                    >
                      {c.alreadySaved ? 'Replace' : 'Import'}
                    </Button>
                  )}
                </div>
              </div>
            );
          })
        ) : null}

        {envState === 'done' && newEnvProviders.length > 1 ? (
          <div className="gw-form-actions">
            <Button
              size="sm"
              variant="secondary"
              disabled={importingEnv !== null}
              onClick={() => void runImportEnv(newEnvProviders)}
            >
              Import all ({newEnvProviders.length})
            </Button>
          </div>
        ) : null}

        <div className="acc-section-bar">
          <Button
            size="sm"
            variant="secondary"
            loading={envState === 'scanning'}
            data-tip="Detect keys from environment variables"
            onClick={() => void scanEnvKeys()}
          >
            Detect
          </Button>
          {unconnectedExtra.length > 0 ? (
            <Button
              size="sm"
              variant="ghost"
              icon={Plus}
              data-tip="Add API provider key"
              onClick={() => setPickerOpen((v) => !v)}
            >
              Add
            </Button>
          ) : null}
        </div>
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
