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

export type WebResearchProvider = 'scaff' | 'freeserp' | 'tavily-keyless';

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
