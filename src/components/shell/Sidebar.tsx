import { useEffect, useRef, useState } from 'react';
import { FolderClock, Wallet, PanelLeftClose, PanelLeftOpen, PanelTopClose, PanelTopOpen, Plus, Settings, X } from '../ui/icons';
import { newSession, setUi, useStore } from '../../store/store';
import { formatUsd } from '../../lib/format';
import { notifyOverlayOpen, onOtherOverlayOpen, useViewportTier } from '../../lib/breakpoints';
import { ProviderPool } from './ProviderPool';
import { SettingsPanel } from './SettingsPanel';
import { Popover } from '../ui/Popover';
import { usePref } from '../ui/hooks';
import { SidebarNav } from './SidebarNav';
import { openHome, openStudioHub } from './navModel';
import { useStudioHub } from '../../lib/studioHub';
import { remainingBudget } from '../../engine/budget';
import { formatSpendAmount } from '../../engine/spending';

/** The house icon, shared by the sidebar's Home item and the top bar's Home button. */
export function HomeIcon({ size = 18 }: { size?: number }) {
  return <svg className="home-icon" style={{ width: `calc(${size}px * var(--text-scale, 1))`, height: `calc(${size}px * var(--text-scale, 1))` }} viewBox="0 0 24 24" fill="none" aria-hidden>
    <path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </svg>;
}

/** Home: opens the Home view (the three workspaces live under Spaces). */
function HomeButton({ home, onNavigate }: { home: boolean; onNavigate?: () => void }) {
  return <button type="button" className={`side-btn ${home ? 'is-active' : ''}`} aria-label="Home" aria-current={home ? 'page' : undefined} data-tip="Home" data-tip-side="right" onClick={() => { openHome(); onNavigate?.(); }}>
    <HomeIcon />
    <span className="side-label">Home</span>
  </button>;
}

