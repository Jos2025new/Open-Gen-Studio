// URL canonicalization, text sanitization, generic homepage filtering,
// lexical relevance evaluation, and ranking/post-processing for /x/web-research.

export const MAX_PER_DOMAIN = 2;
export const MAX_SOURCES = 8;

const TRACKING_PARAM_RE = /^(?:utm_[a-z0-9_]+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|yclid|igshid|ref_src|_hsenc|_hsmi)$/i;
const STRIP_CHARS_RE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]+/g;
const VALID_PROVIDERS = new Set(['langsearch', 'tavily', 'exa', 'consensus', 'scaff', 'freeserp', 'tavily-keyless']);

const GENERIC_HOMEPAGE_RE = /^(?:www\.)?(?:google\.[a-z.]+|search\.google(?:\.[a-z.]+)?|bing\.com|yahoo\.com|duckduckgo\.com|yandex\.[a-z.]+)$/i;
const PRIMARY_DOMAIN_RE = /^(?:docs\.|blog\.|developers\.|ai\.|deepmind\.google$|blog\.google$|github\.com$|arxiv\.org$|openreview\.net$|huggingface\.co$|developer\.mozilla\.org$)/i;

const QUERY_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'what', 'how', 'why', 'are', 'was', 'were',
  'new', 'news', 'latest', 'recent', 'release', 'update', 'updates', 'about', 'best', 'top',
  'los', 'las', 'una', 'unos', 'unas', 'del', 'por', 'para', 'con', 'sobre', 'que', 'como', 'mas', 'más',
  'nuevos', 'nuevas', 'ultimos', 'últimos', 'recientes', 'actual',
]);

function foldText(raw) {
  return String(raw || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function sanitizeWebText(raw, maxLen = 600) {
  if (typeof raw !== 'string') return '';
  const clean = raw.replace(STRIP_CHARS_RE, ' ').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

export function normalizeWebQuery(raw) {
  return sanitizeWebText(raw, 240);
}

/** Canonicalizes an http(s) URL, strips tracking params and fragments, and returns a dedup key + domain. */
export function canonicalizeWebUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  parsed.hash = '';
  const kept = [];
  for (const [k, v] of parsed.searchParams.entries()) {
    if (!TRACKING_PARAM_RE.test(k)) kept.push([k, v]);
  }
  kept.sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1));
  parsed.search = '';
  for (const [k, v] of kept) parsed.searchParams.append(k, v);
  const host = parsed.hostname.toLowerCase();
  const domain = host.replace(/^www\./, '');
  if (!domain) return null;
  const normPath = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, '') : parsed.pathname;
  const dedupKey = `${parsed.protocol}//${domain}${parsed.port ? `:${parsed.port}` : ''}${normPath}${parsed.search}`;
  return { url: parsed.toString(), domain, dedupKey };
}

export function isGenericPortalHomepage(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (!GENERIC_HOMEPAGE_RE.test(u.hostname)) return false;
    const p = u.pathname.replace(/\/+$/, '');
    return p === '' || p === '/webhp' || p === '/search';
  } catch {
    return false;
  }
}

export function queryKeywords(query) {
  const tokens = foldText(query)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !QUERY_STOPWORDS.has(t));
  return [...new Set(tokens)];
}

function scoreSourceText(keys, title, url, domain, snippet) {
  if (!keys.length) return 0;
  const titleHay = foldText(`${title} ${url}`);
  const snippetHay = foldText(snippet);
  let score = 0;
  for (const k of keys) {
    if (titleHay.includes(k)) score += 2;
    else if (snippetHay.includes(k)) score += 1;
  }
  if (score > 0 && PRIMARY_DOMAIN_RE.test(domain)) score += 1;
  return score;
}

/**
 * Evaluates lexical relevance of provider results against a query.
 * - Accepts 1 unique highly relevant result (`requiredRows = Math.min(2, useful.length)`).
 * - Rejects 2+ irrelevant results so the cascade triggers fallback.
 * - Computes `aggregateScore` to pick the best-effort candidate if no provider passes.
 */
