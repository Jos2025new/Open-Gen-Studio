import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

export type WebResearchServerProvider =
  | 'langsearch'
  | 'tavily'
  | 'exa'
  | 'consensus'
  | 'scaff'
  | 'freeserp'
  | 'tavily-keyless';

export interface WebResearchServerSource {
  id: number;
  title: string;
  url: string;
  domain: string;
  publishedAt?: string;
  snippet: string;
  state: 'snippet';
  queryIndex: number;
  provider?: WebResearchServerProvider;
}

export interface WebResearchServerResponse {
  provider: WebResearchServerProvider;
  providers?: WebResearchServerProvider[];
  scope: 'snippets-only';
  queriesSent: string[];
  cachedCount: number;
  sources: WebResearchServerSource[];
  warning?: string;
  error?: {
    code: 'rate_limit' | 'upstream_error' | 'timeout' | 'aborted' | 'invalid_request';
    message: string;
  };
  elapsedMs: number;
}

export interface CachedQueryPayload<T = unknown> {
  provider: WebResearchServerProvider;
  lowRelevance?: boolean;
  results: T[];
}

export interface MemoryLruCache<T = CachedQueryPayload> {
  get(key: string): T | null;
  set(key: string, value: T): void;
  size(): number;
  clear(): void;
}

export interface WebResearchMiddlewareOptions {
  fetchImpl?: typeof fetch;
  now?: () => number;
  cache?: MemoryLruCache;
  timeoutMs?: number;
  deadlineMs?: number;
  maxBodyBytes?: number;
  maxUpstreamBytes?: number;
  dataDir?: string;
  getKey?: (provider: 'langsearch' | 'tavily' | 'exa' | 'consensus') => string | null | Promise<string | null>;
}

export const AUTH_SEARCH_PROVIDERS: readonly ['langsearch', 'tavily', 'exa', 'consensus'];
export const LANGSEARCH_SEARCH_URL: string;
export const EXA_SEARCH_URL: string;
export const CONSENSUS_SEARCH_URL: string;
export const SCAFF_SEARCH_URL: string;
export const FREESERP_SEARCH_URL: string;
export const TAVILY_SEARCH_URL: string;
export const WEB_RESEARCH_PATH: string;
export const MAX_BODY_BYTES: number;
export const MAX_UPSTREAM_BYTES: number;
export const DEFAULT_TIMEOUT_MS: number;
export const DEFAULT_DEADLINE_MS: number;
export const MAX_QUERIES: number;
export const MAX_RESULTS_PER_QUERY: number;
export const MIN_CONFIGURABLE_SOURCES: number;
export const MAX_CONFIGURABLE_SOURCES: number;
export const MAX_PER_DOMAIN: number;
export const MAX_SOURCES: number;
export const CACHE_MAX_ENTRIES: number;
export const CACHE_TTL_MS: number;

export function sanitizeWebText(raw: unknown, maxLen?: number): string;
export function normalizeWebQuery(raw: unknown): string;
export function canonicalizeWebUrl(rawUrl: string): { url: string; domain: string; dedupKey: string } | null;
export function hasLexicalRelevance(query: string, results: Array<{ title?: unknown; url?: unknown; snippet?: unknown; content?: unknown }>): boolean;
export function createMemoryLruCache(opts?: { maxEntries?: number; ttlMs?: number; now?: () => number }): MemoryLruCache;
export function postProcessSources(
  rawItems: Array<{
    title?: unknown;
    url?: unknown;
    snippet?: unknown;
    content?: unknown;
    publishedAt?: unknown;
    published_date?: unknown;
    queryIndex?: number;
    provider?: WebResearchServerProvider;
  }>,
  opts?: { maxPerDomain?: number; maxSources?: number; queries?: string[] },
): WebResearchServerSource[];

export function createWebResearchMiddleware(
  options?: WebResearchMiddlewareOptions,
): (req: IncomingMessage, res: ServerResponse, next: () => void) => Promise<void>;

export const webResearchMiddleware: (req: IncomingMessage, res: ServerResponse, next: () => void) => Promise<void>;
export function webResearchPlugin(options?: WebResearchMiddlewareOptions): Plugin;
