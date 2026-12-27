import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, Plus } from '../../ui/icons';
import type { McpServerConfig, McpServerSource } from '../../../engine/accessTypes';
import { McpMark, McpServerIcon } from '../../ui/AccessBrandIcon';
import {
  canonicalMcpUrl,
  computeMcpToolSchemaHash,
  connectMcpServer,
  disconnectMcpServer,
  discoverLocalMcp,
  isMcpToolAllowed,
  isValidClientMcpUrl,
  mcpTargetSummary,
  mergeDiscoveredMcpServers,
  sanitizeMcpDisplayText,
  syncMcpStatus,
  useMcpRuntime,
} from '../../../engine/mcp/mcpClient';
import { setSettings, toast, useStore } from '../../../store/store';
import { Button, IconButton, Toggle } from '../../ui/primitives';
import { SetGroup } from './SettingsRows';

const SOURCE_LABELS: Record<McpServerSource, string> = {
  manual: 'Manual',
  claude: 'Claude',
  cursor: 'Cursor',
  antigravity: 'Antigravity',
  codex: 'Codex',
  workspace: 'Workspace',
  chat: 'Chat',
};

const EMPTY_SERVERS: McpServerConfig[] = [];

function mcpRowMeta(server: McpServerConfig, rt: ReturnType<typeof useMcpRuntime>[string]) {
  const isConnected = rt?.status === 'connected';
  const isConnecting = rt?.status === 'connecting';
  const isError = rt?.status === 'error';
  const tools = rt?.tools ?? [];
  const allowedCount = isConnected
    ? tools.filter((t) => isMcpToolAllowed(server, t.name)).length
    : 0;
  const safeName = sanitizeMcpDisplayText(server.name);
  const safeSourceLabel = server.sourceLabel ? sanitizeMcpDisplayText(server.sourceLabel) : '';
  const safeEnvKeys = (server.envKeys ?? []).map(sanitizeMcpDisplayText);
  const cmdPreview = mcpTargetSummary(server);
  const dotClass = isConnected ? 'dot-ready' : isError ? 'dot-error' : isConnecting ? 'dot-busy' : 'dot-off';
  const statusLabel = isConnected ? 'Connected' : isError ? 'Error' : isConnecting ? 'Connecting' : 'Stopped';
  const needsStdioConsent = server.transport === 'stdio' && !isConnected && !isConnecting;
  const listSub = isConnected
    ? (tools.length > 0 ? `${allowedCount}/${tools.length} tools` : 'Connected')
    : isConnecting
      ? 'Connecting…'
      : isError
        ? sanitizeMcpDisplayText(rt?.error || 'Error')
        : server.transport === 'stdio'
          ? 'Review required'
          : 'Stopped';
  const detailSub = isConnected
    ? (tools.length > 0 ? `Connected · ${allowedCount}/${tools.length} tools` : 'Connected')
    : needsStdioConsent
      ? (safeSourceLabel || `${SOURCE_LABELS[server.source]} · Review required`)
      : listSub;
  return { isConnected, isConnecting, isError, tools, allowedCount, safeName, safeSourceLabel, safeEnvKeys, cmdPreview, dotClass, statusLabel, needsStdioConsent, listSub, detailSub };
}