export function evaluateLexicalRelevance(query, results) {
  const keys = queryKeywords(query);
  const useful = [];
  for (const r of results) {
    const canon = canonicalizeWebUrl(r?.url);
    if (!canon || isGenericPortalHomepage(canon.url)) continue;
    useful.push({ raw: r, canon });
  }
  if (!useful.length) return { relevant: false, aggregateScore: 0 };
  if (!keys.length) return { relevant: true, aggregateScore: useful.length };

  const matchedKeys = new Set();
  let matchingRows = 0;
  let aggregateScore = 0;
  for (const { raw, canon } of useful) {
    const title = sanitizeWebText(raw?.title, 200) || canon.domain;
    const snippet = sanitizeWebText(raw?.snippet ?? raw?.content, 600);
    const hay = foldText(`${title} ${canon.url} ${snippet}`);
    let rowHit = false;
    for (const k of keys) {
      if (hay.includes(k)) {
        matchedKeys.add(k);
        rowHit = true;
      }
    }
    if (rowHit) matchingRows++;
    aggregateScore += scoreSourceText(keys, title, canon.url, canon.domain, snippet);
  }
  const requiredRows = Math.min(2, useful.length);
  const minKeys = keys.length >= 2 ? 2 : 1;
  return {
    relevant: matchingRows >= requiredRows && matchedKeys.size >= minKeys,
    aggregateScore,
  };
}

export function hasLexicalRelevance(query, results) {
  return evaluateLexicalRelevance(query, results).relevant;
}

/**
 * Deduplicates by canonical URL keeping the highest-scoring duplicate, scores and ranks
 * (`score DESC, idx ASC`) BEFORE enforcing `maxPerDomain` and `maxSources`, drops zero-score
 * noise only when at least 2 relevant hits exist, and preserves per-source `provider`.
 */
export function postProcessSources(
  rawItems,
  { maxPerDomain = MAX_PER_DOMAIN, maxSources = MAX_SOURCES, queries = [] } = {},
) {
  const keys = queries.length ? queryKeywords(queries.join(' ')) : [];
  const byDedupKey = new Map();

  for (let idx = 0; idx < rawItems.length; idx++) {
    const item = rawItems[idx];
    const canon = canonicalizeWebUrl(item?.url);
    if (!canon || isGenericPortalHomepage(canon.url)) continue;

    const title = sanitizeWebText(item?.title, 200) || canon.domain;
    const snippet = sanitizeWebText(item?.snippet ?? item?.content, 600);
    if (!snippet && !title) continue;
    const publishedAt = sanitizeWebText(item?.publishedAt ?? item?.published_date, 40) || undefined;
    const provider = typeof item?.provider === 'string' && VALID_PROVIDERS.has(item.provider)
      ? item.provider
      : undefined;

    const score = scoreSourceText(keys, title, canon.url, canon.domain, snippet);
    const candidate = {
      score,
      idx,
      entry: {
        id: 0,
        title,
        url: canon.url,
        domain: canon.domain,
        ...(publishedAt ? { publishedAt } : {}),
        snippet,
        state: 'snippet',
        queryIndex: Number.isInteger(item?.queryIndex) ? item.queryIndex : 0,
        ...(provider ? { provider } : {}),
      },
    };

    const existing = byDedupKey.get(canon.dedupKey);
    if (!existing || candidate.score > existing.score) {
      byDedupKey.set(canon.dedupKey, candidate);
    }
  }

  let ranked = [...byDedupKey.values()];
  if (keys.length) {
    const relevant = ranked.filter((c) => c.score > 0);
    if (relevant.length >= 2) ranked = relevant;
    ranked.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));
  }

  const domainCounts = new Map();
  const out = [];
  for (const c of ranked) {
    const count = domainCounts.get(c.entry.domain) ?? 0;
    if (count >= maxPerDomain) continue;
    domainCounts.set(c.entry.domain, count + 1);
    out.push({ ...c.entry, id: out.length + 1 });
    if (out.length >= maxSources) break;
  }
  return out;
}
