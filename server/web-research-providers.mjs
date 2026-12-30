// Fixed-endpoint HTTPS search adapters for POST /x/web-research:
// 4 optional API-key plugins (LangSearch, Tavily, Exa, Consensus) + 3 keyless providers (Scaff, FreeSerp, Tavily keyless).
// Zero SSRF: every upstream URL is a compile-time constant, redirect: 'manual', credentials: 'omit'.
import { createHash } from 'node:crypto';

export const LANGSEARCH_SEARCH_URL = 'https://api.langsearch.com/v1/web-search';
export const TAVILY_SEARCH_URL = 'https://api.tavily.com/search';
export const EXA_SEARCH_URL = 'https://api.exa.ai/search';
export const CONSENSUS_SEARCH_URL = 'https://api.consensus.app/v1/search';
export const SCAFF_SEARCH_URL = 'https://search.scaff.dev/api/search';
export const FREESERP_SEARCH_URL = 'https://freeserp.ai/api.php';

export const AUTH_SEARCH_PROVIDERS = ['langsearch', 'tavily', 'exa', 'consensus'];
export const DEFAULT_MAX_RESULTS = 8;

const isObjectItem = (r) => Boolean(r && typeof r === 'object');

function joinHighlights(arr) {
  if (!Array.isArray(arr) || !arr.length) return '';
  return arr
    .filter((item) => typeof item === 'string' && item.trim())
    .map((item) => item.trim())
    .join(' ');
}

function normalizeConsensusUrl(r) {
  if (typeof r?.consensus_url === 'string') {
    const raw = r.consensus_url.trim();
    if (/^https?:\/\//i.test(raw)) {
      try {
        const parsed = new URL(raw);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return raw;
      } catch { /* fall through to DOI */ }
    }
  }
  if (typeof r?.doi === 'string' && r.doi.trim()) {
    const cleanDoi = r.doi
      .trim()
      .replace(/^doi:\s*/i, '')
      .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
      .trim();
    if (cleanDoi) return `https://doi.org/${cleanDoi}`;
  }
  return '';
}

function normalizePublishYear(raw) {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw >= 1000 && raw <= 9999 ? String(raw) : undefined;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return /^\d{4}$/.test(trimmed) ? trimmed : undefined;
  }
  return undefined;
}

const AUTH_SPECS = {
  langsearch: {
    id: 'langsearch',
    auth: true,
    buildRequest: ({ query, intent, maxResults = DEFAULT_MAX_RESULTS, apiKey, signal }) => ({
      url: LANGSEARCH_SEARCH_URL,
      init: {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          query,
          count: maxResults,
          freshness: intent === 'news' ? 'oneMonth' : 'noLimit',
          contents: { highlights: true },
        }),
        credentials: 'omit',
        redirect: 'manual',
        signal,
      },
    }),
    checkJsonError: (json) => {
      if (!json || typeof json !== 'object' || json.code == null) return null;
      const code = Number(json.code);
      if (code === 200) return null;
      return Number.isFinite(code) ? code : 502;
    },
    parseResults: (json) => {
      const items = Array.isArray(json?.data?.webPages?.value) ? json.data.webPages.value : [];
      return items.filter(isObjectItem).map((r) => ({
        title: r.name ?? r.title,
        url: r.url,
        snippet: joinHighlights(r.highlights) || r.snippet || r.summary,
        publishedAt: r.datePublished ?? r.dateLastCrawled,
        provider: 'langsearch',
      }));
    },
  },
  tavily: {
    id: 'tavily',
    auth: true,
    buildRequest: ({ query, intent, maxResults = DEFAULT_MAX_RESULTS, apiKey, signal }) => ({
      url: TAVILY_SEARCH_URL,
      init: {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          query,
          max_results: maxResults,
          search_depth: 'basic',
          topic: intent === 'news' ? 'news' : 'general',
          include_answer: false,
          include_raw_content: false,
        }),
        credentials: 'omit',
        redirect: 'manual',
        signal,
      },
    }),
    parseResults: (json) => {
      const items = Array.isArray(json?.results) ? json.results : [];
      return items.filter(isObjectItem).map((r) => ({
        title: r.title,
        url: r.url,
        snippet: r.content ?? r.snippet,
        publishedAt: r.published_date ?? r.publishedAt,
        provider: 'tavily',
      }));
    },
  },
  exa: {
    id: 'exa',
    auth: true,
    buildRequest: ({ query, maxResults = DEFAULT_MAX_RESULTS, apiKey, signal }) => ({
      url: EXA_SEARCH_URL,
      init: {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'x-api-key': apiKey,
        },
        body: JSON.stringify({
          query,
          numResults: maxResults,
          type: 'auto',
          contents: { highlights: true },
        }),
        credentials: 'omit',
        redirect: 'manual',
        signal,
      },
    }),
    parseResults: (json) => {
      const items = Array.isArray(json?.results) ? json.results : [];
      return items.filter(isObjectItem).map((r) => ({
        title: r.title,
        url: r.url,
        snippet: joinHighlights(r.highlights) || r.text || r.snippet,
        publishedAt: r.publishedDate ?? r.published_date,
        provider: 'exa',
      }));
    },
  },
  consensus: {
    id: 'consensus',
    auth: true,
    buildRequest: ({ query, maxResults = DEFAULT_MAX_RESULTS, apiKey, signal }) => ({
      url: `${CONSENSUS_SEARCH_URL}?query=${encodeURIComponent(query)}&page_size=${maxResults}`,
      init: {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'x-api-key': apiKey,
        },
        credentials: 'omit',
        redirect: 'manual',
        signal,
      },
    }),
    parseResults: (json) => {
      const items = Array.isArray(json?.results) ? json.results : [];
      return items.filter(isObjectItem).map((r) => ({
        title: r.title,
        url: normalizeConsensusUrl(r),
        snippet: [r.takeaway, r.journal_name]
          .filter((v) => typeof v === 'string' && v.trim())
          .map((v) => v.trim())
          .join(' · ') || r.abstract || r.snippet,
        publishedAt: normalizePublishYear(r.publish_year) ?? (typeof r.publishedAt === 'string' ? r.publishedAt : undefined),
        provider: 'consensus',
      }));
    },
  },
};

