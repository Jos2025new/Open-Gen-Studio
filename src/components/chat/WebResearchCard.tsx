import { CircleAlert, CircleStop, ExternalLink, Globe, Info, LoaderCircle, TriangleAlert } from '../ui/icons';
import type { WebResearchFeedItem } from '../../engine/planFeedTypes';
import { WEB_RESEARCH_NOTICE, safeWebHref, stopWebResearchItem } from '../../engine/webResearch';
import { Button } from '../ui/primitives';

const PROVIDER_LABELS: Record<WebResearchFeedItem['provider'], string> = {
  scaff: 'Scaff',
  freeserp: 'FreeSerp',
  'tavily-keyless': 'Tavily keyless',
};

export function WebResearchCard({ item, sessionId }: { item: WebResearchFeedItem; sessionId: string }) {
  const running = item.status === 'running';
  const citedSet = Array.isArray(item.citedIds) ? new Set(item.citedIds) : null;
  const usageKnown = item.sources.some((s) => typeof s.used === 'boolean') || citedSet !== null;

  const statusText = running
    ? 'Buscando en la web…'
    : item.status === 'canceled'
      ? 'Cancelada'
      : item.status === 'error'
        ? 'Error'
        : `${item.sources.length} fuente${item.sources.length === 1 ? '' : 's'}`;

  return (
    <article className={`plan-card cc-w web-research-card st-${item.status}`}>
      <header className="web-research-head">
        <span className="web-research-title-wrap">
          <Globe size={15} aria-hidden />
          <span className="plan-title">Búsqueda web</span>
          <span className="web-research-provider faint">{PROVIDER_LABELS[item.provider] ?? 'Scaff'}</span>
        </span>
        <span className="web-research-status">
          {running ? <LoaderCircle size={13} className="spin" aria-hidden /> : null}
          <span className="web-research-status-label num">{statusText}</span>
          {!running && (item.cachedCount ?? 0) > 0 ? (
            <span className="web-research-badge num">{item.cachedCount} caché</span>
          ) : null}
          {!running && item.elapsedMs != null && item.elapsedMs > 0 ? (
            <span className="web-research-elapsed faint num">{item.elapsedMs} ms</span>
          ) : null}
          {running ? (
            <Button
              size="sm"
              variant="ghost"
              className="web-research-stop"
              aria-label="Stop web search"
              onClick={() => stopWebResearchItem(sessionId, item.id)}
            >
              <CircleStop size={13} aria-hidden />
              Stop
            </Button>
          ) : null}
        </span>
      </header>

      {item.queriesSent.length ? (
        <div className="web-research-queries" aria-label="Consultas enviadas">
          <span className="web-research-queries-label faint">Consultas:</span>
          {item.queriesSent.map((q, idx) => (
            <code key={idx} className="web-research-query">{q}</code>
          ))}
        </div>
      ) : null}

      <div className="web-research-notice" role="note">
        <Info size={13} aria-hidden />
        <span>{WEB_RESEARCH_NOTICE}</span>
      </div>

      {item.warning ? (
        <div className="web-research-warn" role="status">
          <TriangleAlert size={13} aria-hidden />
          <span>{item.warning}</span>
        </div>
      ) : null}

      {item.error ? (
        <div className="web-research-error" role="alert">
          <CircleAlert size={13} aria-hidden />
          <span>{item.error.message}</span>
        </div>
      ) : null}

      {item.sources.length ? (
        <ol className="web-research-sources">
          {item.sources.map((s) => {
            const href = safeWebHref(s.url);
            const isUsed = typeof s.used === 'boolean' ? s.used : Boolean(citedSet?.has(s.id));
            return (
              <li key={s.id} className={`web-source ${usageKnown ? (isUsed ? 'is-used' : 'is-unused') : ''}`}>
                <div className="web-source-top">
                  <span className="web-source-id num">[{s.id}]</span>
                  {href ? (
                    <a
                      className="web-source-link"
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <span>{s.title}</span>
                      <ExternalLink size={11} aria-hidden />
                    </a>
                  ) : (
                    <span className="web-source-link">{s.title}</span>
                  )}
                  {usageKnown ? (
                    <span className={`web-source-usage ${isUsed ? 'is-used' : 'is-unused'}`}>
                      {isUsed ? 'Citada' : 'No citada'}
                    </span>
                  ) : null}
                </div>
                <div className="web-source-meta faint">
                  <span>{s.domain}</span>
                  {s.publishedAt ? <span>· {s.publishedAt}</span> : null}
                  <span>· Extracto</span>
                </div>
                {s.snippet ? <p className="web-source-snippet">{s.snippet}</p> : null}
              </li>
            );
          })}
        </ol>
      ) : null}
    </article>
  );
}
