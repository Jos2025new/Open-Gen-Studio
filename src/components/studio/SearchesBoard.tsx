import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, ChevronUp, CircleAlert, CircleStop, ExternalLink, Globe, Info, LoaderCircle, TriangleAlert } from '../ui/icons';
import type { WebResearchFeedItem } from '../../engine/planFeedTypes';
import { WEB_PROVIDER_LABELS } from '../../engine/webResearchTypes';
import {
  WEB_RESEARCH_NOTICE,
  formatWebProvidersLabel,
  safeWebHref,
  stopWebResearchItem,
} from '../../engine/webResearch';
import { setStudioBoard, useStudioBoard } from '../../lib/studioBoard';
import { useStore } from '../../store/store';
import { Button } from '../ui/primitives';

/** Studio Board tab with two clean views: grouped Searches (by question) and hierarchical Outline diagram. */
export function SearchesBoard() {
  const sessionId = useStore((s) => s.activeSessionId);
  const feed = useStore((s) => s.sessions[s.activeSessionId]?.feed ?? []);
  const { focusSearchId } = useStudioBoard();
  const [view, setView] = useState<'searches' | 'outline'>('searches');
  const [filter, setFilter] = useState<'all' | 'cited'>('all');
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});

  const searches = [...feed].filter((f): f is WebResearchFeedItem => f.type === 'web_research').reverse();
  const newestId = searches[0]?.id;
  const activeId = focusSearchId && searches.some((s) => s.id === focusSearchId) ? focusSearchId : newestId;
  const [openIds, setOpenIds] = useState<string[]>(() => (activeId ? [activeId] : []));
  const [foldedOutlineIds, setFoldedOutlineIds] = useState<string[]>([]);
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

  const toggleOutlineBranch = (id: string) => {
    setFoldedOutlineIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const jumpToSearch = (id: string) => {
    setStudioBoard({ focusSearchId: id });
    setView('searches');
    setOpenIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    requestAnimationFrame(() => {
      cardRefs.current[id]?.scrollIntoView?.({ block: 'nearest' });
    });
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
        <div className="searches-view-tabs" role="tablist" aria-label="Vista de búsquedas">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'searches'}
            className={`searches-view-tab${view === 'searches' ? ' is-active' : ''}`}
            onClick={() => setView('searches')}
          >
            Searches
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'outline'}
            className={`searches-view-tab${view === 'outline' ? ' is-active' : ''}`}
            onClick={() => setView('outline')}
          >
            Outline
          </button>
        </div>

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

      {view === 'outline' ? (
        <nav className="searches-diagram" aria-label="Esquema de búsquedas">
          {searches.map((s, idx) => {
            const num = searches.length - idx;
            const isFocused = s.id === activeId;
            const citedSet = Array.isArray(s.citedIds) ? new Set(s.citedIds) : null;
            const usageKnown = s.sources.some((src) => typeof src.used === 'boolean') || citedSet !== null;
            const visibleSources = filter === 'cited'
              ? s.sources.filter((src) => (typeof src.used === 'boolean' ? src.used : Boolean(citedSet?.has(src.id))))
              : s.sources;

            const isBranchOpen = !foldedOutlineIds.includes(s.id);

            return (
              <section key={s.id} className={`searches-tree-group${isFocused ? ' is-active' : ''}${isBranchOpen ? ' is-open' : ' is-folded'}`}>
                <div className="searches-tree-head">
                  <button
                    type="button"
                    className="searches-tree-fold"
                    aria-expanded={isBranchOpen}
                    aria-label={isBranchOpen ? `Plegar esquema ${s.question}` : `Desplegar esquema ${s.question}`}
                    onClick={() => toggleOutlineBranch(s.id)}
                  >
                    {isBranchOpen ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />}
                  </button>
                  <button
                    type="button"
                    className={`searches-tree-node${isFocused ? ' is-active' : ''}`}
                    onClick={() => jumpToSearch(s.id)}
                  >
                    <span className="searches-tree-dot" aria-hidden />
                    <span className="searches-tree-question">
                      <span className="faint num">#{num}</span> {s.question}
                    </span>
                    <span className="searches-outline-meta faint num">
                      {formatWebProvidersLabel(s.provider, s.providers, s.sources)} · {s.status === 'running' ? '…' : visibleSources.length}
                    </span>
                  </button>
                </div>

                {isBranchOpen ? (
                  <ul className="searches-tree-children">
                    {s.status === 'running' ? (
                      <li className="searches-tree-leaf faint">Buscando…</li>
                    ) : visibleSources.length ? (
                      visibleSources.map((src) => {
                        const href = safeWebHref(src.url);
                        const isUsed = typeof src.used === 'boolean' ? src.used : Boolean(citedSet?.has(src.id));
                        return (
                          <li key={src.id} className={`searches-tree-leaf${usageKnown && !isUsed ? ' is-unused' : ''}`}>
                            <span className="searches-tree-id num">[{src.id}]</span>
                            {href ? (
                              <a className="searches-tree-link" href={href} target="_blank" rel="noopener noreferrer">
                                {src.title}
                              </a>
                            ) : (
                              <span className="searches-tree-link">{src.title}</span>
                            )}
                            <span className="searches-tree-domain faint">{src.domain}</span>
                            {usageKnown && isUsed ? <span className="searches-tree-cited">Citada</span> : null}
                          </li>
                        );
                      })
                    ) : (
                      <li className="searches-tree-leaf faint">
                        {filter === 'cited' && s.sources.length ? 'Ninguna fuente citada' : 'Sin resultados'}
                      </li>
                    )}
                  </ul>
                ) : null}
              </section>
            );
          })}
        </nav>
      ) : (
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
              <header className="searches-entry-head">
                <button
                  type="button"
                  className="searches-entry-toggle"
                  aria-expanded={isOpen}
                  aria-label={isOpen ? `Plegar búsqueda ${item.question}` : `Desplegar búsqueda ${item.question}`}
                  onClick={() => toggleEntry(item.id)}
                >
                  <span className="searches-entry-main">
                    <Globe size={14} className="searches-entry-icon" aria-hidden />
                    <span className="searches-entry-text">
                      <span className="searches-entry-title">
                        <span className="faint num">#{num}</span> {item.question}
                      </span>
                      <span className="searches-entry-meta faint num">
                        <span>{formatWebProvidersLabel(item.provider, item.providers, item.sources)}</span>
                        <span>·</span>
                        {running ? <LoaderCircle size={12} className="spin" aria-hidden /> : null}
                        <span>
                          {running
                            ? 'Buscando…'
                            : item.status === 'canceled'
                              ? 'Cancelada'
                              : item.status === 'error'
                                ? 'Error'
                                : `${item.sources.length} fuente${item.sources.length === 1 ? '' : 's'}`}
                        </span>
                        {isOpen && !running && item.elapsedMs != null && item.elapsedMs > 0 ? (
                          <>
                            <span>·</span>
                            <span>{item.elapsedMs} ms</span>
                          </>
                        ) : null}
                      </span>
                    </span>
                  </span>
                  <span className="searches-entry-chevron" aria-hidden>
                    {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </span>
                </button>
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
                              {s.provider ? <span>· {WEB_PROVIDER_LABELS[s.provider]}</span> : null}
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
      )}
    </div>
  );
}