export const KEYLESS_SPECS = {
  scaff: {
    id: 'scaff',
    auth: false,
    buildRequest: ({ query, maxResults = DEFAULT_MAX_RESULTS, signal }) => ({
      url: `${SCAFF_SEARCH_URL}?q=${encodeURIComponent(query)}&limit=${maxResults}`,
      init: {
        method: 'GET',
        headers: { Accept: 'application/json' },
        credentials: 'omit',
        redirect: 'manual',
        signal,
      },
    }),
    parseResults: (json) => {
      const items = Array.isArray(json?.results) ? json.results : [];
      return items.filter(isObjectItem).map((r) => ({
        title: r.title,
        url: r.url,
        snippet: r.snippet ?? r.content,
        publishedAt: r.publishedAt ?? r.published_date,
        provider: 'scaff',
      }));
    },
  },
  freeserp: {
    id: 'freeserp',
    auth: false,
    buildRequest: ({ query, maxResults = DEFAULT_MAX_RESULTS, signal }) => ({
      url: `${FREESERP_SEARCH_URL}?index=web&q=${encodeURIComponent(query)}&size=${maxResults}`,
      init: {
        method: 'GET',
        headers: { Accept: 'application/json' },
        credentials: 'omit',
        redirect: 'manual',
        signal,
      },
    }),
    parseResults: (json) => {
      const items = Array.isArray(json?.results) ? json.results : [];
      return items.filter(isObjectItem).map((r) => ({
        title: r.title,
        url: r.url,
        snippet: r.snippet ?? r.content,
        publishedAt: r.crawled_at ?? r.publishedAt ?? r.published_date,
        provider: 'freeserp',
      }));
    },
  },
  'tavily-keyless': {
    id: 'tavily-keyless',
    auth: false,
    buildRequest: ({ query, maxResults = DEFAULT_MAX_RESULTS, signal }) => ({
      url: TAVILY_SEARCH_URL,
      init: {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Tavily-Access-Mode': 'keyless',
        },
        body: JSON.stringify({
          query,
          max_results: maxResults,
          search_depth: 'basic',
          include_answer: false,
          include_raw_content: false,
        }),
        credentials: 'omit',
        redirect: 'manual',
        signal,
      },
    }),
    parseResults: (json) => {
      const items = Array.isArray(json?.results) ? json.results : [];
      return items.filter(isObjectItem).map((r) => ({
        title: r.title,
        url: r.url,
        snippet: r.content ?? r.snippet,
        publishedAt: r.published_date ?? r.publishedAt,
        provider: 'tavily-keyless',
      }));
    },
  },
};

/**
 * Resolves the active cascade order for a request based on intent and configured optional keys.
 * Strict cost/quota cap: at most 1 authenticated plugin runs per query (highest priority, or Consensus for science),
 * followed by Scaff -> FreeSerp (-> Tavily keyless unless authenticated Tavily is the selected primary).
 */
export function buildProviderCascade({ intent = 'general', keys = {} } = {}) {
  const cleanKeys = {};
  for (const id of AUTH_SEARCH_PROVIDERS) {
    const raw = keys?.[id];
    if (typeof raw === 'string' && raw.trim()) cleanKeys[id] = raw.trim();
  }

  const authOrder = intent === 'science' && cleanKeys.consensus
    ? ['consensus', 'langsearch', 'tavily', 'exa']
    : ['langsearch', 'tavily', 'exa', 'consensus'];

  const primaryId = authOrder.find((id) => Boolean(cleanKeys[id])) ?? null;
  const primaryAuth = primaryId ? { ...AUTH_SPECS[primaryId], apiKey: cleanKeys[primaryId] } : null;

  const specs = [];
  if (primaryAuth) specs.push(primaryAuth);
  specs.push(KEYLESS_SPECS.scaff, KEYLESS_SPECS.freeserp);
  if (primaryAuth?.id !== 'tavily') specs.push(KEYLESS_SPECS['tavily-keyless']);

  const authFp = primaryAuth
    ? createHash('sha256').update(`${primaryAuth.id}:${primaryAuth.apiKey}`).digest('hex').slice(0, 12)
    : 'keyless';

  return {
    specs,
    tier: primaryAuth ? primaryAuth.id : 'keyless',
    authFp,
  };
}
