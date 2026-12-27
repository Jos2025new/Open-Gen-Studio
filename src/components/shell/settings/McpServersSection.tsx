import { useEffect, useState } from 'react';
import { Plug, Plus, Search, Trash2, Wrench } from '../../ui/icons';
import type { McpServerConfig, McpServerSource } from '../../../engine/accessTypes';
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
import { AccessBadge } from '../../ui/AccessBadge';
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
    const host = u.hostname.toLowerCase();
    if (host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '::1') {
      return u.protocol === 'http:' || u.protocol === 'https:';
    }
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

const EMPTY_SERVERS: McpServerConfig[] = [];

function toServerConfig(
  item: DiscoveredMcpServer,
  consented: boolean,
  allowedTools: McpServerConfig['allowedTools'],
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

/** Settings -> Models & Access -> MCP servers: connect by URL or passively detect local configs with explicit consent. */
export function McpServersSection() {
  const servers = useStore((s) => s.settings.mcpServers ?? EMPTY_SERVERS);
  const runtime = useMcpRuntime();

  const [addingUrl, setAddingUrl] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [authHeader, setAuthHeader] = useState('');
  const [formError, setFormError] = useState('');
  const [discovering, setDiscovering] = useState(false);
  const [discoverNote, setDiscoverNote] = useState('');
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [expandedToolsId, setExpandedToolsId] = useState<string | null>(null);

  useEffect(() => {
    void syncMcpStatus();
  }, []);

  const updateServer = (id: string, patch: Partial<McpServerConfig>) => {
    setSettings((s) => ({
      mcpServers: (s.mcpServers ?? []).map((item) => (item.id === id ? { ...item, ...patch } : item)),
    }));
  };

  const handleConnect = async (server: McpServerConfig, ephemeralAuth?: string): Promise<boolean> => {
    setConfirmingId(null);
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
    if (expandedToolsId === server.id) setExpandedToolsId(null);
    toast(`${server.name} disconnected`, 'info');
  };

  const handleRemove = async (server: McpServerConfig) => {
    if (runtime[server.id]?.status === 'connected' || runtime[server.id]?.status === 'connecting') {
      await disconnectMcpServer(server.id);
    }
    setSettings((s) => ({
      mcpServers: (s.mcpServers ?? []).filter((item) => item.id !== server.id),
    }));
    if (confirmingId === server.id) setConfirmingId(null);
    if (expandedToolsId === server.id) setExpandedToolsId(null);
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
      if (addedCount > 0) setDiscoverNote(`${addedCount} found`);
      else if (updatedCount > 0) setDiscoverNote(`${updatedCount} updated`);
      else setDiscoverNote('Up to date');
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

  return (
    <SetGroup icon={Plug} title="MCP servers">
      {servers.length === 0 && !addingUrl ? (
        <p className="set-note">No MCP servers</p>
      ) : null}

      {servers.map((server) => {
        const rt = runtime[server.id];
        const isConnected = rt?.status === 'connected';
        const isConnecting = rt?.status === 'connecting';
        const isError = rt?.status === 'error';
        const tools = rt?.tools ?? [];
        const allToolNames = tools.map((t) => t.name);
        const allowedCount = isConnected
          ? tools.filter((t) => isMcpToolAllowed(server, t.name)).length
          : 0;
        const isConfirming = confirmingId === server.id;
        const isToolsOpen = expandedToolsId === server.id;
        const cmdPreview = sanitizeDisplayText(
          server.transport === 'stdio'
            ? [server.command, ...(server.args ?? [])].filter(Boolean).join(' ')
            : (server.url ?? ''),
        );
        const dotClass = isConnected ? 'dot-ready' : isError ? 'dot-error' : isConnecting ? 'dot-busy' : 'dot-off';

        return (
          <div key={server.id} className="gw-row" data-mcp-server={server.id}>
            <div className="gw-head">
              <div className="gw-title">
                <span className={`dot ${dotClass}`} />
                <span className="prov-name">{server.name}</span>
                <AccessBadge kind={server.transport === 'stdio' ? 'local' : 'api'} />
                {server.source !== 'manual' ? (
                  <span className="gw-preset faint">{SOURCE_LABELS[server.source]}</span>
                ) : null}
                {isConnected ? (
                  <span className="acc-status is-connected">Connected</span>
                ) : isConnecting ? (
                  <span className="acc-status is-available">Connecting…</span>
                ) : isError ? (
                  <span className="acc-status is-expired">Error</span>
                ) : null}
              </div>
              <IconButton
                icon={Trash2}
                label={`Remove ${server.name}`}
                size="sm"
                tone="danger"
                onClick={() => void handleRemove(server)}
              />
            </div>

            {cmdPreview || isError ? (
              <div className="gw-meta">
                {cmdPreview ? <code className="gw-url">{cmdPreview}</code> : null}
                {isError && rt?.error ? (
                  <span className="gw-test-status is-error" role="status">{rt.error}</span>
                ) : null}
              </div>
            ) : null}

            <div className="gw-actions">
              {isConnected ? (
                <>
                  {tools.length > 0 ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={Wrench}
                      aria-expanded={isToolsOpen}
                      className={isToolsOpen ? 'is-active' : undefined}
                      onClick={() => setExpandedToolsId((cur) => (cur === server.id ? null : server.id))}
                    >
                      Tools ({allowedCount}/{tools.length})
                    </Button>
                  ) : null}
                  <Button size="sm" variant="ghost" onClick={() => void handleDisconnect(server)}>
                    Stop
                  </Button>
                </>
              ) : isConnecting ? (
                <Button size="sm" variant="ghost" onClick={() => void handleDisconnect(server)}>
                  Stop
                </Button>
              ) : server.transport === 'stdio' ? (
                <Button
                  size="sm"
                  variant="secondary"
                  aria-expanded={isConfirming}
                  onClick={() => setConfirmingId((cur) => (cur === server.id ? null : server.id))}
                >
                  Allow &amp; Connect
                </Button>
              ) : (
                <Button size="sm" variant="secondary" onClick={() => void handleConnect(server)}>
                  Connect
                </Button>
              )}
            </div>

            {isConfirming && server.transport === 'stdio' ? (
              <div className="set-warn mcp-confirm-card" role="region" aria-label={`Confirm running ${server.name}`}>
                <div className="mcp-confirm-head">
                  <span>Run local command?</span>
                  {server.sourceLabel ? <span className="faint">{server.sourceLabel}</span> : null}
                </div>
                {server.source === 'workspace' ? (
                  <div className="mcp-warn-danger">
                    Workspace .mcp.json — only allow if you trust this project folder.
                  </div>
                ) : null}
                <code className="mcp-cmd-box">{cmdPreview}</code>
                {server.envKeys?.length ? (
                  <span className="gw-url">Env: {server.envKeys.join(', ')}</span>
                ) : null}
                <div className="gw-form-actions">
                  <Button size="sm" variant="ghost" onClick={() => setConfirmingId(null)}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    variant={server.source === 'workspace' ? 'danger' : 'primary'}
                    onClick={() => void handleConnect(server)}
                  >
                    Confirm &amp; Run
                  </Button>
                </div>
              </div>
            ) : null}

            {isToolsOpen && isConnected && tools.length > 0 ? (
              <div className="mcp-drawer" role="region" aria-label={`${server.name} tools`}>
                <div className="mcp-drawer-head">
                  <span>Allowed tools · {allowedCount}/{tools.length}</span>
                  <div className="gw-actions">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={allowedCount === tools.length}
                      onClick={() => updateServer(server.id, { allowedTools: '*' })}
                    >
                      Allow all
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={allowedCount === 0}
                      onClick={() => updateServer(server.id, { allowedTools: [] })}
                    >
                      Disable all
                    </Button>
                  </div>
                </div>
                {tools.map((tool) => {
                  const checked = isMcpToolAllowed(server, tool.name);
                  return (
                    <div key={tool.name} className="mcp-drawer-row">
                      <div className="mcp-tool-copy">
                        <span className="mcp-tool-name">{tool.name}</span>
                        {tool.description ? <span className="mcp-tool-desc">{tool.description}</span> : null}
                      </div>
                      <Toggle
                        checked={checked}
                        onChange={() => toggleTool(server, allToolNames, tool.name)}
                        label={`Allow ${tool.name}`}
                      />
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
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

      <div className="gw-add-bar">
        <Button size="sm" variant="secondary" icon={Plus} onClick={() => { setAddingUrl((v) => !v); setFormError(''); }}>
          {addingUrl ? 'Cancel' : 'Add MCP URL'}
        </Button>
        <Button size="sm" variant="secondary" icon={Search} disabled={discovering} onClick={() => void handleDiscover()}>
          {discovering ? 'Detecting…' : 'Detect local'}
        </Button>
        {discoverNote ? <span className="acc-slot-detail faint" role="status">{discoverNote}</span> : null}
      </div>
    </SetGroup>
  );
}
