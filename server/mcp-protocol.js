// Declarative dual-era MCP protocol negotiation: stateless 2026-07-28 (SEP-2575) with automatic fallback to 2025-* initialize handshake.
import { McpHttpError, McpRpcError, extractSupportedVersions } from './mcp-net.js';

export const MODERN_VERSIONS = ['2026-07-28'];
export const LEGACY_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
export const MCP_CLIENT_INFO = { name: 'open-gen-studio', version: '0.6.0' };

const FALLBACK_RPC_CODES = new Set([-32601, -32600, -32602, -32603, -32020]);

/** Builds a declarative transport profile for a negotiated MCP protocol era and version. */
export function createProtocolProfile(era, version, { sendHeaderOnInit = true } = {}) {
  if (era === 'modern') {
    return {
      era: 'modern',
      version,
      sendVersionHeader: true,
      acceptSessionId: false,
      wrapParams(params) {
        const base = params && typeof params === 'object' && !Array.isArray(params) ? params : {};
        const prevMeta = base._meta && typeof base._meta === 'object' && !Array.isArray(base._meta) ? base._meta : {};
        return {
          ...base,
          _meta: {
            ...prevMeta,
            'io.modelcontextprotocol/protocolVersion': version,
            'io.modelcontextprotocol/clientCapabilities': {},
            'io.modelcontextprotocol/clientInfo': MCP_CLIENT_INFO,
          },
        };
      },
    };
  }
  return {
    era: 'legacy',
    version,
    sendVersionHeader: sendHeaderOnInit && version !== '2025-03-26',
    acceptSessionId: true,
    wrapParams(params) {
      return params;
    },
  };
}

function cleanMetaText(raw, maxLen = 120) {
  return String(raw || '')
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function extractServerInfo(res) {
  if (!res || typeof res !== 'object' || Array.isArray(res)) return null;
  const candidate = (res.serverInfo && typeof res.serverInfo === 'object' && !Array.isArray(res.serverInfo))
    ? res.serverInfo
    : (res._meta && typeof res._meta === 'object' && !Array.isArray(res._meta)
        ? res._meta['io.modelcontextprotocol/serverInfo']
        : null);
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return null;
  const out = {};
  if (typeof candidate.name === 'string' && candidate.name.trim()) out.name = cleanMetaText(candidate.name, 120);
  if (typeof candidate.version === 'string' && candidate.version.trim()) out.version = cleanMetaText(candidate.version, 64);
  return Object.keys(out).length ? out : null;
}

async function initializeLegacy(session, requestedVersion, isAborted) {
  session.setProfile(createProtocolProfile('legacy', requestedVersion, { sendHeaderOnInit: false }));
  const initRes = await session.request('initialize', {
    protocolVersion: requestedVersion,
    capabilities: {},
    clientInfo: MCP_CLIENT_INFO,
  });
  if (isAborted?.()) throw new Error('MCP connection was stopped.');
  const serverVer = typeof initRes?.protocolVersion === 'string' ? initRes.protocolVersion.trim() : '';
  const negotiated = LEGACY_VERSIONS.includes(serverVer) ? serverVer : requestedVersion;
  const profile = createProtocolProfile('legacy', negotiated, { sendHeaderOnInit: true });
  session.setProfile(profile);
  await session.request('notifications/initialized', undefined, true).catch(() => undefined);
  return { profile, serverInfo: extractServerInfo(initRes) };
}

/**
 * Negotiates MCP protocol version:
 * 1) Attempts stateless modern `server/discover` (2026-07-28) with `_meta` + `MCP-Protocol-Version`.
 * 2) Handles `-32022` `UnsupportedProtocolVersionError` by picking the highest mutually supported version.
 * 3) Falls back to legacy `initialize` ONLY on explicit method/version incompatibility (never on 401/403, SSRF, network, or timeout).
 */
export async function negotiateMcpSession(session, { transport, isAborted } = {}) {
  const initial = createProtocolProfile('modern', MODERN_VERSIONS[0]);
  session.setProfile(initial);
  try {
    const discoverRes = await session.request('server/discover', {});
    if (isAborted?.()) throw new Error('MCP connection was stopped.');
    return { profile: initial, serverInfo: extractServerInfo(discoverRes) };
  } catch (err) {
    if (isAborted?.()) throw new Error('MCP connection was stopped.');

    // Explicit version mismatch (-32022): pick highest mutually supported version or fail clearly.
    const supported = extractSupportedVersions(err);
    if (supported !== null) {
      const modernMatch = MODERN_VERSIONS.find((v) => supported.includes(v));
      if (modernMatch) {
        const matched = createProtocolProfile('modern', modernMatch);
        session.setProfile(matched);
        const retryRes = await session.request('server/discover', {});
        if (isAborted?.()) throw new Error('MCP connection was stopped.');
        return { profile: matched, serverInfo: extractServerInfo(retryRes) };
      }
      const legacyMatch = LEGACY_VERSIONS.find((v) => supported.includes(v));
      if (legacyMatch) {
        return initializeLegacy(session, legacyMatch, isAborted);
      }
      throw new Error(
        `MCP server does not support a compatible protocol version (server supports: ${supported.join(', ') || 'none'}).`,
      );
    }

    // Never fall back on auth errors (401/403), SSRF, network errors, or timeouts.
    if (err instanceof McpHttpError) {
      if (err.status === 401 || err.status === 403) throw err;
      if (transport === 'http' && (err.status === 400 || err.status === 404)) {
        return initializeLegacy(session, LEGACY_VERSIONS[0], isAborted);
      }
      throw err;
    }

    if (err instanceof McpRpcError && FALLBACK_RPC_CODES.has(err.code)) {
      return initializeLegacy(session, LEGACY_VERSIONS[0], isAborted);
    }

    throw err;
  }
}
