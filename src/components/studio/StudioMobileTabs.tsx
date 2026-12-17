import { MessageSquare, PanelRight } from '../ui/icons';

export type StudioMobileTab = 'chat' | 'board';

/**
 * Bottom 2-tab switcher shown on narrow viewports (<= 767px) inside Studio,
 * letting the user switch between Chat and Board at 100% width with a live running badge.
 */
export function StudioMobileTabs({
  tab,
  running = 0,
  onChange,
}: {
  tab: StudioMobileTab;
  running?: number;
  onChange: (next: StudioMobileTab) => void;
}) {
  return (
    <nav className="studio-mobile-tabs" aria-label="Studio mobile view">
      <div className="studio-mobile-pill" role="tablist" aria-label="Studio mobile view">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'chat'}
          className={`studio-mobile-tab${tab === 'chat' ? ' is-active' : ''}`}
          data-studio-mobile-tab="chat"
          onClick={() => onChange('chat')}
        >
          <MessageSquare size={15} strokeWidth={1.7} />
          <span>Chat</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'board'}
          className={`studio-mobile-tab${tab === 'board' ? ' is-active' : ''}`}
          data-studio-mobile-tab="board"
          onClick={() => onChange('board')}
        >
          <PanelRight size={15} strokeWidth={1.7} />
          <span>Board</span>
          {running > 0 ? <span className="studio-mobile-badge num" aria-label={`${running} running`}>{running}</span> : null}
        </button>
      </div>
    </nav>
  );
}
