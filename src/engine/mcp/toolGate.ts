// Per-call human approval gate for MCP tool invocations (anti-rug-pull schemaHash + untrusted annotations policy).
import { uid } from '../../lib/id';
import { appendFeed, setSettings, updateFeedItem, useStore } from '../../store/store';
import { pauseTurnGuards, resumeTurnGuards } from '../agent/turnGuard';
import type { McpServerConfig } from '../accessTypes';
import { FREE } from '../pricing';
import type { CommandApprovalFeedItem, Workspace } from '../types';
import {
  computeMcpToolSchemaHash,
  grantMcpToolSessionAllow,
  isMcpToolSessionAllowed,
  sanitizeMcpDisplayText,
  type McpToolRef,
} from './mcpClient';

/** Reserved card command id (intentionally NOT registered in the ADR 0030 Command Registry). */
export const MCP_TOOL_INVOKE_CMD = 'mcp_tool.invoke';

export type McpToolGateDecision = 'once' | 'session' | 'always' | 'cancel';

interface PendingToolGate {
  sessionId: string;
  serverId: string;
  toolName: string;
  schemaHash: string;
  destructive: boolean;
  resolve: (decision: McpToolGateDecision) => void;
}

const pendingToolGates = new Map<string, PendingToolGate>();

function formatArgsPreview(args: unknown): string {
  try {
    const raw = JSON.stringify(args && typeof args === 'object' ? args : {}, null, 2);
    const clean = sanitizeMcpDisplayText(raw);
    return clean.length > 1200 ? `${clean.slice(0, 1200)}\n…[truncated]` : clean;
  } catch {
    return '{}';
  }
}

/** Resolves an awaiting MCP tool invocation card from the UI. */
export function decideMcpToolApproval(sessionId: string, itemId: string, decision: McpToolGateDecision): void {
  const entry = pendingToolGates.get(itemId);
  if (!entry || entry.sessionId !== sessionId) return;
  pendingToolGates.delete(itemId);
  if (decision === 'session' || (decision === 'always' && !entry.destructive)) {
    grantMcpToolSessionAllow(entry.sessionId, entry.serverId, entry.toolName, entry.schemaHash);
  }
  if (decision === 'always' && !entry.destructive) {
    const cur = useStore.getState().settings.mcpServers ?? [];
    const next = cur.map((s) => (
      s.id === entry.serverId
        ? { ...s, toolApproval: { ...(s.toolApproval ?? {}), [entry.toolName]: 'always' as const } }
        : s
    ));
    setSettings({ mcpServers: next });
  }
  updateFeedItem<CommandApprovalFeedItem>(sessionId, itemId, {
    status: decision === 'cancel' ? 'canceled' : 'done',
  });
  entry.resolve(decision);
}

/** True if there is a live pending per-call tool gate for the given feed item id. */
export function hasPendingMcpToolGate(itemId: string): boolean {
  return pendingToolGates.has(itemId);
}

/**
 * Checks per-call approval before invoking an MCP tool.
 * - Never auto-approves solely on server-reported `readOnlyHint` (untrusted per MCP 2026-07-28).
 * - Session approvals are bound to SHA-256(name + description + inputSchema + annotations) to defeat rug-pull changes.
 * - Pauses turn guards while awaiting human confirmation and resolves as canceled on AbortSignal.
 */
export async function awaitMcpToolApproval(opts: {
  sessionId: string;
  workspace: Workspace;
  owner?: string;
  ref: McpToolRef;
  args: unknown;
  server: McpServerConfig;
  signal?: AbortSignal;
}): Promise<{ approved: boolean; reason?: string }> {
  const { sessionId, workspace, owner, ref, args, server, signal } = opts;
  if (signal?.aborted) return { approved: false, reason: 'Turn was stopped before MCP tool execution.' };

  const schemaHash = await computeMcpToolSchemaHash(ref.tool);
  const destructive = ref.tool.annotations?.destructiveHint === true;

  if (isMcpToolSessionAllowed(sessionId, ref.serverId, ref.toolName, schemaHash)) {
    return { approved: true };
  }
  if (!destructive && server.toolApproval?.[ref.toolName] === 'always') {
    return { approved: true };
  }

  const ann = ref.tool.annotations;
  const details: string[] = [
    `Server: ${sanitizeMcpDisplayText(server.name)} (${server.transport})`,
    `Tool: ${sanitizeMcpDisplayText(ref.toolName)}${ref.tool.title ? ` (${sanitizeMcpDisplayText(ref.tool.title)})` : ''}`,
    `Arguments: ${formatArgsPreview(args)}`,
  ];
  if (destructive) {
    details.push('Warning: Server declares this tool as destructive. Review arguments carefully.');
  }
  if (ann?.openWorldHint === true) details.push('Badge: External');
  if (ann?.readOnlyHint === true) details.push('Badge: Claims read-only');
  if (ann?.idempotentHint === true) details.push('Badge: Idempotent');

  const itemId = uid('mcpcall');
  const feedItem: CommandApprovalFeedItem = {
    id: itemId,
    type: 'commands',
    createdAt: Date.now(),
    workspace,
    ...(owner ? { owner } : {}),
    status: 'awaiting',
    estimate: FREE,
    totalSteps: 1,
    steps: [{
      step: 1,
      cmd: MCP_TOOL_INVOKE_CMD,
      title: `Run ${sanitizeMcpDisplayText(ref.toolName)} on ${sanitizeMcpDisplayText(server.name)}`,
      effect: destructive ? 'delete' : 'write',
      args: {
        serverId: ref.serverId,
        serverName: ref.serverName,
        toolName: ref.toolName,
        destructive,
      },
      estimate: FREE,
      details,
    }],
  };
  appendFeed(sessionId, feedItem);

  pauseTurnGuards(sessionId);
  try {
    const decision = await new Promise<McpToolGateDecision>((resolve) => {
      const onAbort = () => {
        if (!pendingToolGates.delete(itemId)) return;
        updateFeedItem<CommandApprovalFeedItem>(sessionId, itemId, { status: 'canceled' });
        resolve('cancel');
      };
      if (signal?.aborted) return onAbort();
      signal?.addEventListener('abort', onAbort, { once: true });
      pendingToolGates.set(itemId, {
        sessionId,
        serverId: ref.serverId,
        toolName: ref.toolName,
        schemaHash,
        destructive,
        resolve: (d) => {
          signal?.removeEventListener('abort', onAbort);
          resolve(d);
        },
      });
    });
    if (decision === 'cancel') {
      return { approved: false, reason: `User denied MCP tool call "${ref.toolName}" on "${ref.serverName}".` };
    }
    return { approved: true };
  } finally {
    resumeTurnGuards(sessionId);
  }
}
