import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, Eye, EyeOff, Globe } from '../../ui/icons';
import {
  WEB_SEARCH_KEY_PROVIDERS,
  type WebSearchKeyProvider,
} from '../../../engine/webResearchTypes';
import {
  WEB_SEARCH_MAX_SOURCES_OPTIONS,
  getWebSearchMaxSources,
  setWebSearchMaxSources,
} from '../../../engine/webResearch';
import { LOCAL_WRITE } from '../../../lib/disk';
import { hostFetch } from '../../../lib/hostFetch';
import { toast } from '../../../store/store';
import { Button } from '../../ui/primitives';
import { SetGroup } from './SettingsRows';

interface PluginMeta {
  id: WebSearchKeyProvider;
  priority: number;
  label: string;
  envVar: string;
  hint: string;
  keyUrl: string;
}

const WEB_PLUGINS: readonly PluginMeta[] = [
  { id: 'langsearch', priority: 1, label: '1. LangSearch', envVar: 'LANGSEARCH_API_KEY', hint: 'General web search with highlights', keyUrl: 'https://langsearch.com/api-keys' },
  { id: 'tavily', priority: 2, label: '2. Tavily', envVar: 'TAVILY_API_KEY', hint: 'Web & news search (replaces Tavily keyless)', keyUrl: 'https://app.tavily.com/home' },
  { id: 'exa', priority: 3, label: '3. Exa', envVar: 'EXA_API_KEY', hint: 'Neural search with highlights', keyUrl: 'https://dashboard.exa.ai/api-keys' },
  { id: 'consensus', priority: 4, label: '4. Consensus · Science', envVar: 'CONSENSUS_API_KEY', hint: 'Academic papers (#1 for science queries)', keyUrl: 'https://consensus.app/home/api/' },
];

type PluginKeyState = Record<WebSearchKeyProvider, { set: boolean; last4: string }>;

interface WebEnvCandidate {
  provider: WebSearchKeyProvider;
  envVar: string;
  last4: string;
  alreadySaved: boolean;
  sameAsSaved: boolean;
}

const EMPTY_STATE: PluginKeyState = {
  langsearch: { set: false, last4: '' },
  tavily: { set: false, last4: '' },
  exa: { set: false, last4: '' },
  consensus: { set: false, last4: '' },
};

const isWebSearchKeyProvider = (p: unknown): p is WebSearchKeyProvider =>
  typeof p === 'string' && (WEB_SEARCH_KEY_PROVIDERS as readonly string[]).includes(p);

function parseProvidersStatus(raw: unknown): PluginKeyState {
  const providers = (raw && typeof raw === 'object' ? (raw as { providers?: Record<string, { set?: boolean; last4?: string }> }).providers : null) ?? {};
  const next = { ...EMPTY_STATE };
  for (const id of WEB_SEARCH_KEY_PROVIDERS) {
    const entry = providers[id];
    next[id] = entry?.set ? { set: true, last4: typeof entry.last4 === 'string' ? entry.last4 : '' } : { set: false, last4: '' };
  }
  return next;
}

