import { useEffect, useState } from 'react';
import { Bell, BellRing, Eye, EyeOff, ExternalLink, KeyRound, Link2, PanelTop, Plus, WandSparkles } from '../../ui/icons';
import type { OpenRouterKeyQuota } from '../../../engine/accessTypes';
import { askNotifyPermission } from '../../../lib/doneNotice';
import { importEnvKeys, probeEnvKeys, saveKey, useKeyWarning, type EnvKeyCandidate } from '../../../engine/providerKeys';
import { loadCatalogs, loadLlmCatalog, repickAgentModel } from '../../../engine/catalog';
import { activateConnection, activateLlmProvider, activateOpenRouterFreeAgent, setConnectionFreeOnly, stopActiveAgent } from '../../../engine/llmCatalog';
import { activeConnection, isConnectionFreeOnly, resolveProviderConnections, type CredentialOrigin } from '../../../engine/providerConnections';
import { getCachedHostAccounts } from '../../../engine/providers/hostAccount';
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
import { ActiveAgentCard, NvidiaNimRow, OpenRouterConnectionsList, OriginBadge } from './ParallelConnectionsBlock';
import { SetGroup, SetRow } from './SettingsRows';

function providerMeta(id: KeyProviderId) {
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

function refreshCatalogsForProviders(providers: KeyProviderId[], opts: { connected: boolean; preferRemote: boolean }) {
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

export function ProviderRow({ id, autoFocus = false, showAgentUse = true }: { id: KeyProviderId; autoFocus?: boolean; showAgentUse?: boolean }) {
  const saved = useStore((s) => s.settings.keys[id] ?? '');
  const keySource = useStore((s) => s.settings.keySources?.[id]);
  const agentProvider = useStore((s) => s.settings.agent.provider);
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

  const meta = providerMeta(id);
  const isAgentLlm = id !== 'fal';
  const isInUse = isAgentLlm && agentProvider === id;
  const origin: CredentialOrigin = keySource === 'env' ? 'env' : keySource === 'oauth' ? 'oauth' : 'keyring';

  const activateThisProvider = (loadCatalog = true) => {
    if (id === 'fal') return;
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
    const label = id === 'nvidia' ? 'NVIDIA NIM' : PROVIDER_LABELS[id];
    toast(v ? `${label} key saved` : `${label} disconnected`, 'success');
  };

  const dot = !saved ? 'off' : status === 'error' ? 'error' : isAgentLlm && !isInUse ? 'standby' : status === 'ready' ? 'ready' : 'busy';
  return (
    <div className="prov-row" data-provider={id}>
      <div className="prov-head">
        <span className={`dot dot-${dot}`} />
        <span className="prov-name">{meta.label}</span>
        <AccessBadge kind={meta.accessKind} />
        {saved ? <OriginBadge origin={origin} /> : null}
        {saved && isAgentLlm ? (
          <span className={`acc-status ${isInUse ? 'is-in-use' : 'is-standby'}`}>
            {isInUse ? 'In use' : 'Connected'}
          </span>
        ) : null}
        <span className="prov-status faint">
          {!saved
            ? 'Not connected'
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

  const hostAccounts = getCachedHostAccounts() ?? undefined;
  const connections = resolveProviderConnections(settings, hostAccounts);
  const activeConn = activeConnection(settings, hostAccounts);
  const orConns = connections.filter((c) => c.provider === 'openrouter');
  const nvidiaConn = connections.find((c) => c.provider === 'nvidia');
  const hasOr = Boolean(orKey) || orConns.length > 0;
  const singleOrConn = orConns.length === 1 ? orConns[0] : undefined;
  const orFreeFlag = singleOrConn ? isConnectionFreeOnly(settings, singleOrConn) : Boolean(settings.openrouterFreeOnly);
  const isOrActive = settings.agent.provider === 'openrouter';
  const hasActiveAgent = settings.agent.provider !== 'offline';
  const nvidiaKey = settings.keys.nvidia?.trim() ?? '';
  const connectedAbove = [
    ...(hasOr ? ['OpenRouter'] : []),
    ...(nvidiaKey || nvidiaConn ? ['NVIDIA NIM'] : []),
  ];

  const newEnvProviders = envFound.filter((c) => !c.alreadySaved).map((c) => c.provider);

  const orQuotaText = orQuota && (typeof orQuota.freeModelDailyRequests === 'number' || typeof orQuota.freeModelDailyLimit === 'number')
    ? typeof orQuota.freeModelDailyRemaining === 'number'
      ? `${orQuota.freeModelDailyRemaining} free requests left today (${orQuota.freeModelDailyRequests ?? 0}/${orQuota.freeModelDailyLimit ?? ''})`
      : `Free daily requests: ${orQuota.freeModelDailyRequests ?? 0}${typeof orQuota.freeModelDailyLimit === 'number' ? ` / ${orQuota.freeModelDailyLimit}` : ''}`
    : '';

  return (
    <>
      <ActiveAgentCard settings={settings} activeConn={activeConn} />

      <SetGroup icon={WandSparkles} title="AI access">
        <div className="acc-hero">
          <div className="acc-hero-head">
            <AccessBrandIcon id="openrouter" />
            <div className="acc-hero-copy">
              <div className="acc-slot-title">
                <span className="prov-name">OpenRouter</span>
                <AccessBadge kind={orFreeFlag ? 'free' : 'api'} />
                {singleOrConn ? <OriginBadge origin={singleOrConn.credentialOrigin} /> : null}
                {hasOr ? (
                  <span className={`acc-status ${isOrActive ? 'is-in-use' : 'is-standby'}`}>
                    {isOrActive ? 'In use' : 'Connected'}
                  </span>
                ) : null}
              </div>
              {orQuotaText || !hasOr ? (
                <span className="acc-slot-detail faint" data-testid={orQuotaText ? 'or-free-quota' : undefined}>
                  {orQuotaText || 'Free models via OAuth'}
                </span>
              ) : null}
            </div>
          </div>

          <div className="acc-hero-actions">
            {!hasOr ? (
              <Button size="sm" variant={hasActiveAgent ? 'secondary' : 'primary'} icon={Link2} onClick={startOpenRouterOAuth}>
                Sign in
              </Button>
            ) : orConns.length > 1 ? null : !isOrActive ? (
              <Button
                size="sm"
                variant={hasActiveAgent ? 'secondary' : 'primary'}
                onClick={() => {
                  if (singleOrConn) {
                    activateConnection(singleOrConn);
                    toast(`${singleOrConn.label} is active for your agent`, 'success');
                  } else if (settings.openrouterFreeOnly) {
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
              {manageOr ? 'Done' : hasOr ? 'Manage' : 'API key'}
            </Button>
          </div>

          {orConns.length > 1 ? (
            <OpenRouterConnectionsList connections={orConns} activeConnId={activeConn?.id} settings={settings} />
          ) : (
            <div className="prov-sub-toggle" title="Keeps your agent on $0 models (image/video billing unchanged)">
              <div className="prov-sub-copy">
                <span className="prov-sub-label">Free agent models only <span className="faint">(optional filter)</span></span>
                <span className="acc-slot-detail faint">Optional filter for OpenRouter models — does not connect or activate your API key.</span>
              </div>
              <Toggle
                checked={orFreeFlag}
                onChange={(v) => {
                  if (singleOrConn) {
                    setConnectionFreeOnly(singleOrConn.id, v);
                    return;
                  }
                  setSettings({ openrouterFreeOnly: v });
                  if (v && settings.agent.provider === 'openrouter' && settings.agent.model && !isFreeLlmModel('openrouter', { id: settings.agent.model })) {
                    void repickAgentModel();
                  }
                }}
                label="Free models only (:free)"
              />
            </div>
          )}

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

        <NvidiaNimRow settings={settings} nvidiaConn={nvidiaConn} onAddKey={() => setEditingKey('nvidia')} />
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
          const extraOrigin: CredentialOrigin = settings.keySources?.[p] === 'env' ? 'env' : settings.keySources?.[p] === 'oauth' ? 'oauth' : 'keyring';
          const isExtraInUse = p !== 'fal' && settings.agent.provider === p;
          return (
            <div key={p} className="acc-slot-row" data-provider-status={p}>
              <div className="acc-slot-lead">
                <div className="acc-slot-title">
                  <span className="dot dot-ready" role="img" aria-label="Connected" data-tip="Connected" />
                  <span className="prov-name">{meta.label}</span>
                  <AccessBadge kind={meta.accessKind} />
                  <OriginBadge origin={extraOrigin} />
                  {p !== 'fal' ? (
                    <span className={`acc-status ${isExtraInUse ? 'is-in-use' : 'is-standby'}`}>
                      {isExtraInUse ? 'In use' : 'Connected'}
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="gw-actions">
                {p !== 'fal' && !isExtraInUse ? (
                  <Button size="sm" variant="secondary" onClick={() => { activateLlmProvider(p); toast(`${meta.label} is active for your agent`, 'success'); }}>
                    Use
                  </Button>
                ) : null}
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
