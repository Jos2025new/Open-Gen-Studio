// Single transport boundary for all local host (/x/*) calls across Desktop, Web, and Android.
// In Desktop/Vite same-origin mode, baseUrl is '' and token is ''.
// In Android Tauri loopback mode (or optional remote companion), window.__OGS_HOST__ provides { baseUrl, token }.

export interface HostConfig {
  baseUrl: string;
  token?: string;
}

declare global {
  interface Window {
    __OGS_HOST__?: Partial<HostConfig>;
  }
}

let customConfig: HostConfig | null = null;

function readInjectedConfig(): HostConfig {
  if (customConfig) return customConfig;
  if (typeof window !== 'undefined' && window.__OGS_HOST__?.baseUrl) {
    return {
      baseUrl: String(window.__OGS_HOST__.baseUrl).replace(/\/+$/, ''),
      token: window.__OGS_HOST__.token ? String(window.__OGS_HOST__.token) : undefined,
    };
  }
  return { baseUrl: '' };
}

export function setHostConfig(config: HostConfig | null): void {
  customConfig = config
    ? { baseUrl: config.baseUrl.replace(/\/+$/, ''), token: config.token }
    : null;
}

export function getHostBaseUrl(): string {
  return readInjectedConfig().baseUrl;
}

export function hostUrl(path: string): string {
  const base = readInjectedConfig().baseUrl;
  if (!base) return path;
  if (/^https?:\/\//i.test(path) || path.startsWith('//')) return path;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

function isTargetLocalHost(url: string, baseUrl: string): boolean {
  if (baseUrl) {
    try {
      return new URL(url).origin === new URL(baseUrl).origin;
    } catch {
      return false;
    }
  }
  return url.startsWith('/') && !url.startsWith('//');
}

export function hostFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const { baseUrl, token } = readInjectedConfig();
  const url = hostUrl(path);
  if (!token || !isTargetLocalHost(url, baseUrl)) return fetch(url, init);
  const headers = new Headers(init.headers);
  if (!headers.has('X-OGS-Token')) headers.set('X-OGS-Token', token);
  return fetch(url, { ...init, headers });
}
