import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, Plus } from '../../ui/icons';
import type { McpServerConfig, McpServerSource } from '../../../engine/accessTypes';
import { McpMark, McpServerIcon } from '../../ui/AccessBrandIcon';
import {
  connectMcpServer,
  disconnectMcpServer,
  discoverLocalMcp,
  isMcpToolAllowed,
  syncMcpStatus,
  useMcpRuntime,
  type DiscoveredMcpServer,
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
};

function sanitizeDisplayText(raw: string): string {
  // Neutralize control characters, zero-width marks, and Unicode bidi overrides so malicious .mcp.json args cannot spoof commands visually.
  return raw.replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, ' ');
}

function isValidClientMcpUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    if (u.username || u.password || u.search || u.hash) return false;
    if (u.protocol === 'https:') return true;
    if (u.protocol === 'http:') {
      const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
      return h === 'localhost' || h === '127.0.0.1' || h === '::1';
    }
    return false;
  } catch {
    return false;
  }
}

const EMPTY_SERVERS: McpServerConfig[] = [];

function toServerConfig(
  item: DiscoveredMcpServer,
  consented: boolean,
  allowedTools: '*' | string[],
): McpServerConfig {
  return {
    id: item.id,
    name: item.name,
    transport: item.transport,
    source: item.source,
    sourceLabel: item.sourceLabel,
    ...(item.url ? { url: item.url } : {}),
    ...(item.command ? { command: item.command } : {}),
    ...(item.args ? { args: item.args } : {}),
    ...(item.configHash ? { configHash: item.configHash } : {}),
    ...(item.envKeys ? { envKeys: item.envKeys } : {}),
    ...(item.headerNames ? { headerNames: item.headerNames } : {}),
    consented,
    allowedTools,
  };
}

function serverCommandPreview(server: McpServerConfig): string {
  return sanitizeDisplayText(
    server.transport === 'stdio'
      ? [server.command, ...(server.args ?? [])].filter(Boolean).join(' ')
      : (server.url ?? ''),
  );
}

