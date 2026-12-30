import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, CircleAlert, CircleStop, ExternalLink, Globe, Info, LoaderCircle, TriangleAlert } from '../ui/icons';
import type { WebResearchFeedItem } from '../../engine/planFeedTypes';
import { WEB_RESEARCH_NOTICE, safeWebHref, stopWebResearchItem } from '../../engine/webResearch';
import { setStudioBoard, useStudioBoard } from '../../lib/studioBoard';
import { useStore } from '../../store/store';
import { Button } from '../ui/primitives';

const PROVIDER_LABELS: Record<WebResearchFeedItem['provider'], string> = {
  scaff: 'Scaff',
  freeserp: 'FreeSerp',
  'tavily-keyless': 'Tavily keyless',
};

/** Studio Board tab showing all web searches in the active session with clickable outline and cited/all filter. */
export function SearchesBoard() {
  const sessionId = useStore((s) => s.activeSessionId);
  const feed = useStore((s) => s.sessions[s.activeSessionId]?.feed ?? []);
  const { focusSearchId } = useStudioBoard();
  const [filter, setFilter] = useState<'all' | 'cited'>('all');
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});

  const searches = [...feed].filter((f): f is WebResearchFeedItem => f.type === 'web_research').reverse();
  const newestId = searches[0]?.id;
  const activeId = focusSearchId && searches.some((s) => s.id === focusSearchId) ? focusSearchId : newestId;
  const [openIds, setOpenIds] = useState<string[]>(() => (activeId ? [activeId] : []));
  const prevNewestRef = useRef<string | undefined>(newestId);

  useEffect(() => {
    if (!newestId) {
      prevNewestRef.current = undefined;
      setOpenIds([]);
      return;
    }
    if (newestId !== prevNewestRef.current) {
      prevNewestRef.current = newestId;
      // Each new search folds previous searches and opens the newest one.
      setOpenIds([newestId]);
    }
  }, [newestId]);

  useEffect(() => {
    if (!focusSearchId) return;
    setOpenIds((prev) => (prev.includes(focusSearchId) ? prev : [...prev, focusSearchId]));
    cardRefs.current[focusSearchId]?.scrollIntoView?.({ block: 'nearest' });
  }, [focusSearchId]);

  const toggleEntry = (id: string) => {
    setOpenIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  if (!searches.length) {
    return (
      <div className="searches-board is-empty">
        <div className="searches-empty">
          <Globe size={24} aria-hidden />
          <p className="searches-empty-title">Sin búsquedas en esta sesión</p>
          <p className="searches-empty-note faint">
            Activa el icono <Globe size={13} aria-hidden /> en el composer para investigar en la web y consultar aquí todas las fuentes.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="searches-board">
      <div className="searches-toolbar">
        <span className="searches-count faint num">
          {searches.length} búsqueda{searches.length === 1 ? '' : 's'}
        </span>
        <div className="searches-filter" role="group" aria-label="Filtrar fuentes">
          <button
            type="button"
            className={`searches-filter-btn${filter === 'all' ? ' is-active' : ''}`}
            aria-pressed={filter === 'all'}
            onClick={() => setFilter('all')}
          >
            Todas
          </button>
          <button
            type="button"
            className={`searches-filter-btn${filter === 'cited' ? ' is-active' : ''}`}
            aria-pressed={filter === 'cited'}
            onClick={() => setFilter('cited')}
          >
            Citadas
          </button>
        </div>
      </div>

      <nav className="searches-outline" aria-label="Índice de búsquedas">
        {searches.map((s, idx) => {
          const isFocused = s.id === activeId;
          const num = searches.length - idx;
          const label = s.queriesSent[0] || s.question;
          return (
            <button
              key={s.id}
              type="button"
              className={`searches-outline-item${isFocused ? ' is-active' : ''}`}
              onClick={() => {
                setStudioBoard({ focusSearchId: s.id });
                cardRefs.current[s.id]?.scrollIntoView?.({ block: 'nearest' });
              }}
            >
              <span className="searches-outline-query"><span className="faint num">#{num}</span> {label}</span>
              <span className="searches-outline-meta faint num">
                {PROVIDER_LABELS[s.provider] ?? 'Scaff'} · {s.status === 'running' ? '…' : `${s.sources.length}`}
              </span>
            </button>
          );
        })}
      </nav>

      <div className="searches-list">
        {searches.map((item, idx) => {
          const num = searches.length - idx;
          const running = item.status === 'running';
          const isOpen = running || openIds.includes(item.id);
          const citedSet = Array.isArray(item.citedIds) ? new Set(item.citedIds) : null;
          const usageKnown = item.sources.some((s) => typeof s.used === 'boolean') || citedSet !== null;
          const visibleSources = filter === 'cited'
            ? item.sources.filter((s) => (typeof s.used === 'boolean' ? s.used : Boolean(citedSet?.has(s.id))))
            : item.sources;

          return (
            <article
              key={item.id}
              ref={(el) => { cardRefs.current[item.id] = el; }}
              data-search-id={item.id}
              className={`searches-entry${item.id === activeId ? ' is-focused' : ''}${isOpen ? ' is-open' : ' is-folded'}`}
            >
              <header className="web-research-head">
                <button
                  type="button"
                  className="searches-entry-toggle"
                  aria-expanded={isOpen}
                  aria-label={isOpen ? `Plegar búsqueda ${item.question}` : `Desplegar búsqueda ${item.question}`}
                  onClick={() => toggleEntry(item.id)}
                >
                  <Globe size={14} aria-hidden />
                  <span className="plan-title"><span className="faint num">#{num}</span> {item.question}</span>
                  {isOpen ? <ChevronUp size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
                </button>
                <span className="web-research-status">
                  <span className="web-research-provider faint">{PROVIDER_LABELS[item.provider] ?? 'Scaff'}</span>
                  {running ? <LoaderCircle size={13} className="spin" aria-hidden /> : null}
                  <span className="web-research-status-label num">
                    {running
                      ? 'Buscando…'
                      : item.status === 'canceled'
                        ? 'Cancelada'
                        : item.status === 'error'
                          ? 'Error'
                          : `${item.sources.length} fuente${item.sources.length === 1 ? '' : 's'}`}
                  </span>
                  {isOpen && !running && item.elapsedMs != null && item.elapsedMs > 0 ? (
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

              {isOpen ? (
                <>
                  {item.queriesSent.length ? (
                    <div className="web-research-queries" aria-label="Consultas enviadas">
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

                  {visibleSources.length ? (
                    <ol className="web-research-sources">
                      {visibleSources.map((s) => {
                        const href = safeWebHref(s.url);
                        const isUsed = typeof s.used === 'boolean' ? s.used : Boolean(citedSet?.has(s.id));
                        return (
                          <li key={s.id} className={`web-source ${usageKnown ? (isUsed ? 'is-used' : 'is-unused') : ''}`}>
                            <div className="web-source-top">
                              <span className="web-source-id num">[{s.id}]</span>
                              {href ? (
                                <a className="web-source-link" href={href} target="_blank" rel="noopener noreferrer">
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
                  ) : item.sources.length && filter === 'cited' ? (
                    <p className="searches-none-cited faint">Ninguna fuente citada en esta búsqueda.</p>
                  ) : null}
                </>
              ) : null}
            </article>
          );
        })}
      </div>
    </div>
  );
}
