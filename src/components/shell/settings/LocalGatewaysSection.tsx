import { useRef, useState } from 'react';
import { Copy, Ellipsis, ExternalLink, Eye, EyeOff, Network, Plus, Trash2 } from '../../ui/icons';
import {
  activeLocalGateway,
  LOCAL_GATEWAY_PRESETS,
  type LocalGatewayConfig,
  type LocalGatewayPreset,
} from '../../../engine/accessTypes';
import { loadLlmCatalog } from '../../../engine/catalog';
import { isLoopbackUrl, normalizeGatewayBaseUrl, testLocalGateway } from '../../../engine/providers/localGateway';
import { setCatalog, setSettings, toast, useStore } from '../../../store/store';
import { AccessBadge } from '../../ui/AccessBadge';
import { Popover, usePopover } from '../../ui/Popover';
import { Button, IconButton, MenuItem, Toggle } from '../../ui/primitives';
import { SetGroup } from './SettingsRows';

type TestState = { status: 'testing' | 'ok' | 'error'; message: string };

const PRESET_ORDER: LocalGatewayPreset[] = ['omniroute', 'freellm', 'ollama', 'lmstudio', 'custom'];
const SCAN_PRESETS: LocalGatewayPreset[] = ['ollama', 'lmstudio', 'freellm', 'omniroute'];

function GatewayOverflowMenu({ gw, onRequestRemove }: { gw: LocalGatewayConfig; onRequestRemove: () => void }) {
  const menu = usePopover();
  const copyUrl = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(gw.baseUrl)
        .then(() => toast('Copied', 'info'))
        .catch(() => toast('Could not copy', 'error'));
    }
    menu.close();
  };
  return (
    <>
      <IconButton
        ref={menu.ref}
        icon={Ellipsis}
        label={`More actions for ${gw.name}`}
        size="sm"
        className="mcp-overflow-btn"
        onClick={menu.toggle}
      />
      <Popover open={menu.open} anchor={menu.ref} onClose={menu.close} width={180} placement="bottom-start" label={`${gw.name} actions`}>
        <MenuItem icon={Copy} label="Copy URL" onClick={copyUrl} />
        <MenuItem icon={Trash2} label="Remove…" danger onClick={() => { menu.close(); onRequestRemove(); }} />
      </Popover>
    </>
  );
}