/** Settings -> Models & Access -> MCP servers: clean list -> drill-down detail (<) with explicit consent. */
export function McpServersSection() {
  const servers = useStore((s) => s.settings.mcpServers ?? EMPTY_SERVERS);
  const runtime = useMcpRuntime();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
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

  const handleConnect = async (server: McpServerConfig, ephemeralAuth?: string): Promise<boolean> => {
    setConfirmRemove(false);
    updateServer(server.id, { consented: true });
    const res = await connectMcpServer({ ...server, consented: true }, ephemeralAuth);
    if (res.ok) {
      toast(`${server.name} connected (${res.tools.length} ${res.tools.length === 1 ? 'tool' : 'tools'})`, 'success');
      return true;
    }
    updateServer(server.id, { consented: false });
    toast(res.error || `Could not connect ${server.name}.`, 'error');
    return false;
  };

  const handleDisconnect = async (server: McpServerConfig) => {
    await disconnectMcpServer(server.id);
    updateServer(server.id, { consented: false });
    toast(`${server.name} disconnected`, 'info');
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
      const byId = new Map(res.servers.map((item) => [item.id, item]));
      let addedCount = 0;
      let updatedCount = 0;
      const toDisconnect: string[] = [];
      setSettings((s) => {
        const cur = s.mcpServers ?? [];
        const existingIds = new Set(cur.map((item) => item.id));
        const refreshed = cur.map((existing) => {
          const fresh = byId.get(existing.id);
          if (!fresh) return existing;
          const hashChanged = existing.configHash !== fresh.configHash || existing.transport !== fresh.transport;
          if (hashChanged || existing.url !== fresh.url || existing.command !== fresh.command || existing.name !== fresh.name) {
            updatedCount++;
            if (hashChanged) toDisconnect.push(existing.id);
            return toServerConfig(fresh, hashChanged ? false : existing.consented, existing.allowedTools);
          }
          return existing;
        });
        const added = res.servers
          .filter((item) => !existingIds.has(item.id))
          .map((item) => toServerConfig(item, false, '*'));
        addedCount = added.length;
        return added.length > 0 || updatedCount > 0 ? { mcpServers: [...refreshed, ...added] } : {};
      });
      for (const id of toDisconnect) void disconnectMcpServer(id);
      if (addedCount === 0 && updatedCount === 0) setDiscoverNote('Up to date');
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
    const rt = runtime[selectedServer.id];
    const isConnected = rt?.status === 'connected';
    const isConnecting = rt?.status === 'connecting';
    const isError = rt?.status === 'error';
    const tools = rt?.tools ?? [];
    const allToolNames = tools.map((t) => t.name);
    const allowedCount = isConnected
      ? tools.filter((t) => isMcpToolAllowed(selectedServer, t.name)).length
      : 0;
    const cmdPreview = serverCommandPreview(selectedServer);
    const dotClass = isConnected ? 'dot-ready' : isError ? 'dot-error' : isConnecting ? 'dot-busy' : 'dot-off';
    const statusLabel = isConnected ? 'Connected' : isError ? 'Error' : isConnecting ? 'Connecting' : 'Stopped';
    const needsStdioConsent = selectedServer.transport === 'stdio' && !isConnected && !isConnecting;
    const detailSub = isConnected
      ? (tools.length > 0 ? `Connected · ${allowedCount}/${tools.length} tools` : 'Connected')
      : isConnecting
        ? 'Connecting…'
        : isError
          ? (rt?.error || 'Error')
          : needsStdioConsent
            ? (selectedServer.sourceLabel || `${SOURCE_LABELS[selectedServer.source]} · Review required`)
            : 'Stopped';

    const copyTarget = () => {
      if (cmdPreview && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(cmdPreview).then(() => toast('Copied', 'info'));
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
              <McpServerIcon name={selectedServer.name} target={cmdPreview} />
              <span
                className={`dot acc-brand-dot ${dotClass}`}
                role="img"
                aria-label={statusLabel}
                data-tip={statusLabel}
                data-status={statusLabel.toLowerCase()}
              />
            </span>
            <div className="acc-slot-main">
              <span className="prov-name">{selectedServer.name}</span>
              <span className={`acc-slot-detail ${isError ? 'gw-test-status is-error' : 'faint'}`}>{detailSub}</span>
            </div>
          </div>

          <div className="gw-actions">
            {isConnected || isConnecting ? (
              <Button size="sm" variant="secondary" onClick={() => void handleDisconnect(selectedServer)}>
                Stop
              </Button>
            ) : selectedServer.transport === 'http' ? (
              <Button size="sm" variant="secondary" onClick={() => void handleConnect(selectedServer)}>
                Connect
              </Button>
            ) : null}
          </div>
        </div>

        {needsStdioConsent ? (
          <div className="set-warn mcp-confirm-card" role="region" aria-label={`Confirm running ${selectedServer.name}`}>
            <div className="mcp-confirm-head">
              <span>Run local command?</span>
              {selectedServer.sourceLabel ? <span className="faint">{selectedServer.sourceLabel}</span> : null}
            </div>
            {selectedServer.source === 'workspace' ? (
              <div className="mcp-warn-danger">
                Workspace .mcp.json — only allow if you trust this project folder.
              </div>
            ) : null}
            <code className="mcp-cmd-box">{cmdPreview}</code>
            {selectedServer.envKeys?.length ? (
              <span className="env-key-meta">Env: {selectedServer.envKeys.join(', ')}</span>
            ) : null}
            <div className="gw-form-actions">
              <Button
                size="sm"
                variant={selectedServer.source === 'workspace' ? 'danger' : 'primary'}
                onClick={() => void handleConnect(selectedServer)}
              >
                Allow &amp; run
              </Button>
            </div>
          </div>
        ) : null}

        {isConnected && tools.length > 0 ? (
          <div className="mcp-detail-tools" role="region" aria-label={`${selectedServer.name} tools`}>
            {tools.map((tool) => {
              const checked = isMcpToolAllowed(selectedServer, tool.name);
              return (
                <div key={tool.name} className="mcp-subrow">
                  <div className="mcp-tool-label">
                    <span className="mcp-tool-name" data-tip={tool.description || undefined}>{tool.name}</span>
                  </div>
                  <Toggle
                    checked={checked}
                    onChange={() => toggleTool(selectedServer, allToolNames, tool.name)}
                    label={`Allow ${tool.name}`}
                  />
                </div>
              );
            })}
          </div>
        ) : null}

        {!needsStdioConsent && cmdPreview ? (
          <div className="mcp-detail-meta">
            <div className="acc-slot-main">
              <code className="gw-url">{cmdPreview}</code>
              {selectedServer.envKeys?.length ? <span className="env-key-meta">Env: {selectedServer.envKeys.join(', ')}</span> : null}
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
            <div className="mcp-remove-inline" role="region" aria-label={`Confirm removing ${selectedServer.name}`}>
              <span>Remove &ldquo;{selectedServer.name}&rdquo; and its tool settings?</span>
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
        const rt = runtime[server.id];
        const isConnected = rt?.status === 'connected';
        const isConnecting = rt?.status === 'connecting';
        const isError = rt?.status === 'error';
        const tools = rt?.tools ?? [];
        const allowedCount = isConnected
          ? tools.filter((t) => isMcpToolAllowed(server, t.name)).length
          : 0;
        const cmdPreview = serverCommandPreview(server);
        const dotClass = isConnected ? 'dot-ready' : isError ? 'dot-error' : isConnecting ? 'dot-busy' : 'dot-off';
        const statusLabel = isConnected ? 'Connected' : isError ? 'Error' : isConnecting ? 'Connecting' : 'Stopped';
        const subtitle = isConnected
          ? (tools.length > 0 ? `${allowedCount}/${tools.length} tools` : 'Connected')
          : isConnecting
            ? 'Connecting…'
            : isError
              ? (rt?.error || 'Error')
              : server.transport === 'stdio'
                ? 'Review required'
                : 'Stopped';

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
                <McpServerIcon name={server.name} target={cmdPreview} />
                <span
                  className={`dot acc-brand-dot ${dotClass}`}
                  role="img"
                  aria-label={statusLabel}
                  data-tip={statusLabel}
                  data-status={statusLabel.toLowerCase()}
                />
              </span>
              <div className="acc-slot-main">
                <span className="prov-name">{server.name}</span>
                <span className={`acc-slot-detail ${isError ? 'gw-test-status is-error' : 'faint'}`}>{subtitle}</span>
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
        <Button
          size="sm"
          variant="ghost"
          icon={Plus}
          data-tip="Add MCP server URL"
          onClick={() => { setAddingUrl((v) => !v); setFormError(''); }}
        >
          {addingUrl ? 'Cancel' : 'Add'}
        </Button>
      </div>
    </SetGroup>
  );
}