export function Sidebar() {
  const workspace = useStore((s) => s.ui.workspace);
  const panel = useStore((s) => s.ui.panel);
  const remaining = useStore((s) => remainingBudget(s));
  const spent = useStore((s) => s.spentUsd);
  const hasUnknownSpend = useStore((s) => s.spendLog.some((e) => e.unknownPrice));
  const home = useStore((s) => !!s.ui.home);
  const homeTab = useStore((s) => s.ui.homeTab ?? 'home');
  const space = useStore((s) => s.ui.space);
  const omni = useStore((s) => !!s.ui.omni);
  const studioHubOpen = useStudioHub();
  const settingsOpen = useStore((s) => s.ui.settingsOpen);
  const settingsRef = useRef<HTMLButtonElement>(null);
  const tier = useViewportTier();
  const narrow = tier === 'mobile';
  const isTablet = tier === 'tablet';
  const sidebarRef = useRef<HTMLElement>(null);
  const [savedWide, setSavedWide] = usePref('ogs:sidebar-wide', false);
  const [tabletWide, setTabletWide] = useState(false);
  const wide = isTablet ? tabletWide : savedWide;
  const setWide = (v: boolean) => (isTablet ? setTabletWide(v) : setSavedWide(v));
  const [savedFolded, setSavedFolded] = usePref('ogs:sidebar-folded', false);
  const [mobileFolded, setMobileFolded] = useState(true);
  const folded = narrow ? mobileFolded : savedFolded;
  const setFolded = (value: boolean) => narrow ? setMobileFolded(value) : setSavedFolded(value);
  // Folded, the bar peeks: hovering or focusing its icon shows it floating over the workspace, in
  // the chosen width, without moving anything; leaving hides it after a short pause; clicking the icon pins it.
  const [peek, setPeek] = useState(false);
  const hideTimer = useRef<number | undefined>(undefined);
  const showPeek = () => { if (narrow) return; window.clearTimeout(hideTimer.current); if (folded) setPeek(true); };
  const hidePeek = () => {
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      // A flyout opened from the bar (Create, Tools) keeps it out until it closes.
      if (sidebarRef.current?.querySelector('[aria-haspopup][aria-expanded="true"]')) return hidePeek();
      setPeek(false);
    }, 280);
  };
  useEffect(() => { if (!folded) setPeek(false); }, [folded]);
  useEffect(() => () => window.clearTimeout(hideTimer.current), []);
  const peeking = folded && peek;

  const showWide = narrow ? (!folded || peeking) : (wide && (!folded || peeking));
  const isOverlayOpen = (narrow && !folded) || (isTablet && tabletWide && !folded);

  // Notify tablet inspector when sidebar opens in overlay so they stay mutually exclusive.
  useEffect(() => {
    if (isOverlayOpen) notifyOverlayOpen('sidebar');
  }, [isOverlayOpen]);

  // Close tablet overlay sidebar if inspector opens.
  useEffect(() => {
    if (!isTablet) return;
    return onOtherOverlayOpen('sidebar', () => setTabletWide(false));
  }, [isTablet]);

  // --sidebar-w drives the layout (side panels are anchored to it), so both modes live on the root.
  useEffect(() => {
    // In tablet mode, expanded sidebar floats in overlay without shifting --sidebar-w.
    document.documentElement.classList.toggle('sidebar-wide', narrow ? (!folded || peeking) : (!isTablet && wide));
    document.documentElement.classList.toggle('sidebar-folded', folded);
    return () => {
      document.documentElement.classList.remove('sidebar-wide', 'sidebar-folded');
    };
  }, [wide, folded, narrow, peeking, isTablet]);

  useEffect(() => {
    const sidebar = sidebarRef.current;
    const composer = document.querySelector('.composer');
    if (!sidebar || !composer) return;
    const alignBudget = () => {
      const add = composer.querySelector('.composer-add svg');
      const footer = sidebar.querySelector<HTMLElement>('.side-footer');
      const budget = footer?.querySelector('[aria-label="Provider pool"] .provider-key-mark, .pool-title');
      if (!add || !footer || !budget) return;
      const a = add.getBoundingClientRect(), b = budget.getBoundingClientRect();
      const current = parseFloat(getComputedStyle(footer).marginBottom) || 0;
      const margin = Math.max(0, current + b.top + b.height / 2 - a.top - a.height / 2);
      footer.style.marginBottom = `${margin}px`;
    };
    const observer = new ResizeObserver(alignBudget);
    observer.observe(composer);
    observer.observe(sidebar);
    const footer = sidebar.querySelector('.side-footer');
    if (footer) observer.observe(footer);
    window.addEventListener('resize', alignBudget);
    alignBudget();
    return () => { observer.disconnect(); window.removeEventListener('resize', alignBudget); };
  }, [workspace, wide, folded, home]);

  const closeOverlay = narrow ? () => setFolded(true) : isTablet ? () => setTabletWide(false) : undefined;
  const togglePanel = (p: 'gallery' | 'sessions' | 'spending') => {
    setUi((u) => ({ panel: u.panel === p ? null : p }));
    closeOverlay?.();
  };

  return (
    <>
    {isOverlayOpen && (
      <div
        className="sidebar-backdrop"
        aria-hidden="true"
        onClick={() => { if (narrow) setFolded(true); else setTabletWide(false); }}
      />
    )}
    <nav ref={sidebarRef} className={`sidebar ${folded && !peeking ? 'is-folded' : ''} ${peeking ? 'is-peek' : ''} ${showWide ? 'is-wide' : ''} ${isTablet && tabletWide && !folded ? 'is-tablet-overlay' : ''}`} aria-label="Main"
      onMouseEnter={peeking ? showPeek : undefined} onMouseLeave={peeking ? hidePeek : undefined}
      onBlur={peeking ? (e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) hidePeek(); } : undefined}>
      <div className="brand">
        <span className="brand-mark" aria-hidden />
        <span className="brand-name">Open Gen Studio</span>
        <button
          type="button"
          className="side-collapse"
          aria-label={narrow ? (folded ? 'Open menu' : 'Close menu') : (folded ? 'Pin panel' : 'Collapse panel upward')}
          aria-expanded={!folded}
          data-tip={narrow ? undefined : (folded ? 'Pin panel' : 'Collapse panel upward')}
          data-tip-side="right"
          onMouseEnter={!narrow && folded ? showPeek : undefined}
          onFocus={!narrow && folded ? showPeek : undefined}
          onClick={(e) => {
            if (narrow) e.currentTarget.blur();
            if (!folded) setUi({ panel: null });
            setPeek(false);
            setFolded(!folded);
          }}
        >
          {folded
            ? (narrow ? (
              <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect width="18" height="18" x="3" y="3" rx="2" />
                <path d="M9 3v18" />
              </svg>
            ) : <PanelTopOpen size={15} />)
            : (narrow ? <X size={18} strokeWidth={1.75} /> : <PanelTopClose size={15} />)}
        </button>
      </div>
      <div className="side-group">
        {/* Expand or collapse the bar sits above New session, at the top of the bar. */}
        <button
          type="button"
          className="side-btn side-width-toggle"
          aria-label={wide ? 'Collapse panel to the left' : 'Expand panel to the right'}
          data-tip={wide ? 'Collapse panel to the left' : 'Expand panel to the right'}
          data-tip-side="right"
          onClick={() => setWide(!wide)}
        >
          {wide ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
          <span className="side-label wide-only">Collapse panel</span>
        </button>
        {/* New session first among the actions, and accented: the quickest thing to find. */}
        <button type="button" className="side-btn side-new" data-tip="New session" data-tip-side="right" aria-label="New session" onClick={() => { newSession(); closeOverlay?.(); }}>
          <Plus size={18} strokeWidth={2} />
          <span className="side-label wide-only">New session</span>
        </button>
      </div>
      <div className="side-scroll"><SidebarNav wide={showWide} mobile={narrow} onNavigate={closeOverlay} /></div>
      <div className="side-group side-footer">
        <HomeButton home={home && homeTab !== 'gallery'} onNavigate={closeOverlay} />
        {!showWide && (() => {
          const sessionsActive = !home && !space && !omni && workspace === 'chat' && studioHubOpen;
          return (
            <button
              type="button"
              className={`side-btn ${sessionsActive ? 'is-active' : ''}`}
              data-tip="Sessions"
              data-tip-side="right"
              aria-label="Sessions"
              aria-current={sessionsActive ? 'page' : undefined}
              onClick={() => { openStudioHub(); closeOverlay?.(); }}
            >
              <FolderClock size={18} strokeWidth={1.7} />
              <span className="side-label">Sessions</span>
            </button>
          );
        })()}
        <button
          type="button"
          className={`side-btn ${panel === 'spending' ? 'is-open' : ''}`}
          data-tip={`Spending — ${formatSpendAmount(spent, { unknown: hasUnknownSpend })}${hasUnknownSpend && spent === 0 ? '' : ' spent'}${remaining == null ? '' : remaining < 0 ? ', over the limit' : `, ${formatUsd(remaining)} left`}`}
          data-tip-side="right"
          aria-label="Spending"
          aria-expanded={panel === 'spending'}
          onClick={() => togglePanel('spending')}
        >
          <Wallet size={18} strokeWidth={1.7} />
          <span className="side-label">Spending</span>
          {remaining != null && remaining < 0 ? <span className="side-badge is-warn" aria-label="Over the limit">!</span> : null}
        </button>
        <ProviderPool wide={showWide} />
        <button
          ref={settingsRef}
          type="button"
          className={`side-btn side-settings ${settingsOpen ? 'is-open' : ''}`}
          data-tip="Settings"
          data-tip-side="right"
          aria-label="Settings"
          aria-expanded={settingsOpen}
          onClick={() => setUi((u) => ({ settingsOpen: !u.settingsOpen }))}
        >
          <Settings size={18} strokeWidth={1.7} />
          <span className="side-label">Settings</span>
        </button>
        <Popover
          open={settingsOpen}
          anchor={settingsRef}
          onClose={() => setUi({ settingsOpen: false })}
          placement="right-end"
          width={520}
          label="Settings"
          className="pop-scroll settings-popover"
        >
          <SettingsPanel />
        </Popover>
      </div>
    </nav>
    </>
  );
}
