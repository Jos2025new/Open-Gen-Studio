import { useState } from 'react';
import { decideCommandApproval } from '../../engine/agent/commandCalls';
import {
  clearPendingMcpAuth,
  sanitizeMcpDisplayText,
  setPendingMcpAuth,
} from '../../engine/mcp/mcpClient';
import { decideMcpToolApproval, MCP_TOOL_INVOKE_CMD } from '../../engine/mcp/toolGate';
import type { CommandApprovalFeedItem, CommandApprovalStep } from '../../engine/types';
import { McpServerIcon } from '../ui/AccessBrandIcon';
import { AlertTriangle, KeyRound } from '../ui/icons';
import { Button } from '../ui/primitives';

function extractDetail(details: string[] | undefined, prefix: string): string {
  const line = (details ?? []).find((d) => d.startsWith(prefix));
  return line ? sanitizeMcpDisplayText(line.slice(prefix.length).trim()) : '';
}

function parseStepPresentation(step: CommandApprovalStep) {
  const args = (step.args && typeof step.args === 'object' ? step.args : {}) as Record<string, unknown>;
  const details = step.details ?? [];
  const isToolInvoke = step.cmd === MCP_TOOL_INVOKE_CMD;
  const serverLine = extractDetail(details, 'Server:');
  const name = serverLine.replace(/\s*\((?:http|stdio|local command)\)\s*$/i, '').trim()
    || sanitizeMcpDisplayText(String(args.serverName ?? args.name ?? args.id ?? 'MCP Server'));
  const url = extractDetail(details, 'URL:') || (typeof args.url === 'string' ? sanitizeMcpDisplayText(args.url) : '');
  const command = extractDetail(details, 'Command:') || (typeof args.command === 'string'
    ? sanitizeMcpDisplayText([args.command, ...(Array.isArray(args.args) ? args.args.map(String) : [])].join(' '))
    : '');
  const target = command || url;
  const toolName = extractDetail(details, 'Tool:') || (typeof args.toolName === 'string' ? sanitizeMcpDisplayText(args.toolName) : '');
  const toolArgs = extractDetail(details, 'Arguments:');
  const badges = details.filter((d) => d.startsWith('Badge:')).map((d) => sanitizeMcpDisplayText(d.replace(/^Badge:\s*/i, '')));
  const tools = extractDetail(details, 'Tools:');
  const currentTools = extractDetail(details, 'Current:');
  const proposedTools = extractDetail(details, 'Proposed:');
  const envLine = extractDetail(details, 'Env keys:');
  const envKeys = envLine
    ? envLine.split(',').map((k) => k.trim()).filter(Boolean)
    : (Array.isArray(args.envKeys) ? args.envKeys.map((k) => sanitizeMcpDisplayText(String(k))).filter(Boolean) : []);
  const warnings = details.filter((d) => d.startsWith('Warning:')).map((d) => sanitizeMcpDisplayText(d.replace(/^Warning:\s*/i, '')));
  const isStdio = Boolean(command) || step.cmd === 'mcp.add_stdio';
  const isHttp = Boolean(url) && !isStdio;
  const isRemove = step.cmd === 'mcp.remove' || (!isToolInvoke && step.effect === 'delete');
  const isSetTools = step.cmd === 'mcp.set_tools';
  const isDestructiveTool = isToolInvoke && (Boolean(args.destructive) || step.effect === 'delete');
  const needsAuth = Boolean(args.needsAuth) || details.some((d) => d.startsWith('Authentication:'));
  const isDanger = isRemove || isDestructiveTool || warnings.some((w) => /workspace|proposed in chat|destructive/i.test(w));
  const actionLabel = isToolInvoke
    ? 'Allow once'
    : isRemove
      ? 'Remove'
      : isSetTools
        ? 'Update permissions'
        : isStdio
          ? 'Allow & run'
          : 'Connect';
  const kindLabel = isToolInvoke
    ? `MCP tool call${toolName ? ` · ${toolName}` : ''}`
    : isRemove
      ? 'Remove MCP server'
      : isSetTools
        ? 'MCP tool permissions'
        : isStdio
          ? 'Local MCP command'
          : 'Remote MCP server';
  return { name, target, toolName, toolArgs, badges, tools, currentTools, proposedTools, envKeys, warnings, isToolInvoke, isDestructiveTool, isStdio, isHttp, isRemove, isSetTools, needsAuth, isDanger, actionLabel, kindLabel };
}

