export type ResearchIntent = 'general' | 'docs' | 'news' | 'science' | 'product';
export type ResearchDepth = 'quick' | 'deep';
export type SourceReadState = 'snippet' | 'partial' | 'complete' | 'failed';

export interface ResearchWebInput {
  question: string;
  queries: string[];
  intent?: ResearchIntent;
  depth?: ResearchDepth;
}

export interface WebResearchSource {
  id: number;
  title: string;
  url: string;
  domain: string;
  publishedAt?: string;
  snippet: string;
  state: SourceReadState;
  queryIndex: number;
  provider?: WebResearchProvider;
  used?: boolean;
  reason?: string;
}

export type WebResearchErrorCode =
  | 'rate_limit'
  | 'upstream_error'
  | 'timeout'
  | 'aborted'
  | 'invalid_request';

export const WEB_SEARCH_KEY_PROVIDERS = ['langsearch', 'tavily', 'exa', 'consensus'] as const;
export type WebSearchKeyProvider = typeof WEB_SEARCH_KEY_PROVIDERS[number];
export type WebResearchProvider = WebSearchKeyProvider | 'scaff' | 'freeserp' | 'tavily-keyless';

export const WEB_PROVIDER_LABELS: Record<WebResearchProvider, string> = {
  langsearch: 'LangSearch',
  tavily: 'Tavily',
  exa: 'Exa',
  consensus: 'Consensus',
  scaff: 'Scaff',
  freeserp: 'FreeSerp',
  'tavily-keyless': 'Tavily keyless',
};

export interface WebResearchResult {
  provider: WebResearchProvider;
  providers?: WebResearchProvider[];
  scope: 'snippets-only';
  queriesSent: string[];
  cachedCount: number;
  sources: WebResearchSource[];
  warning?: string;
  error?: {
    code: WebResearchErrorCode;
    message: string;
  };
  elapsedMs: number;
}
