import { useState } from 'react';
import { Check, Eye, EyeOff, Network, Plus, RefreshCw, Trash2 } from '../../ui/icons';
import {
  activeLocalGateway,
  LOCAL_GATEWAY_PRESETS,
  type LocalGatewayConfig,
  type LocalGatewayPreset,
} from '../../../engine/accessTypes';
import { LOCAL_WRITE } from '../../../lib/disk';
import { setSettings, toast, useStore } from '../../../store/store';
import { AccessBadge } from '../../ui/AccessBadge';
import { Button, Toggle } from '../../ui/primitives';
import { SetGroup } from './SettingsRows';

type TestState = { status: 'testing' | 'ok' | 'error'; message: string };

const PRESET_ORDER: LocalGatewayPreset[] = ['omniroute', 'freellm', 'ollama', 'lmstudio', 'custom'];

function isLoopbackUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    return u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]';
  } catch {
    return false;
  }
}

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

async function readGatewayError(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  if (!text) return `Gateway returned HTTP ${res.status}`;
  try {
    const parsed = JSON.parse(text) as { error?: string | { message?: string }; message?: string };
    if (typeof parsed.error === 'string' && parsed.error) return parsed.error;
    if (parsed.error && typeof parsed.error === 'object' && parsed.error.message) return parsed.error.message;
    if (parsed.message) return parsed.message;
  } catch {
    /* plain text response */
  }
  return text.slice(0, 180);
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

  const selectPreset = (next: LocalGatewayPreset) => {
    setPreset(next);
    setName(LOCAL_GATEWAY_PRESETS[next].label);
    setBaseUrl(LOCAL_GATEWAY_PRESETS[next].defaultUrl);
    setFormError('');
  };

  const openAdd = () => {
    selectPreset('omniroute');
    setApiKey('');
    setShowKey(false);
    setFormError('');
    setAdding(true);
  };

  const addGateway = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = normalizeBaseUrl(baseUrl);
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
      activeLocalGatewayId: s.activeLocalGatewayId || created.id,
    }));
    setAdding(false);
    setApiKey('');
    setFormError('');
    toast(`${cleanName} added`, 'success');
  };

  const toggleGateway = (id: string, enabled: boolean) => {
    setSettings((s) => {
      const nextList = (s.localGateways ?? []).map((g) => (g.id === id ? { ...g, enabled } : g));
      const nextActive =
        s.activeLocalGatewayId === id && !enabled
          ? nextList.find((g) => g.enabled)?.id
          : s.activeLocalGatewayId || (enabled ? id : undefined);
      const anyEnabled = nextList.some((g) => g.enabled && g.baseUrl.trim());
      return {
        localGateways: nextList,
        activeLocalGatewayId: nextActive,
        ...(!anyEnabled && s.agent.provider === 'local_gateway'
          ? { agent: { ...s.agent, provider: 'offline', model: '', modelPinned: false } }
          : {}),
      };
    });
  };

  const activateGateway = (gw: LocalGatewayConfig) => {
    setSettings((s) => ({
      localGateways: (s.localGateways ?? []).map((item) => (item.id === gw.id ? { ...item, enabled: true } : item)),
      activeLocalGatewayId: gw.id,
      agent: {
        ...s.agent,
        provider: 'local_gateway',
        model: s.agent.provider === 'local_gateway' ? s.agent.model : '',
        modelPinned: false,
      },
    }));
    toast(`Active local gateway: ${gw.name}`, 'success');
  };

  const removeGateway = (gw: LocalGatewayConfig) => {
    setSettings((s) => {
      const nextList = (s.localGateways ?? []).filter((item) => item.id !== gw.id);
      const nextActive =
        s.activeLocalGatewayId === gw.id ? nextList.find((item) => item.enabled)?.id : s.activeLocalGatewayId;
      const anyEnabled = nextList.some((item) => item.enabled && item.baseUrl.trim());
      return {
        localGateways: nextList,
        activeLocalGatewayId: nextActive,
        ...(!anyEnabled && s.agent.provider === 'local_gateway'
          ? { agent: { ...s.agent, provider: 'offline', model: '', modelPinned: false } }
          : {}),
      };
    });
    setTests((prev) => {
      const next = { ...prev };
      delete next[gw.id];
      return next;
    });
    toast(`${gw.name} removed`, 'info');
  };

  const testConnection = async (gw: LocalGatewayConfig) => {
    const base = normalizeBaseUrl(gw.baseUrl);
    setTests((prev) => ({ ...prev, [gw.id]: { status: 'testing', message: 'Testing…' } }));
    try {
      const headers: Record<string, string> = {
        'X-OGS-Target': `${base}/models`,
        'X-OGS-Method': 'GET',
        ...LOCAL_WRITE,
      };
      if (gw.apiKey?.trim()) headers.Authorization = `Bearer ${gw.apiKey.trim()}`;
      const res = await fetch('/x/store/local-gateway', { method: 'POST', headers });
      if (!res.ok) {
        const msg = await readGatewayError(res);
        setTests((prev) => ({ ...prev, [gw.id]: { status: 'error', message: msg } }));
        return;
      }
      const data = (await res.json()) as { data?: unknown[]; models?: unknown[] };
      const count = Array.isArray(data.data) ? data.data.length : Array.isArray(data.models) ? data.models.length : 0;
      setTests((prev) => ({
        ...prev,
        [gw.id]: { status: 'ok', message: `Connected · ${count} ${count === 1 ? 'model' : 'models'}` },
      }));
    } catch (err) {
      setTests((prev) => ({
        ...prev,
        [gw.id]: { status: 'error', message: err instanceof Error && err.message ? err.message : `Could not reach ${base}` },
      }));
    }
  };

  return (
    <SetGroup icon={Network} title="Local gateways">
      {gateways.length === 0 ? (
        <p className="set-note">
          Connect Ollama, LM Studio, FreeLLMAPI, OmniRoute, or any local OpenAI-compatible <code>/v1</code> endpoint.
        </p>
      ) : (
        gateways.map((gw) => {
          const isActive = usingLocalGateway && activeGw?.id === gw.id;
          const isSelected = settings.activeLocalGatewayId === gw.id;
          const test = tests[gw.id];
          return (
            <div key={gw.id} className="gw-row" data-gateway-id={gw.id}>
              <div className="gw-head">
                <div className="gw-title">
                  <span className={`dot ${!gw.enabled ? 'dot-off' : test?.status === 'error' ? 'dot-error' : isActive || test?.status === 'ok' ? 'dot-ready' : ''}`} />
                  <span className="prov-name">{gw.name}</span>
                  <AccessBadge kind="local" />
                  <span className="gw-preset faint">{LOCAL_GATEWAY_PRESETS[gw.preset]?.label ?? 'Custom'}</span>
                  {isActive ? <span className="gw-active-pill">Active</span> : isSelected ? <span className="gw-active-pill is-standby">Default</span> : null}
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
                  icon={RefreshCw}
                  loading={test?.status === 'testing'}
                  onClick={() => void testConnection(gw)}
                >
                  Test connection
                </Button>
                <Button
                  size="sm"
                  variant={isActive ? 'secondary' : 'primary'}
                  icon={isActive ? Check : undefined}
                  disabled={isActive}
                  onClick={() => activateGateway(gw)}
                >
                  {isActive ? 'Active' : 'Use as active'}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={Trash2}
                  aria-label={`Remove ${gw.name}`}
                  onClick={() => removeGateway(gw)}
                >
                  Remove
                </Button>
              </div>
            </div>
          );
        })
      )}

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
              <span className="field-label">API key (optional)</span>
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
          {formError ? <div className="prov-error" role="alert">{formError}</div> : null}
          <div className="gw-form-actions">
            <Button size="sm" variant="ghost" onClick={() => { setAdding(false); setFormError(''); }}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" type="submit">
              Save service
            </Button>
          </div>
        </form>
      ) : (
        <div className="gw-add-bar">
          <Button size="sm" variant="secondary" icon={Plus} onClick={openAdd}>
            Add local or compatible service
          </Button>
        </div>
      )}
    </SetGroup>
  );
}