/** Dedicated high-clarity consent card for MCP commands (supports direct-to-server Bearer token & env inputs). */
export function McpConsentCard({ item, sessionId }: { item: CommandApprovalFeedItem; sessionId: string }) {
  const primary = item.steps[0];
  const info = parseStepPresentation(primary);
  const [showAuth, setShowAuth] = useState(info.needsAuth);
  const [bearerToken, setBearerToken] = useState('');
  const [envValues, setEnvValues] = useState<Record<string, string>>({});

  const ticketKey = `cmd:${item.id}`;
  const isAwaiting = item.status === 'awaiting';
  const canAcceptBearer = isAwaiting && info.isHttp && (primary.cmd === 'mcp.add_url' || primary.cmd === 'mcp.connect');
  const canAcceptEnv = isAwaiting && info.isStdio && info.envKeys.length > 0 && (primary.cmd === 'mcp.add_stdio' || primary.cmd === 'mcp.connect');

  const handleApprove = () => {
    if (canAcceptBearer || canAcceptEnv) {
      setPendingMcpAuth(ticketKey, {
        ...(bearerToken.trim() ? { authHeader: bearerToken.trim() } : {}),
        ...(Object.keys(envValues).length ? { env: envValues } : {}),
      });
    }
    setBearerToken('');
    setEnvValues({});
    if (!decideCommandApproval(sessionId, item.id, 'approve')) {
      clearPendingMcpAuth(ticketKey);
    }
  };

  const handleCancel = () => {
    clearPendingMcpAuth(ticketKey);
    setBearerToken('');
    setEnvValues({});
    decideCommandApproval(sessionId, item.id, 'cancel');
  };

  return (
    <article className={`plan-card mcp-consent-card cc-w st-${item.status}`}>
      <header className="mcp-consent-head">
        <McpServerIcon name={info.name} target={info.target} />
        <div className="mcp-consent-titles">
          <span className="plan-title">{info.name}</span>
          <span className="mcp-consent-sub faint">{info.kindLabel}</span>
        </div>
      </header>

      {item.steps.map((step) => {
        const p = step === primary ? info : parseStepPresentation(step);
        return (
          <div key={step.step} className="mcp-consent-body">
            {item.steps.length > 1 ? <div className="mcp-consent-step-label">{p.name} · {p.kindLabel}</div> : null}
            {p.target ? <code className="mcp-cmd-box">{p.target}</code> : null}
            {p.isToolInvoke && p.toolArgs ? <pre className="mcp-cmd-box mcp-args-pre">{p.toolArgs}</pre> : null}
            {p.badges.length > 0 ? (
              <div className="mcp-consent-badges">
                {p.badges.map((b, idx) => <span key={idx} className="mcp-consent-badge">{b}</span>)}
              </div>
            ) : null}
            {p.tools ? <div className="mcp-consent-meta faint">Tools: {p.tools}</div> : null}
            {p.currentTools || p.proposedTools ? (
              <div className="mcp-consent-meta faint">
                {p.currentTools ? <div>Current: {p.currentTools}</div> : null}
                {p.proposedTools ? <div>Proposed: {p.proposedTools}</div> : null}
              </div>
            ) : null}
            {p.warnings.map((w, idx) => (
              <div key={idx} className="mcp-consent-warn" role="alert">
                <AlertTriangle size={13} aria-hidden />
                <span>{w}</span>
              </div>
            ))}
          </div>
        );
      })}

      {canAcceptBearer ? (
        showAuth ? (
          <label className="mcp-consent-secret">
            <span className="mcp-consent-secret-label">Bearer token (optional · direct to server, never sent to AI)</span>
            <input
              type="password"
              value={bearerToken}
              onChange={(e) => setBearerToken(e.target.value)}
              placeholder="Paste token (memory only)"
              autoComplete="off"
              aria-label="MCP Bearer token"
            />
          </label>
        ) : (
          <div className="mcp-consent-auth-toggle">
            <Button size="sm" variant="ghost" icon={KeyRound} onClick={() => setShowAuth(true)}>
              Add Bearer token
            </Button>
          </div>
        )
      ) : null}

      {canAcceptEnv ? (
        <div className="mcp-consent-env-list">
          <span className="mcp-consent-secret-label">Environment values (optional · direct to local process, never sent to AI)</span>
          {info.envKeys.map((key) => (
            <label key={key} className="mcp-consent-secret">
              <code className="env-key-meta">{key}</code>
              <input
                type="password"
                value={envValues[key] ?? ''}
                onChange={(e) => setEnvValues((prev) => ({ ...prev, [key]: e.target.value }))}
                placeholder={`Value for ${key} (optional)`}
                autoComplete="off"
                aria-label={`Environment value for ${key}`}
              />
            </label>
          ))}
        </div>
      ) : null}

      {item.error ? <p className="plan-error">{sanitizeMcpDisplayText(item.error)}</p> : null}

      <footer className="plan-foot">
        {isAwaiting ? (
          info.isToolInvoke ? (
            <>
              <span className="plan-budget faint">Review arguments</span>
              <Button variant="ghost" onClick={() => decideMcpToolApproval(sessionId, item.id, 'cancel')}>Cancel</Button>
              {!info.isDestructiveTool ? (
                <Button variant="ghost" onClick={() => decideMcpToolApproval(sessionId, item.id, 'always')}>Always allow</Button>
              ) : null}
              <Button variant="ghost" onClick={() => decideMcpToolApproval(sessionId, item.id, 'session')}>Allow this session</Button>
              <Button
                variant={info.isDanger ? 'danger' : 'primary'}
                className="cc-approve"
                onClick={() => decideMcpToolApproval(sessionId, item.id, 'once')}
              >
                Allow once
              </Button>
            </>
          ) : (
            <>
              <span className="plan-budget faint">Needs your consent</span>
              <Button variant="ghost" onClick={handleCancel}>Cancel</Button>
              <Button
                variant={info.isDanger ? 'danger' : 'primary'}
                className="cc-approve"
                onClick={handleApprove}
              >
                {info.actionLabel}
              </Button>
            </>
          )
        ) : item.status === 'running' ? (
          <span className="plan-progress faint num">Connecting…</span>
        ) : (
          <span className={`plan-final st-${item.status} num`}>
            {item.status === 'done' ? 'Done' : item.status === 'canceled' ? 'Canceled' : 'Failed'}
          </span>
        )}
      </footer>
    </article>
  );
}
