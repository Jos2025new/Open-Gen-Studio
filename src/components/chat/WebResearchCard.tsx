import { useState } from 'react';
import { ChevronDown, ChevronUp, CircleAlert, CircleStop, ExternalLink, Globe, Info, LoaderCircle, TriangleAlert } from '../ui/icons';
import type { WebResearchFeedItem } from '../../engine/planFeedTypes';
import { WEB_RESEARCH_NOTICE, safeWebHref, stopWebResearchItem } from '../../engine/webResearch';
import { setStudioBoard } from '../../lib/studioBoard';
import { useStore } from '../../store/store';
import { Button } from '../ui/primitives';

const PROVIDER_LABELS: Record<WebResearchFeedItem['provider'], string> = {
  scaff: 'Scaff',
  freeserp: 'FreeSerp',
  'tavily-keyless': 'Tavily keyless',
};

const COLLAPSED_OUTLINE_LIMIT = 2;

export function WebResearchCard({ item, sessionId }: { item: WebResearchFeedItem; sessionId: string }) {
  const [expanded, setExpanded] = useState(false);
  const [viewMode, setViewMode] = useState<'outline' | 'extracts'>('outline');
  const [focusedSourceId, setFocusedSourceId] = useState<number | null>(null);
  const searchNumber = useStore((s) => {
    const list = (s.sessions[sessionId]?.feed ?? []).filter((f) => f.type === 'web_research');
    const idx = list.findIndex((f) => f.id === item.id);
    return idx >= 0 ? idx + 1 : 0;
  });

  const running = item.status === 'running';
  const hasSources = item.sources.length > 0;
  const previewSources = item.sources.slice(0, COLLAPSED_OUTLINE_LIMIT);
  const hiddenCount = Math.max(0, item.sources.length - previewSources.length);
  const citedSet = Array.isArray(item.citedIds) ? new Set(item.citedIds) : null;
  const usageKnown = item.sources.some((s) => typeof s.used === 'boolean') || citedSet !== null;

  const statusText = running
    ? 'Buscando en la web…'
    : item.status === 'canceled'
      ? 'Cancelada'
      : item.status === 'error'
        ? 'Error'
        : `${item.sources.length} fuente${item.sources.length === 1 ? '' : 's'}`;

  const openInBoard = () => {
    setStudioBoard({ open: true, view: 'searches', focusSearchId: item.id });
  };

  const showDetails = expanded || running || Boolean(item.error);

  return (
    <article className={`plan-card cc-w web-research-card st-${item.status}${expanded ? ' is-expanded' : ' is-compact'}`}>
      <header className="web-research-head">
        <span className="web-research-title-wrap">
          <Globe size={14} aria-hidden />
          <span className="plan-title">{searchNumber > 0 ? `Búsqueda #${searchNumber}` : 'Búsqueda web'}</span>
          <span className="web-research-provider faint">{PROVIDER_LABELS[item.provider] ?? 'Scaff'}</span>
          {!showDetails ? (
            <span className="web-research-info-tip faint" data-tip={WEB_RESEARCH_NOTICE} aria-label={WEB_RESEARCH_NOTICE} tabIndex={0}>
              <Info size={12} aria-hidden />
            </span>
          ) : null}
        </span>
        <span className="web-research-status">
          {running ? <LoaderCircle size={13} className="spin" aria-hidden /> : null}
          <span className="web-research-status-label num">{statusText}</span>
          {showDetails && !running && (item.cachedCount ?? 0) > 0 ? (
            <span className="web-research-badge num">{item.cachedCount} caché</span>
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
          {!running ? (
            <Button
              size="sm"
              variant="ghost"
              className="web-research-board-btn"
              aria-label="Abrir en Searches"
              onClick={openInBoard}
            >
              Abrir en Searches
            </Button>
          ) : null}
          {!running && hasSources ? (
            <Button
              size="sm"
              variant="ghost"
              className="web-research-fold-btn"
              aria-expanded={expanded}
              aria-label={expanded ? 'Ocultar búsqueda' : 'Desplegar búsqueda'}
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? <ChevronUp size={13} aria-hidden /> : <ChevronDown size={13} aria-hidden />}
            </Button>
          ) : null}
        </span>
      </header>

      {showDetails && item.queriesSent.length ? (
        <div className="web-research-queries" aria-label="Consultas enviadas">
          <span className="web-research-queries-label faint">Consultas:</span>
          {item.queriesSent.map((q, idx) => (
            <code key={idx} className="web-research-query">{q}</code>
          ))}
        </div>
      ) : null}

      {showDetails ? (
        <div className="web-research-notice" role="note">
          <Info size={13} aria-hidden />
          <span>{WEB_RESEARCH_NOTICE}</span>
        </div>
      ) : null}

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

      {hasSources && expanded ? (
        <div className="web-research-body">
          <div className="web-research-subtabs" role="tablist" aria-label="Vista de resultados">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'outline'}
              className={`web-subtab ${viewMode === 'outline' ? 'is-active' : ''}`}
              onClick={() => setViewMode('outline')}
            >
              Outline
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'extracts'}
              className={`web-subtab ${viewMode === 'extracts' ? 'is-active' : ''}`}
              onClick={() => setViewMode('extracts')}
            >
              Búsquedas
            </button>
          </div>

          {viewMode === 'outline' ? (
            <div className="web-research-outline-wrap">
              <ol className="web-research-outline" aria-label="Índice de fuentes">
                {previewSources.map((s) => {
                  const href = safeWebHref(s.url);
                  const isUsed = typeof s.used === 'boolean' ? s.used : Boolean(citedSet?.has(s.id));
                  return (
                    <li key={s.id} className={`web-outline-row ${usageKnown ? (isUsed ? 'is-used' : 'is-unused') : ''}`}>
                      <span className="web-outline-id num">[{s.id}]</span>
                      {href ? (
                        <a className="web-outline-link" href={href} target="_blank" rel="noopener noreferrer">
                          {s.title}
                        </a>
                      ) : (
                        <span className="web-outline-link">{s.title}</span>
                      )}
                      <span className="web-outline-domain faint">· {s.domain}</span>
                      {usageKnown ? (
                        <span className={`web-source-usage ${isUsed ? 'is-used' : 'is-unused'}`}>
                          {isUsed ? 'Citada' : 'No citada'}
                        </span>
                      ) : null}
                      <button
                        type="button"
                        className="web-outline-expand"
                        aria-label={`Ver extracto ${s.id}`}
                        onClick={() => {
                          setFocusedSourceId(s.id);
                          setViewMode('extracts');
                        }}
                      >
                        <ChevronDown size={12} aria-hidden />
                      </button>
                    </li>
                  );
                })}
              </ol>
              {hiddenCount > 0 ? (
                <button type="button" className="web-outline-more" onClick={openInBoard}>
                  +{hiddenCount} resultados · Abrir en Searches
                </button>
              ) : null}
            </div>
          ) : (
            <ol className="web-research-sources">
              {item.sources.map((s) => {
                const href = safeWebHref(s.url);
                const isUsed = typeof s.used === 'boolean' ? s.used : Boolean(citedSet?.has(s.id));
                return (
                  <li
                    key={s.id}
                    className={`web-source ${usageKnown ? (isUsed ? 'is-used' : 'is-unused') : ''}${focusedSourceId === s.id ? ' is-focused' : ''}`}
                  >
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
          )}
        </div>
      ) : null}
    </article>
  );
}