/** Settings -> Models & Access: collapsible optional API-key search plugins (zero keys required). */
export function WebSearchPluginsSection() {
  const [open, setOpen] = useState(false);
  const [maxSources, setMaxSources] = useState<number>(getWebSearchMaxSources);
  const [status, setStatus] = useState<PluginKeyState>(EMPTY_STATE);
  const [editing, setEditing] = useState<WebSearchKeyProvider | null>(null);
  const [draft, setDraft] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [envState, setEnvState] = useState<'idle' | 'scanning' | 'done' | 'error'>('idle');
  const [envFound, setEnvFound] = useState<WebEnvCandidate[]>([]);
  const statusSeqRef = useRef(0);

  const refreshStatus = useCallback(async () => {
    const seq = ++statusSeqRef.current;
    try {
      const r = await hostFetch('/x/store/keys', { cache: 'no-store' });
      if (!r.ok) return;
      const data: unknown = await r.json();
      if (seq !== statusSeqRef.current) return;
      setStatus(parseProvidersStatus(data));
    } catch {
      /* server offline or mocked */
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const connectedCount = WEB_SEARCH_KEY_PROVIDERS.filter((id) => status[id].set).length;
  const summaryLabel = connectedCount > 0 ? `${connectedCount} connected` : 'Keyless';

  const maybeToastWarning = (data: unknown) => {
    if (data && typeof data === 'object' && typeof (data as { warning?: unknown }).warning === 'string') {
      const warn = (data as { warning: string }).warning.trim();
      if (warn) toast(warn, 'info');
    }
  };

  const handleSave = async (id: WebSearchKeyProvider) => {
    const clean = draft.trim();
    if (!clean) return;
    setBusyId(id);
    statusSeqRef.current++;
    try {
      const r = await hostFetch(`/x/store/keys/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...LOCAL_WRITE },
        body: JSON.stringify({ key: clean }),
      });
      if (!r.ok) {
        toast('Could not save web search key.', 'error');
        return;
      }
      const data: unknown = await r.json();
      statusSeqRef.current++;
      setStatus(parseProvidersStatus(data));
      setEnvFound((prev) => prev.map((c) => (c.provider === id ? { ...c, alreadySaved: true, sameAsSaved: false } : c)));
      setDraft('');
      setShowKey(false);
      setEditing(null);
      toast(`${WEB_PLUGINS.find((p) => p.id === id)?.label ?? id} key saved`, 'success');
      maybeToastWarning(data);
    } catch {
      toast('Could not save web search key.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (id: WebSearchKeyProvider) => {
    setBusyId(id);
    statusSeqRef.current++;
    try {
      const r = await hostFetch(`/x/store/keys/${id}`, {
        method: 'DELETE',
        headers: LOCAL_WRITE,
      });
      if (!r.ok) {
        toast('Could not remove web search key.', 'error');
        return;
      }
      statusSeqRef.current++;
      setStatus((prev) => ({ ...prev, [id]: { set: false, last4: '' } }));
      setEnvFound((prev) => prev.map((c) => (c.provider === id ? { ...c, alreadySaved: false, sameAsSaved: false } : c)));
      if (editing === id) {
        setEditing(null);
        setDraft('');
        setShowKey(false);
      }
      toast(`${WEB_PLUGINS.find((p) => p.id === id)?.label ?? id} key removed`, 'info');
    } catch {
      toast('Could not remove web search key.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleProbeEnv = async () => {
    setEnvState('scanning');
    try {
      const r = await hostFetch('/x/store/keys/env/probe', {
        method: 'POST',
        headers: LOCAL_WRITE,
        cache: 'no-store',
      });
      if (!r.ok) {
        setEnvState('error');
        setEnvFound([]);
        return;
      }
      const data = (await r.json()) as { detected?: Array<{ provider: unknown; envVar: string; last4: string; alreadySaved: boolean; sameAsSaved: boolean }> };
      const filtered: WebEnvCandidate[] = Array.isArray(data.detected)
        ? data.detected
            .filter((d): d is WebEnvCandidate => isWebSearchKeyProvider(d.provider))
            .map((d) => ({
              provider: d.provider,
              envVar: d.envVar,
              last4: d.last4,
              alreadySaved: Boolean(d.alreadySaved),
              sameAsSaved: Boolean(d.sameAsSaved),
            }))
        : [];
      setEnvFound(filtered);
      setEnvState('done');
    } catch {
      setEnvState('error');
      setEnvFound([]);
    }
  };

  const handleImportEnv = async (targets: WebSearchKeyProvider[]) => {
    if (!targets.length) return;
    setBusyId(targets.length === 1 ? targets[0] : 'env-all');
    statusSeqRef.current++;
    try {
      const r = await hostFetch('/x/store/keys/env/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...LOCAL_WRITE },
        body: JSON.stringify({ providers: targets }),
      });
      if (!r.ok) {
        toast('Could not import web search key from environment.', 'error');
        return;
      }
      const data = (await r.json()) as {
        imported?: Array<{ provider: string; envVar: string }>;
        providers?: Record<string, { set?: boolean; last4?: string }>;
        warning?: string;
      };
      statusSeqRef.current++;
      setStatus(parseProvidersStatus(data));
      const importedIds = new Set((data.imported ?? []).map((item) => item.provider));
      setEnvFound((prev) => prev.map((c) => (importedIds.has(c.provider) ? { ...c, alreadySaved: true, sameAsSaved: true } : c)));
      if (data.imported?.length) {
        toast(
          data.imported.length === 1
            ? `Imported ${data.imported[0].envVar}`
            : `Imported ${data.imported.length} web search keys`,
          'success',
        );
      }
      maybeToastWarning(data);
    } catch {
      toast('Could not import web search key from environment.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const newEnvIds = envFound.filter((c) => !c.alreadySaved).map((c) => c.provider);

  const toggleOpen = () => {
    setOpen((prev) => {
      if (prev) {
        setEditing(null);
        setDraft('');
        setShowKey(false);
      }
      return !prev;
    });
  };

  return (
    <SetGroup>
      <div className="acc-slot-row" data-web-search-plugins-header="">
        <div className="acc-slot-lead">
          <Globe size={14} aria-hidden />
          <div className="acc-slot-main">
            <div className="acc-slot-title">
              <span className="prov-name">Web Search plugins (optional)</span>
              <span className="acc-slot-detail faint" data-web-search-plugins-count="">{summaryLabel}</span>
            </div>
          </div>
        </div>
        <div className="gw-actions">
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={open}
            aria-controls="web-search-plugins-body"
            aria-label={open ? 'Collapse Web Search plugins' : 'Expand Web Search plugins'}
            onClick={toggleOpen}
          >
            {open ? <ChevronUp size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
          </Button>
        </div>
      </div>

      {open ? (
        <div id="web-search-plugins-body" className="web-search-plugins-body">
          <p className="set-note">
            At most 1 configured plugin runs per query (highest priority, or Consensus for science); on error or quota limit, OGS falls back to free keyless search.
          </p>

          <div className="acc-slot-row" data-web-search-max-sources="">
            <div className="acc-slot-lead">
              <div className="acc-slot-main">
                <span className="prov-name">Results per search</span>
                <span className="acc-slot-detail faint">More sources give broader coverage; default 8 keeps turns fast.</span>
              </div>
            </div>
            <div className="searches-filter" role="group" aria-label="Results per web search">
              {WEB_SEARCH_MAX_SOURCES_OPTIONS.map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={maxSources === n}
                  className={`searches-filter-btn${maxSources === n ? ' is-active' : ''}`}
                  onClick={() => setMaxSources(setWebSearchMaxSources(n))}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          {WEB_PLUGINS.map((plugin) => {
            const st = status[plugin.id];
            const isEditing = editing === plugin.id;
            const busy = busyId === plugin.id || busyId === 'env-all';
            const statusText = st.set ? (st.last4 ? `Connected · ****${st.last4}` : 'Connected') : 'Optional';

            return (
              <div key={plugin.id} className="gw-row" data-web-search-plugin={plugin.id}>
                <div className="acc-slot-row">
                  <div className="acc-slot-lead">
                    <span className={`dot ${st.set ? 'dot-ready' : 'dot-off'}`} aria-hidden />
                    <div className="acc-slot-main">
                      <div className="acc-slot-title">
                        <span className="prov-name">{plugin.label}</span>
                        <span className="acc-slot-detail faint">{statusText}</span>
                      </div>
                      <span className="acc-slot-detail faint">{plugin.hint}</span>
                    </div>
                  </div>
                  <div className="gw-actions">
                    {!st.set ? (
                      <a
                        className="btn btn-sm btn-ghost web-plugin-getkey"
                        href={plugin.keyUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Sign in or get a free ${plugin.label} API key`}
                      >
                        Get key
                        <ExternalLink size={11} aria-hidden />
                      </a>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        if (isEditing) {
                          setEditing(null);
                          setDraft('');
                        } else {
                          setEditing(plugin.id);
                          setDraft('');
                          setShowKey(false);
                        }
                      }}
                    >
                      {isEditing ? 'Cancel' : st.set ? 'Replace' : 'Add key'}
                    </Button>
                    {st.set ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => void handleRemove(plugin.id)}
                      >
                        Remove
                      </Button>
                    ) : null}
                  </div>
                </div>

                {isEditing ? (
                  <div className="gw-form-actions">
                    <input
                      type={showKey ? 'text' : 'password'}
                      className="set-input"
                      aria-label={`${plugin.label} API key`}
                      placeholder={`Paste ${plugin.envVar}`}
                      value={draft}
                      autoComplete="off"
                      spellCheck={false}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && draft.trim()) void handleSave(plugin.id);
                      }}
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={showKey ? 'Hide key' : 'Show key'}
                      onClick={() => setShowKey((v) => !v)}
                    >
                      {showKey ? <EyeOff size={13} aria-hidden /> : <Eye size={13} aria-hidden />}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy || !draft.trim()}
                      onClick={() => void handleSave(plugin.id)}
                    >
                      Save
                    </Button>
                  </div>
                ) : null}
              </div>
            );
          })}

          {envState === 'error' ? (
            <div className="gw-test-status is-error" role="status">Could not check environment variables.</div>
          ) : null}

          {envState === 'done' && envFound.length === 0 ? (
            <p className="set-note">No web search keys found in environment.</p>
          ) : null}

          {envState === 'done' && envFound.length > 0 ? (
            envFound.map((c) => {
              const plugin = WEB_PLUGINS.find((p) => p.id === c.provider);
              const busy = busyId === c.provider || busyId === 'env-all';
              return (
                <div key={c.provider} className="acc-slot-row" data-web-env-provider={c.provider}>
                  <div className="acc-slot-lead">
                    <div className="acc-slot-main">
                      <div className="acc-slot-title">
                        <span className="prov-name">{plugin?.label ?? c.provider}</span>
                      </div>
                      <code className="env-key-meta">{c.last4 ? `${c.envVar} · ****${c.last4}` : c.envVar}</code>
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
                        onClick={() => void handleImportEnv([c.provider])}
                      >
                        {c.alreadySaved ? 'Replace' : 'Import'}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })
          ) : null}

          <div className="acc-section-bar">
            <Button
              size="sm"
              variant="secondary"
              loading={envState === 'scanning'}
              onClick={() => void handleProbeEnv()}
            >
              Detect from environment
            </Button>
            {envState === 'done' && newEnvIds.length > 1 ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={busyId !== null}
                onClick={() => void handleImportEnv(newEnvIds)}
              >
                Import all ({newEnvIds.length})
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </SetGroup>
  );
}
