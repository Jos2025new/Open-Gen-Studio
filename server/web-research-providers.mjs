// Fixed-endpoint HTTPS search adapters for POST /x/web-research:
// 4 optional API-key plugins (LangSearch, Tavily, Exa, Consensus) + 3 keyless providers (Scaff, FreeSerp, Tavily keyless).
// Zero SSRF: every upstream URL is a compile-time constant, redirect: 'manual', credentials: 'omit'.

export const LANGSEARCH_SEARCH_URL = 'https://api.langsearch.com/v1/web-search';
export const TAVILY_SEARCH_URL = 'https://api.tavily.com/search';
export const EXA_SEARCH_URL = 'https://api.exa.ai/search';
export const CONSENSUS_SEARCH_URL = 'https://api.consensus.app/v1/search';
export const SCAFF_SEARCH_URL = 'https://search.scaff.dev/api/search';
export const FREESERP_SEARCH_URL = 'https://freeserp.ai/api.php';

export const AUTH_SEARCH_PROVIDERS = ['langsearch', 'tavily', 'exa', 'consensus'];
export const DEFAULT_MAX_RESULTS = 8;

function joinHighlights(arr) {
  if (!Array.isArray(arr) || !arr.length) return '';
  return arr
    .filter((item) => typeof item === 'string' && item.trim())
    .map((item) => item.trim())
    .join(' ');
}

function normalizeConsensusUrl(r) {
  if (typeof r?.consensus_url === 'string' && r.consensus_url.trim()) {
    return r.consensus_url.trim();
  }
  if (typeof r?.doi === 'string' && r.doi.trim()) {
    const cleanDoi = r.doi.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
    if (cleanDoi) return `https://doi.org/${cleanDoi}`;
  }
  return '';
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
    parseResults: (json) => {
      const items = Array.isArray(json?.data?.webPages?.value) ? json.data.webPages.value : [];
      return items.map((r) => ({
        title: r?.name ?? r?.title,
        url: r?.url,
        snippet: joinHighlights(r?.highlights) || r?.snippet || r?.summary,
        publishedAt: r?.datePublished ?? r?.dateLastCrawled,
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
      return items.map((r) => ({
        title: r?.title,
        url: r?.url,
        snippet: r?.content ?? r?.snippet,
        publishedAt: r?.published_date ?? r?.publishedAt,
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
      return items.map((r) => ({
        title: r?.title,
        url: r?.url,
        snippet: joinHighlights(r?.highlights) || r?.text || r?.snippet,
        publishedAt: r?.publishedDate ?? r?.published_date,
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
      return items.map((r) => ({
        title: r?.title,
        url: normalizeConsensusUrl(r),
        snippet: [r?.takeaway, r?.journal_name]
          .filter((v) => typeof v === 'string' && v.trim())
          .map((v) => v.trim())
          .join(' · ') || r?.abstract || r?.snippet,
        publishedAt: r?.publish_year != null ? String(r.publish_year) : r?.publishedAt,
        provider: 'consensus',
      }));
    },
  },
};

const KEYLESS_SPECS = {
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
      return items.map((r) => ({
        title: r?.title,
        url: r?.url,
        snippet: r?.snippet ?? r?.content,
        publishedAt: r?.publishedAt ?? r?.published_date,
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
      return items.map((r) => ({
        title: r?.title,
        url: r?.url,
        snippet: r?.snippet ?? r?.content,
        publishedAt: r?.crawled_at ?? r?.publishedAt ?? r?.published_date,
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
      return items.map((r) => ({
        title: r?.title,
        url: r?.url,
        snippet: r?.content ?? r?.snippet,
        publishedAt: r?.published_date ?? r?.publishedAt,
        provider: 'tavily-keyless',
      }));
    },
  },
};

/**
 * Resolves the active cascade order for a request based on intent and configured optional keys.
 * - General/docs/news/product: langsearch -> tavily -> exa -> consensus -> scaff -> freeserp -> tavily-keyless
 * - Science (when consensus has a key): consensus -> langsearch -> tavily -> exa -> scaff -> freeserp -> tavily-keyless
 * - Omits tavily-keyless when authenticated tavily is enabled to avoid duplicate Tavily calls.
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

  const enabledAuth = [];
  const specs = [];
  for (const id of authOrder) {
    if (!cleanKeys[id]) continue;
    enabledAuth.push(id);
    specs.push({ ...AUTH_SPECS[id], apiKey: cleanKeys[id] });
  }

  specs.push(KEYLESS_SPECS.scaff, KEYLESS_SPECS.freeserp);
  if (!cleanKeys.tavily) specs.push(KEYLESS_SPECS['tavily-keyless']);

  return {
    specs,
    tier: enabledAuth.join(',') || 'keyless',
  };
}
