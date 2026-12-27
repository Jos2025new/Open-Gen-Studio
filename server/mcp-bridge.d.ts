import type { IncomingMessage, ServerResponse } from 'node:http';

export class McpHttpError extends Error {
  status: number;
  statusText: string;
  body: string;
  wwwAuthenticate: string;
  resourceMetadataUrl?: string;
  code: 'auth_required' | 'http_error';
}

export class McpRpcError extends Error {
  code: number;
  data?: unknown;
}

export function parseWwwAuthenticateBearer(headerValue: string): {
  scheme: string;
  resourceMetadataUrl?: string;
  realm?: string;
  scope?: string;
  error?: string;
} | null;

export function isPrivateOrReservedIp(ip: string): boolean;
export function validateMcpUrl(raw: string, opts?: { allowQuery?: boolean }): { ok: true; url: string; loopback: boolean } | { ok: false; error: string };
export function pinnedHttpPost(
  urlStr: string,
  headers: Record<string, string>,
  bodyStr: string,
  opts?: {
    signal?: AbortSignal;
    timeoutMs?: number;
    maxBytes?: number;
    dnsLookupFn?: (host: string, opts: { all: true }) => Promise<Array<{ address: string; family: number }>>;
    skipIpCheck?: boolean;
  },
): Promise<{ status: number; statusText: string; headers: Record<string, string | string[] | undefined>; text: string }>;

export function createMcpBridge(opts?: {
  workspaceRoot?: string;
  homeDir?: string;
  dnsLookup?: (host: string, opts: { all: true }) => Promise<Array<{ address: string; family: number }>>;
  maxResponseBytes?: number;
  timeoutMs?: number;
}): {
  connect(payload: Record<string, unknown>): Promise<unknown>;
  disconnect(serverId: string): { ok: boolean; id: string; disconnected: boolean };
  status(): { servers: unknown[] };
  callTool(opts: { serverId: string; toolName: string; args?: unknown }): Promise<{ ok: boolean; isError: boolean; text: string; truncated: boolean }>;
  handle(req: IncomingMessage, res: ServerResponse, path: string): Promise<void>;
  cleanupAll(): void;
};
