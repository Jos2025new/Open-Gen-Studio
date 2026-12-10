import { LayoutGrid, MessageSquare } from '../ui/icons';

export type StudioMobileTab = 'chat' | 'board';

/**
 * Top switcher shown on narrow viewports (<= 767px) when Studio's board is open,
 * letting the user view either Chat or Board at 100% width instead of crushing the Composer.
 */
export function StudioMobileTabs({
  tab,
  onChange,
}: {
  tab: StudioMobileTab;
  onChange: (next: StudioMobileTab) => void;
}) {
  return (
    <div className="studio-mobile-tabs" role="tablist" aria-label="Studio mobile view">
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'chat'}
        className={`studio-mobile-tab${tab === 'chat' ? ' is-active' : ''}`}
        data-studio-mobile-tab="chat"
        onClick={() => onChange('chat')}
      >
        <MessageSquare size={15} />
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
        <LayoutGrid size={15} />
        <span>Board</span>
      </button>
    </div>
  );
}
