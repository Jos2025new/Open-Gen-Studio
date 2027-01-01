/*
 * Hosts the local media relay (/x/media, vite.config.ts) downloads from: some providers hand back results on storage
 * without CORS, so the browser can neither save nor read them. A fixed list, not an open proxy (docs/seguridad.md).
 * - Atlas/BytePlus/Alibaba storage by domain.
 * - NanoGPT's results bucket on Cloudflare R2 by its exact host only (not every R2 bucket).
 */
import hostPolicy from '../../shared/host-policy.json' with { type: 'json' };

const MEDIA_DOMAIN_LIST: readonly string[] = hostPolicy.mediaDomains;
const MEDIA_EXACT = new Set<string>(hostPolicy.mediaExactHosts);

export function mediaHostAllowed(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (MEDIA_EXACT.has(h)) return true;
  return MEDIA_DOMAIN_LIST.some((d) => h === d || h.endsWith(`.${d}`));
}

/** A URL the relay may download: https, an allowed host and the default port (url.port is '' for 443), never an allowed host's other ports. */
export function mediaUrlAllowed(url: URL): boolean {
  return url.protocol === 'https:' && url.port === '' && !url.username && !url.password && mediaHostAllowed(url.hostname);
}

/** The relay's answer for a host outside the list (the client turns it into a readable error). */
export const HOST_NOT_ALLOWED = 'host not allowed';

/** Redirects the relay follows itself (each hop is checked like the first URL): 20, the limit browsers and fetch use. */
export const MAX_HOPS = 20;

/** The relay's answer when a download redirects more than MAX_HOPS times (a loop, not a refused host). */
export const TOO_MANY_REDIRECTS = 'too many redirects';

/**
 * Where a relayed download goes next: `location` resolved against `current`, only if it is https and an allowed host.
 * The refusal carries the host to name (the relay answers `host not allowed: <host>` for a hop, the client names it).
 */
export function nextHop(current: URL, location: string, hop: number): { url: URL } | { refused: string } | { tooMany: true } {
  if (hop > MAX_HOPS) return { tooMany: true };
  let url: URL;
  try { url = new URL(location, current); } catch { return { refused: current.hostname }; }
  if (!mediaUrlAllowed(url)) return { refused: url.hostname || current.hostname };
  return { url };
}