/** Settings -> Models & Access -> Local gateways: manage loopback OpenAI-compatible gateways. */
export function LocalGatewaysSection() {
  const settings = useStore((s) => s.settings);
  const gateways = settings.localGateways ?? [];
  const activeGw = activeLocalGateway(settings);
  const usingLocalGateway = settings.agent.provider === 'local_gateway';

  const [adding, setAdding] = useState(false);
  const [preset, setPreset] = useState<LocalGatewayPreset>('omniroute');
  const [name, setName] = useState(LOCAL_GATEWAY_PRESETS.omniroute.label);
  const [baseUrl, setBaseUrl] = useState(LOCAL_GATEWAY_PRESETS.omniroute.defaultUrl);
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [formError, setFormError] = useState('');
  const [tests, setTests] = useState<Record<string, TestState>>({});
  const [probe, setProbe] = useState<{ status: 'idle' | 'testing' | 'ok' | 'error'; count?: number; message?: string }>({ status: 'idle' });
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanNote, setScanNote] = useState('');
  const [removingId, setRemovingId] = useState<string | null>(null);
  const probeSeq = useRef(0);

  const scanLocalApps = async () => {
    setScanning(true);
    setScanNote('');
    try {
      const results = await Promise.all(
        SCAN_PRESETS.map(async (p) => {
          const info = LOCAL_GATEWAY_PRESETS[p];
          const res = await testLocalGateway({ baseUrl: info.defaultUrl, preset: p });
          return { preset: p, info, res };
        }),
      );
      const found = results.filter((r) => r.res.ok);
      if (!found.length) {
        setScanNote('No local apps running');
        return;
      }
      let addedCount = 0;
      setSettings((s) => {
        const cur = s.localGateways ?? [];
        const canonicalLoopback = (raw: string) =>
          normalizeGatewayBaseUrl(raw).replace(/^http:\/\/localhost(?=[:/]|$)/i, 'http://127.0.0.1');
        const existingUrls = new Set(cur.map((g) => canonicalLoopback(g.baseUrl)));
        const next: LocalGatewayConfig[] = [];
        for (const item of found) {
          const clean = normalizeGatewayBaseUrl(item.info.defaultUrl);
          if (existingUrls.has(canonicalLoopback(clean))) continue;
          next.push({
            id: `gw_${Date.now().toString(36)}_${item.preset}`,
            name: item.info.label,
            preset: item.preset,
            baseUrl: clean,
            enabled: true,
          });
        }
        addedCount = next.length;
        return next.length > 0 ? { localGateways: [...cur, ...next] } : {};
      });
      if (addedCount === 0) setScanNote('Up to date');
      else toast(`Found ${addedCount} local ${addedCount === 1 ? 'app' : 'apps'}`, 'success');
    } finally {
      setScanning(false);
    }
  };

  const probeCandidate = async (targetPreset: LocalGatewayPreset, targetUrl: string, targetKey = '') => {
    const clean = normalizeGatewayBaseUrl(targetUrl);
    if (!clean || !isLoopbackUrl(clean)) {
      setProbe({ status: 'idle' });
      return;
    }
    const seq = ++probeSeq.current;
    const label = LOCAL_GATEWAY_PRESETS[targetPreset].label;
    setProbe({ status: 'testing', message: `Checking ${label} on this computer…` });
    const res = await testLocalGateway({ baseUrl: clean, apiKey: targetKey.trim() || undefined });
    if (seq !== probeSeq.current) return;
    if (res.ok) {
      setProbe({
        status: 'ok',
        count: res.models.length,
        message: `Found ${label} · ${res.models.length} ${res.models.length === 1 ? 'model' : 'models'} ready`,
      });
    } else {
      setProbe({
        status: 'error',
        message: `Couldn't find ${label} on this computer. Open ${label} and click Retry.`,
      });
    }
  };

  const selectPreset = (next: LocalGatewayPreset) => {
    const info = LOCAL_GATEWAY_PRESETS[next];
    setPreset(next);
    setName(info.label);
    setBaseUrl(info.defaultUrl);
    setFormError('');
    setShowAdvanced(next === 'custom');
    if (next !== 'custom') void probeCandidate(next, info.defaultUrl, apiKey);
    else setProbe({ status: 'idle' });
  };

  const openAdd = () => {
    setApiKey('');
    setShowKey(false);
    setFormError('');
    setAdding(true);
    selectPreset('omniroute');
  };

  const saveGateway = (activateImmediately: boolean) => {
    const cleanUrl = normalizeGatewayBaseUrl(baseUrl);
    if (!cleanUrl || !isLoopbackUrl(cleanUrl)) {
      setFormError('Use a loopback HTTP(S) URL such as http://127.0.0.1:3001/v1 or http://localhost:11434/v1.');
      return;
    }
    const cleanName = name.trim() || LOCAL_GATEWAY_PRESETS[preset].label;
    const cleanKey = apiKey.trim();
    const created: LocalGatewayConfig = {
      id: `gw_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      preset,
      baseUrl: cleanUrl,
      ...(cleanKey ? { apiKey: cleanKey } : {}),
      enabled: true,
    };
    setSettings((s) => ({
      localGateways: [...(s.localGateways ?? []), created],
      activeLocalGatewayId: activateImmediately ? created.id : (s.activeLocalGatewayId || created.id),
      ...(activateImmediately
        ? { agent: { ...s.agent, provider: 'local_gateway', model: '', modelPinned: false } }
        : {}),
    }));
    if (activateImmediately) {
      invalidateLocalGatewayCatalog();
      void loadLlmCatalog('local_gateway', { force: true });
    }
    setAdding(false);
    setApiKey('');
    setFormError('');
    setProbe({ status: 'idle' });
    toast(activateImmediately ? `${cleanName} is active for your agent` : `${cleanName} added`, 'success');
  };

  const addGateway = (e: React.FormEvent) => {
    e.preventDefault();
    saveGateway(false);
  };

  const invalidateLocalGatewayCatalog = () => {
    setCatalog((c) => ({
      llm: { ...c.llm, local_gateway: [] },
      llmStatus: { ...c.llmStatus, local_gateway: 'idle' },
    }));
  };

  const toggleGateway = (id: string, enabled: boolean) => {
    let switchedActive = false;
    setSettings((s) => {
      const nextList = (s.localGateways ?? []).map((g) => (g.id === id ? { ...g, enabled } : g));
      const nextActive =
        s.activeLocalGatewayId === id && !enabled
          ? nextList.find((g) => g.enabled)?.id
          : s.activeLocalGatewayId || (enabled ? id : undefined);
      switchedActive = nextActive !== s.activeLocalGatewayId;
      const anyEnabled = nextList.some((g) => g.enabled && g.baseUrl.trim());
      return {
        localGateways: nextList,
        activeLocalGatewayId: nextActive,
        ...(!anyEnabled && s.agent.provider === 'local_gateway'
          ? { agent: { ...s.agent, provider: 'offline', model: '', modelPinned: false } }
          : switchedActive && s.agent.provider === 'local_gateway'
            ? { agent: { ...s.agent, model: '', modelPinned: false } }
            : {}),
      };
    });
    if (switchedActive) {
      invalidateLocalGatewayCatalog();
      void loadLlmCatalog('local_gateway', { force: true });
    }
  };

  const activateGateway = (gw: LocalGatewayConfig) => {
    const changingGateway = settings.activeLocalGatewayId !== gw.id || settings.agent.provider !== 'local_gateway';
    setSettings((s) => ({
      localGateways: (s.localGateways ?? []).map((item) => (item.id === gw.id ? { ...item, enabled: true } : item)),
      activeLocalGatewayId: gw.id,
      agent: {
        ...s.agent,
        provider: 'local_gateway',
        model: changingGateway ? '' : s.agent.model,
        modelPinned: false,
      },
    }));
    if (changingGateway) {
      invalidateLocalGatewayCatalog();
      void loadLlmCatalog('local_gateway', { force: true });
    }
    toast(`Active local gateway: ${gw.name}`, 'success');
  };

  const removeGateway = (gw: LocalGatewayConfig) => {
    let switchedActive = false;
    setSettings((s) => {
      const nextList = (s.localGateways ?? []).filter((item) => item.id !== gw.id);
      const nextActive =
        s.activeLocalGatewayId === gw.id ? nextList.find((item) => item.enabled)?.id : s.activeLocalGatewayId;
      switchedActive = nextActive !== s.activeLocalGatewayId;
      const anyEnabled = nextList.some((item) => item.enabled && item.baseUrl.trim());
      return {
        localGateways: nextList,
        activeLocalGatewayId: nextActive,
        ...(!anyEnabled && s.agent.provider === 'local_gateway'
          ? { agent: { ...s.agent, provider: 'offline', model: '', modelPinned: false } }
          : switchedActive && s.agent.provider === 'local_gateway'
            ? { agent: { ...s.agent, model: '', modelPinned: false } }
            : {}),
      };
    });
    if (switchedActive) {
      invalidateLocalGatewayCatalog();
      void loadLlmCatalog('local_gateway', { force: true });
    }
    setTests((prev) => {
      const next = { ...prev };
      delete next[gw.id];
      return next;
    });
    toast(`${gw.name} removed`, 'info');
  };

  const testConnection = async (gw: LocalGatewayConfig) => {
    setTests((prev) => ({ ...prev, [gw.id]: { status: 'testing', message: 'Testing…' } }));
    const res = await testLocalGateway(gw);
    if (!res.ok) {
      setTests((prev) => ({ ...prev, [gw.id]: { status: 'error', message: res.error || `Could not reach ${gw.baseUrl}` } }));
      return;
    }
    const count = res.models.length;
    setTests((prev) => ({
      ...prev,
      [gw.id]: { status: 'ok', message: `Connected · ${count} ${count === 1 ? 'model' : 'models'}` },
    }));
  };

  return (
    <SetGroup icon={Network} title="Local apps">
      {gateways.length === 0 && !adding ? (
        <p className="set-note">None connected · Ollama, LM Studio, FreeLLMAPI, OmniRoute</p>
      ) : null}

      {scanNote ? <div className="acc-slot-detail faint" role="status">{scanNote}</div> : null}

      {gateways.map((gw) => {
        const isActive = usingLocalGateway && activeGw?.id === gw.id;
        const isSelected = settings.activeLocalGatewayId === gw.id;
        const test = tests[gw.id];
        const isRemoving = removingId === gw.id;
        return (
          <div key={gw.id} className="gw-row" data-gateway-id={gw.id}>
            <div className="gw-head">
              <div className="gw-title">
                <span
                  className={`dot ${!gw.enabled ? 'dot-off' : test?.status === 'error' ? 'dot-error' : isActive || test?.status === 'ok' ? 'dot-ready' : 'dot-standby'}`}
                  role="img"
                  aria-label={!gw.enabled ? 'Disabled' : test?.status === 'error' ? 'Connection failed' : isActive ? 'Active' : 'Ready'}
                />
                <span className="prov-name">{gw.name}</span>
                <AccessBadge kind="local" />
                {isActive ? <span className="acc-active-note">Active</span> : isSelected ? <span className="acc-slot-detail faint">Default</span> : null}
              </div>
              <Toggle checked={gw.enabled} onChange={(v) => toggleGateway(gw.id, v)} label={`Enable ${gw.name}`} />
            </div>
            <div className="gw-meta">
              <code className="gw-url">{gw.baseUrl}</code>
              {test ? (
                <span className={`gw-test-status is-${test.status}`} role="status">
                  {test.message}
                </span>
              ) : null}
            </div>
            <div className="gw-actions">
              <Button
                size="sm"
                variant="secondary"
                loading={test?.status === 'testing'}
                onClick={() => void testConnection(gw)}
              >
                Test
              </Button>
              {!isActive ? (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => activateGateway(gw)}
                >
                  Use
                </Button>
              ) : null}
              <GatewayOverflowMenu gw={gw} onRequestRemove={() => setRemovingId(gw.id)} />
            </div>
            {isRemoving ? (
              <div className="mcp-remove-bar" role="region" aria-label={`Confirm removing ${gw.name}`}>
                <span>Remove &ldquo;{gw.name}&rdquo;?</span>
                <div className="gw-actions">
                  <Button size="sm" variant="ghost" onClick={() => setRemovingId(null)}>Cancel</Button>
                  <Button size="sm" variant="danger" onClick={() => { setRemovingId(null); removeGateway(gw); }}>Remove</Button>
                </div>
              </div>
            ) : null}
          </div>
        );
      })}

      {adding ? (
        <form className="gw-form" onSubmit={addGateway}>
          <div className="gw-presets" role="group" aria-label="Local service presets">
            {PRESET_ORDER.map((id) => (
              <button
                key={id}
                type="button"
                className={`ml-filter gw-preset-chip${preset === id ? ' is-active' : ''}`}
                aria-pressed={preset === id}
                onClick={() => selectPreset(id)}
              >
                {LOCAL_GATEWAY_PRESETS[id].label}
              </button>
            ))}
          </div>
          <p className="gw-preset-hint faint">{LOCAL_GATEWAY_PRESETS[preset].hint}</p>
          {probe.status !== 'idle' ? (
            <div className={`gw-test is-${probe.status}`} role="status">
              <span>{probe.message}</span>
              {probe.status === 'error' ? (
                <div className="gw-actions">
                  <Button size="sm" variant="secondary" onClick={() => void probeCandidate(preset, baseUrl, apiKey)}>
                    Retry
                  </Button>
                  {LOCAL_GATEWAY_PRESETS[preset].docsUrl ? (
                    <a
                      className="prov-link"
                      href={LOCAL_GATEWAY_PRESETS[preset].docsUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Install / setup guide <ExternalLink size={12} />
                    </a>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
          <details open={showAdvanced} onToggle={(e) => setShowAdvanced((e.currentTarget as HTMLDetailsElement).open)}>
            <summary className="faint">Advanced (custom URL &amp; local token)</summary>
            <div className="gw-fields">
              <label className="field">
                <span className="field-label">Name</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. FreeLLMAPI"
                  aria-label="Gateway name"
                />
              </label>
              <label className="field">
                <span className="field-label">Base URL</span>
                <input
                  type="url"
                  value={baseUrl}
                  onChange={(e) => { setBaseUrl(e.target.value); setFormError(''); }}
                  placeholder="http://127.0.0.1:3001/v1"
                  aria-label="Gateway base URL"
                />
              </label>
              <div className="field">
                <span className="field-label">Local token (optional · local settings only)</span>
                <div className="key-input">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="Leave blank if not required"
                    autoComplete="off"
                    spellCheck={false}
                    aria-label="Gateway API key (optional)"
                  />
                  <button type="button" aria-label={showKey ? 'Hide gateway key' : 'Show gateway key'} onClick={() => setShowKey((v) => !v)}>
                    {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </div>
            </div>
          </details>
          {formError ? <div className="prov-error" role="alert">{formError}</div> : null}
          <div className="gw-form-actions">
            <Button size="sm" variant="ghost" onClick={() => { setAdding(false); setFormError(''); setProbe({ status: 'idle' }); }}>
              Cancel
            </Button>
            {probe.status === 'ok' ? (
              <Button size="sm" variant="primary" onClick={() => saveGateway(true)}>
                Save &amp; use
              </Button>
            ) : (
              <Button size="sm" variant="primary" type="submit">
                Save
              </Button>
            )}
          </div>
        </form>
      ) : null}

      <div className="acc-section-bar">
        <Button
          size="sm"
          variant="secondary"
          loading={scanning}
          data-tip="Detect Ollama, LM Studio, FreeLLMAPI, OmniRoute"
          onClick={() => void scanLocalApps()}
        >
          Detect
        </Button>
        {!adding ? (
          <Button
            size="sm"
            variant="ghost"
            icon={Plus}
            data-tip="Add local or compatible service"
            onClick={() => openAdd()}
          >
            Add
          </Button>
        ) : null}
      </div>
    </SetGroup>
  );
}
