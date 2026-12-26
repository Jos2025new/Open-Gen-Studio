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
} from '../../../engine/mcp/mcpClient';
import { setSettings, toast, useStore } from '../../../store/store';
import { Button } from '../../ui/primitives';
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
    if (ok) {
      setAddingUrl(false);
      setName('');
      setUrl('');
      setAuthHeader('');
      setFormError('');
    } else if (token) {
      // Avoid leaving a broken entry with hasAuth: true that cannot supply the ephemeral token on retry.
      setSettings((s) => ({ mcpServers: (s.mcpServers ?? []).filter((item) => item.id !== created.id) }));
      setFormError('Could not connect with the supplied URL/token. Check them and try again.');
    } else {
      setAddingUrl(false);
      setName('');
      setUrl('');
      setAuthHeader('');
      setFormError('');
    }
  };

  const handleDiscover = async () => {
    setDiscovering(true);
    setDiscoverNote('');
    try {
      const res = await discoverLocalMcp();
      if (!res.ok) {
        setDiscoverNote(res.error || 'Could not scan local MCP configs.');
        return;
      }
      if (!res.servers.length) {
        setDiscoverNote('No local MCP servers found in Claude, Cursor, Antigravity, Codex, or workspace configs.');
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
            const clean: McpServerConfig = {
              id: existing.id,
              name: fresh.name,
              transport: fresh.transport,
              source: fresh.source,
              sourceLabel: fresh.sourceLabel,
              ...(fresh.url ? { url: fresh.url } : {}),
              ...(fresh.command ? { command: fresh.command } : {}),
              ...(fresh.args ? { args: fresh.args } : {}),
              ...(fresh.configHash ? { configHash: fresh.configHash } : {}),
              ...(fresh.envKeys ? { envKeys: fresh.envKeys } : {}),
              ...(fresh.headerNames ? { headerNames: fresh.headerNames } : {}),
              consented: hashChanged ? false : existing.consented,
              allowedTools: existing.allowedTools,
            };
            return clean;
          }
          return existing;
        });
        const added: McpServerConfig[] = [];
        for (const item of res.servers) {
          if (existingIds.has(item.id)) continue;
          added.push({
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
            consented: false,
            allowedTools: '*',
          });
        }
        addedCount = added.length;
        return added.length > 0 || updatedCount > 0 ? { mcpServers: [...refreshed, ...added] } : {};
      });
      for (const id of toDisconnect) void disconnectMcpServer(id);
      if (addedCount > 0 || updatedCount > 0) {
        setDiscoverNote(
          addedCount > 0
            ? `Found ${addedCount} local MCP ${addedCount === 1 ? 'server' : 'servers'}. Nothing runs until you allow it.`
            : `Updated ${updatedCount} local MCP ${updatedCount === 1 ? 'config' : 'configs'} from disk.`,
        );
      } else {
        setDiscoverNote('All detected local MCP servers are already listed below.');
      }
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
      <div className="acc-keys-list">
        <div className="gw-actions">
          <Button size="sm" variant="secondary" icon={Plus} onClick={() => { setAddingUrl((v) => !v); setFormError(''); }}>
            {addingUrl ? 'Cancel' : 'Add MCP URL'}
          </Button>
          <Button size="sm" variant="ghost" icon={Search} disabled={discovering} onClick={() => void handleDiscover()}>
            {discovering ? 'Detecting…' : 'Detect local'}
          </Button>
        </div>

        {discoverNote ? <div className="acc-slot-detail faint" role="status">{discoverNote}</div> : null}

        {addingUrl ? (
          <form className="gw-form" onSubmit={(e) => void handleAddUrl(e)}>
            <input
              type="text"
              placeholder="Server name (e.g. Docs MCP)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-label="MCP server name"
            />
            <input
              type="url"
              placeholder="https://mcp.example.com/mcp or http://127.0.0.1:8787/mcp"
              value={url}
              onChange={(e) => { setUrl(e.target.value); setFormError(''); }}
              aria-label="MCP server URL"
              required
            />
            <input
              type="password"
              placeholder="Optional Bearer token"
              value={authHeader}
              onChange={(e) => setAuthHeader(e.target.value)}
              autoComplete="off"
              aria-label="MCP Bearer token"
            />
            {formError ? <div className="prov-error">{formError}</div> : null}
            <div className="gw-actions">
              <Button size="sm" variant="primary" type="submit">Connect</Button>
              <Button size="sm" variant="ghost" type="button" onClick={() => setAddingUrl(false)}>Cancel</Button>
            </div>
          </form>
        ) : null}

        {servers.length === 0 ? (
          <div className="acc-slot-detail faint">
            Connect external tools by URL or detect local MCP servers without running them until you consent.
          </div>
        ) : null}

        {servers.map((server) => {
          const rt = runtime[server.id];
          const isConnected = rt?.status === 'connected';
          const isConnecting = rt?.status === 'connecting';
          const tools = rt?.tools ?? [];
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

          return (
            <div key={server.id} className="acc-keys-list" data-mcp-server={server.id}>
              <div className="acc-slot-row">
                <div className="acc-slot-lead">
                  <div className="acc-slot-main">
                    <div className="acc-slot-title">
                      <span className="prov-name">{server.name}</span>
                      <span className="acc-slot-detail faint">{SOURCE_LABELS[server.source]} · {server.transport === 'stdio' ? 'Local' : 'URL'}</span>
                      {isConnected ? (
                        <span className="acc-status is-connected">Connected</span>
                      ) : isConnecting ? (
                        <span className="acc-status is-available">Connecting…</span>
                      ) : rt?.status === 'error' ? (
                        <span className="acc-status is-expired">Error</span>
                      ) : null}
                    </div>
                    <span className="acc-slot-detail faint">
                      {isConnected
                        ? `${allowedCount}/${tools.length} ${tools.length === 1 ? 'tool' : 'tools'} allowed`
                        : rt?.error || cmdPreview || 'Not connected'}
                    </span>
                  </div>
                </div>
                <div className="gw-actions">
                  {isConnected ? (
                    <>
                      {tools.length > 0 ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={Wrench}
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
                      onClick={() => setConfirmingId((cur) => (cur === server.id ? null : server.id))}
                    >
                      Allow &amp; Connect
                    </Button>
                  ) : (
                    <Button size="sm" variant="secondary" onClick={() => void handleConnect(server)}>
                      Connect
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={Trash2}
                    aria-label={`Remove ${server.name}`}
                    onClick={() => void handleRemove(server)}
                  />
                </div>
              </div>

              {isConfirming && server.transport === 'stdio' ? (
                <div className="gw-form" role="region" aria-label={`Confirm running ${server.name}`}>
                  <div className="acc-slot-detail">
                    Allow Open Gen Studio to run this local command?
                  </div>
                  {server.source === 'workspace' ? (
                    <div className="prov-error">
                      From workspace .mcp.json — only allow if you trust this project folder.
                    </div>
                  ) : null}
                  <code className="acc-slot-detail">{cmdPreview}</code>
                  {server.envKeys?.length ? (
                    <div className="acc-slot-detail faint">
                      Uses env vars from {server.sourceLabel || 'local config'}: {server.envKeys.join(', ')}
                    </div>
                  ) : null}
                  <div className="gw-actions">
                    <Button size="sm" variant="primary" onClick={() => void handleConnect(server)}>
                      Confirm &amp; Run
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmingId(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : null}

              {isToolsOpen && isConnected && tools.length > 0 ? (
                <div className="gw-form" role="region" aria-label={`${server.name} tools`}>
                  <div className="gw-actions">
                    <Button size="sm" variant="ghost" onClick={() => updateServer(server.id, { allowedTools: '*' })}>
                      Allow all
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => updateServer(server.id, { allowedTools: [] })}>
                      Disable all
                    </Button>
                  </div>
                  {tools.map((tool) => {
                    const checked = isMcpToolAllowed(server, tool.name);
                    const allNames = tools.map((t) => t.name);
                    return (
                      <label key={tool.name} className="prov-sub-toggle">
                        <div className="prov-sub-copy">
                          <span className="prov-sub-label">{tool.name}</span>
                          {tool.description ? <span className="acc-slot-detail faint">{tool.description}</span> : null}
                        </div>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTool(server, allNames, tool.name)}
                        />
                      </label>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </SetGroup>
  );
}