/** Settings -> Models & Access -> MCP servers: clean list -> drill-down detail (<) with explicit consent. */
export function McpServersSection() {
  const servers = useStore((s) => s.settings.mcpServers ?? EMPTY_SERVERS);
  const runtime = useMcpRuntime();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [detailAuth, setDetailAuth] = useState('');
  const [detailEnv, setDetailEnv] = useState<Record<string, string>>({});
  const [addingUrl, setAddingUrl] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [authHeader, setAuthHeader] = useState('');
  const [formError, setFormError] = useState('');
  const [discovering, setDiscovering] = useState(false);
  const [discoverNote, setDiscoverNote] = useState('');

  useEffect(() => {
    void syncMcpStatus();
  }, []);

  const selectedServer = selectedId ? servers.find((s) => s.id === selectedId) ?? null : null;

  const updateServer = (id: string, patch: Partial<McpServerConfig>) => {
    setSettings((s) => ({
      mcpServers: (s.mcpServers ?? []).map((item) => (item.id === id ? { ...item, ...patch } : item)),
    }));
  };

  const handleConnect = async (
    server: McpServerConfig,
    ephemeralAuth?: string,
    ephemeralEnv?: Record<string, string>,
  ): Promise<boolean> => {
    setConfirmRemove(false);
    updateServer(server.id, { consented: true });
    const res = await connectMcpServer({ ...server, consented: true }, ephemeralAuth, ephemeralEnv);
    const safeName = sanitizeMcpDisplayText(server.name);
    if (res.ok) {
      toast(`${safeName} connected (${res.tools.length} ${res.tools.length === 1 ? 'tool' : 'tools'})`, 'success');
      return true;
    }
    updateServer(server.id, { consented: false });
    toast(sanitizeMcpDisplayText(res.error || `Could not connect ${safeName}.`), 'error');
    return false;
  };

  const handleDisconnect = async (server: McpServerConfig) => {
    await disconnectMcpServer(server.id);
    updateServer(server.id, { consented: false });
    toast(`${sanitizeMcpDisplayText(server.name)} disconnected`, 'info');
  };

  const handleRemove = async (server: McpServerConfig) => {
    if (runtime[server.id]?.status === 'connected' || runtime[server.id]?.status === 'connecting') {
      await disconnectMcpServer(server.id);
    }
    setSettings((s) => ({
      mcpServers: (s.mcpServers ?? []).filter((item) => item.id !== server.id),
    }));
    setConfirmRemove(false);
    if (selectedId === server.id) setSelectedId(null);
  };

  const handleAddUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = url.trim();
    if (!isValidClientMcpUrl(cleanUrl)) {
      setFormError('Use an https:// URL (or http://localhost / 127.0.0.1) without credentials or query parameters.');
      return;
    }
    const canon = canonicalMcpUrl(cleanUrl);
    const existing = servers.find((s) => s.transport === 'http' && s.url && canonicalMcpUrl(s.url) === canon);
    if (existing) {
      setFormError(`Already configured as "${sanitizeMcpDisplayText(existing.name)}".`);
      return;
    }
    let fallbackName = 'MCP Server';
    try { fallbackName = new URL(cleanUrl).hostname; } catch { /* ignore */ }
    const token = authHeader.trim();
    const created: McpServerConfig = {
      id: `url_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim() || fallbackName,
      transport: 'http',
      source: 'manual',
      url: cleanUrl,
      ...(token ? { hasAuth: true } : {}),
      consented: true,
      allowedTools: '*',
    };
    setSettings((s) => ({ mcpServers: [...(s.mcpServers ?? []), created] }));
    const ok = await handleConnect(created, token || undefined);
    if (!ok && token) {
      setSettings((s) => ({ mcpServers: (s.mcpServers ?? []).filter((item) => item.id !== created.id) }));
      setFormError('Could not connect with the supplied URL/token. Check them and try again.');
      return;
    }
    setAddingUrl(false);
    setName('');
    setUrl('');
    setAuthHeader('');
    setFormError('');
    if (ok) setSelectedId(created.id);
  };

  const handleDiscover = async () => {
    setDiscovering(true);
    setDiscoverNote('');
    try {
      const res = await discoverLocalMcp();
      if (!res.ok) {
        setDiscoverNote(res.error || 'Scan failed');
        return;
      }
      if (!res.servers.length) {
        setDiscoverNote('No local configs found');
        return;
      }
      let changed = false;
      let toDisconnect: string[] = [];
      setSettings((s) => {
        const merged = mergeDiscoveredMcpServers(s.mcpServers ?? [], res.servers);
        toDisconnect = merged.toDisconnect;
        changed = merged.addedIds.length > 0 || merged.updatedIds.length > 0;
        return changed ? { mcpServers: merged.next } : {};
      });
      for (const id of toDisconnect) void disconnectMcpServer(id);
      if (!changed) setDiscoverNote('Up to date');
    } finally {
      setDiscovering(false);
    }
  };

  const toggleTool = (server: McpServerConfig, allNames: string[], toolName: string) => {
    const current = server.allowedTools === '*' ? new Set(allNames) : new Set(server.allowedTools);
    if (current.has(toolName)) current.delete(toolName);
    else current.add(toolName);
    const nextList = allNames.filter((n) => current.has(n));
    updateServer(server.id, { allowedTools: nextList.length === allNames.length ? '*' : nextList });
  };

  if (selectedServer) {
    const meta = mcpRowMeta(selectedServer, runtime[selectedServer.id]);
    const allToolNames = meta.tools.map((t) => t.name);

    const copyTarget = () => {
      if (meta.cmdPreview && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(meta.cmdPreview)
          .then(() => toast('Copied', 'info'))
          .catch(() => toast('Could not copy', 'error'));
      }
    };

    return (
      <SetGroup icon={McpMark} title="MCP servers">
        <div className="mcp-detail-head" data-mcp-detail={selectedServer.id}>
          <div className="acc-slot-lead">
            <IconButton
              icon={ChevronLeft}
              label="Back to MCP servers"
              size="sm"
              onClick={() => { setSelectedId(null); setConfirmRemove(false); }}
            />
            <span className="acc-brand-wrap">
              <McpServerIcon name={meta.safeName} target={meta.cmdPreview} />
              <span
                className={`dot acc-brand-dot ${meta.dotClass}`}
                role="img"
                aria-label={meta.statusLabel}
                data-tip={meta.statusLabel}
                data-status={meta.statusLabel.toLowerCase()}
              />
            </span>
            <div className="acc-slot-main">
              <span className="prov-name">{meta.safeName}</span>
              <span className={`acc-slot-detail ${meta.isError ? 'gw-test-status is-error' : 'faint'}`}>{meta.detailSub}</span>
            </div>
          </div>

          <div className="gw-actions">
            {meta.isConnected || meta.isConnecting ? (
              <Button size="sm" variant="secondary" onClick={() => void handleDisconnect(selectedServer)}>
                Stop
              </Button>
            ) : selectedServer.transport === 'http' ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  const tok = detailAuth.trim() || undefined;
                  setDetailAuth('');
                  void handleConnect(selectedServer, tok);
                }}
              >
                Connect
              </Button>
            ) : null}
          </div>
        </div>

        {selectedServer.transport === 'http' && !meta.isConnected && !meta.isConnecting ? (
          <label className="field">
            <span className="field-label">Bearer token (optional · memory only)</span>
            <input
              type="password"
              placeholder={selectedServer.hasAuth ? 'Re-enter token to reconnect' : 'Not saved to disk'}
              value={detailAuth}
              onChange={(e) => setDetailAuth(e.target.value)}
              autoComplete="off"
              aria-label="Reconnect MCP Bearer token"
            />
          </label>
        ) : null}

        {meta.needsStdioConsent ? (
          <div className="set-warn mcp-confirm-card" role="region" aria-label={`Confirm running ${meta.safeName}`}>
            <div className="mcp-confirm-head">
              <span>Run local command?</span>
              {meta.safeSourceLabel ? <span className="faint">{meta.safeSourceLabel}</span> : null}
            </div>
            {selectedServer.source === 'workspace' ? (
              <div className="mcp-warn-danger">
                Workspace .mcp.json — only allow if you trust this project folder.
              </div>
            ) : selectedServer.source === 'chat' ? (
              <div className="mcp-warn-danger">
                Proposed in chat — only allow if you trust this local command.
              </div>
            ) : null}
            <code className="mcp-cmd-box">{meta.cmdPreview}</code>
            {meta.safeEnvKeys.length ? (
              <div className="gw-fields">
                <span className="env-key-meta">Env: {meta.safeEnvKeys.join(', ')}</span>
                {meta.safeEnvKeys.map((key) => (
                  <label key={key} className="field">
                    <span className="field-label">{key} (optional · memory only)</span>
                    <input
                      type="password"
                      placeholder="Not saved to disk"
                      value={detailEnv[key] ?? ''}
                      onChange={(e) => setDetailEnv((prev) => ({ ...prev, [key]: e.target.value }))}
                      autoComplete="off"
                      aria-label={`Environment value for ${key}`}
                    />
                  </label>
                ))}
              </div>
            ) : null}
            <div className="gw-form-actions">
              <Button
                size="sm"
                variant={selectedServer.source === 'workspace' || selectedServer.source === 'chat' ? 'danger' : 'primary'}
                onClick={() => {
                  const envToSend = Object.keys(detailEnv).length ? { ...detailEnv } : undefined;
                  setDetailEnv({});
                  void handleConnect(selectedServer, undefined, envToSend);
                }}
              >
                Allow &amp; run
              </Button>
            </div>
          </div>
        ) : null}

        {meta.isConnected && meta.tools.length > 0 ? (
          <div className="mcp-detail-tools" role="region" aria-label={`${meta.safeName} tools`}>
            {meta.tools.map((tool) => {
              const checked = isMcpToolAllowed(selectedServer, tool.name);
              const isDestructive = tool.annotations?.destructiveHint === true;
              const savedEntry = selectedServer.toolApproval?.[tool.name];
              const isAuto = !isDestructive && Boolean(savedEntry && typeof savedEntry === 'object' && savedEntry.policy === 'always' && savedEntry.schemaHash);
              return (
                <div key={tool.name} className="mcp-subrow">
                  <div className="mcp-tool-label">
                    <span className="mcp-tool-name" data-tip={tool.description || undefined}>{tool.name}</span>
                    {isDestructive ? <span className="faint"> · destructive</span> : null}
                  </div>
                  <div className="mcp-row-actions">
                    {checked && !isDestructive ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          if (isAuto) {
                            updateServer(selectedServer.id, {
                              toolApproval: { ...(selectedServer.toolApproval ?? {}), [tool.name]: { policy: 'ask' } },
                            });
                          } else {
                            void computeMcpToolSchemaHash(tool).then((schemaHash) => {
                              updateServer(selectedServer.id, {
                                toolApproval: { ...(selectedServer.toolApproval ?? {}), [tool.name]: { policy: 'always', schemaHash } },
                              });
                            });
                          }
                        }}
                        aria-label={`Toggle per-call confirmation for ${tool.name}`}
                      >
                        {isAuto ? 'Auto' : 'Ask'}
                      </Button>
                    ) : null}
                    <Toggle
                      checked={checked}
                      onChange={() => toggleTool(selectedServer, allToolNames, tool.name)}
                      label={`Allow ${tool.name}`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        {!meta.needsStdioConsent && meta.cmdPreview ? (
          <div className="mcp-detail-meta">
            <div className="acc-slot-main">
              <code className="gw-url">{meta.cmdPreview}</code>
              {meta.safeEnvKeys.length ? <span className="env-key-meta">Env: {meta.safeEnvKeys.join(', ')}</span> : null}
            </div>
            <IconButton
              icon={Copy}
              label={selectedServer.transport === 'stdio' ? 'Copy command' : 'Copy URL'}
              size="sm"
              onClick={copyTarget}
            />
          </div>
        ) : null}

        <div className="mcp-detail-footer">
          {confirmRemove ? (
            <div className="mcp-remove-inline" role="region" aria-label={`Confirm removing ${meta.safeName}`}>
              <span>Remove &ldquo;{meta.safeName}&rdquo; and its tool settings?</span>
              <div className="gw-actions">
                <Button size="sm" variant="ghost" onClick={() => setConfirmRemove(false)}>Cancel</Button>
                <Button size="sm" variant="danger" onClick={() => void handleRemove(selectedServer)}>Remove</Button>
              </div>
            </div>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => setConfirmRemove(true)}>
              Remove…
            </Button>
          )}
        </div>
      </SetGroup>
    );
  }

  return (
    <SetGroup icon={McpMark} title="MCP servers">
      {servers.length === 0 && !addingUrl ? (
        <p className="set-note">None connected · Detect local configs or add a URL</p>
      ) : null}

      {discoverNote ? (
        <div className="acc-slot-detail faint" role="status">{discoverNote}</div>
      ) : null}

      {servers.map((server) => {
        const meta = mcpRowMeta(server, runtime[server.id]);

        return (
          <button
            key={server.id}
            type="button"
            className="mcp-list-row"
            data-mcp-server={server.id}
            onClick={() => { setSelectedId(server.id); setConfirmRemove(false); }}
          >
            <div className="acc-slot-lead">
              <span className="acc-brand-wrap">
                <McpServerIcon name={meta.safeName} target={meta.cmdPreview} />
                <span
                  className={`dot acc-brand-dot ${meta.dotClass}`}
                  role="img"
                  aria-label={meta.statusLabel}
                  data-tip={meta.statusLabel}
                  data-status={meta.statusLabel.toLowerCase()}
                />
              </span>
              <div className="acc-slot-main">
                <span className="prov-name">{meta.safeName}</span>
                <span className={`acc-slot-detail ${meta.isError ? 'gw-test-status is-error' : 'faint'}`}>{meta.listSub}</span>
              </div>
            </div>
            <ChevronRight size={15} className="mcp-row-chevron" aria-hidden />
          </button>
        );
      })}

      {addingUrl ? (
        <form className="gw-form" onSubmit={(e) => void handleAddUrl(e)}>
          <div className="gw-fields">
            <label className="field">
              <span className="field-label">Name</span>
              <input
                type="text"
                placeholder="Docs MCP"
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-label="MCP server name"
              />
            </label>
            <label className="field">
              <span className="field-label">Server URL</span>
              <input
                type="url"
                placeholder="https://mcp.example.com/mcp or http://127.0.0.1:8787/mcp"
                value={url}
                onChange={(e) => { setUrl(e.target.value); setFormError(''); }}
                aria-label="MCP server URL"
                required
              />
            </label>
            <label className="field">
              <span className="field-label">Bearer token (optional · memory only)</span>
              <input
                type="password"
                placeholder="Not saved to disk"
                value={authHeader}
                onChange={(e) => setAuthHeader(e.target.value)}
                autoComplete="off"
                aria-label="MCP Bearer token"
              />
            </label>
          </div>
          {formError ? <div className="prov-error" role="alert">{formError}</div> : null}
          <div className="gw-form-actions">
            <Button size="sm" variant="ghost" type="button" onClick={() => setAddingUrl(false)}>Cancel</Button>
            <Button size="sm" variant="primary" type="submit">Connect</Button>
          </div>
        </form>
      ) : null}

      <div className="acc-section-bar">
        <Button
          size="sm"
          variant="secondary"
          loading={discovering}
          data-tip="Detect local MCP configs"
          onClick={() => void handleDiscover()}
        >
          Detect
        </Button>
        {!addingUrl ? (
          <Button
            size="sm"
            variant="ghost"
            icon={Plus}
            data-tip="Add MCP server URL"
            onClick={() => { setAddingUrl(true); setFormError(''); }}
          >
            Add
          </Button>
        ) : null}
      </div>
    </SetGroup>
  );
}
