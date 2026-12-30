import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Wallet, PanelLeftClose, PanelLeftOpen, Pin, PinOff, Plus, Settings, X } from '../ui/icons';
import { newSession, setUi, useStore } from '../../store/store';
import { formatUsd } from '../../lib/format';
import { useViewportTier } from '../../lib/breakpoints';
import { ProviderPool } from './ProviderPool';
import { SettingsDialog } from './SettingsDialog';
import { usePref } from '../ui/hooks';
import { SidebarNav } from './SidebarNav';
import { openHome } from './navModel';
import { setStudioHub } from '../../lib/studioHub';
import { remainingBudget } from '../../engine/budget';
import { formatSpendAmount } from '../../engine/spending';

const SIDEBAR_WIDTH_KEY = 'ogs:sidebar-width';
const SIDEBAR_DEFAULT_W = 260; // 16.25rem (+8% wider than previous 15rem / 240px)
const SIDEBAR_MIN_W = 216;
const SIDEBAR_MAX_W = 420;

function readSidebarWidth(): number {
  try {
    const raw = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= SIDEBAR_MIN_W && raw <= SIDEBAR_MAX_W) return raw;
  } catch { /* storage unavailable */ }
  return SIDEBAR_DEFAULT_W;
}

/** The house icon, shared by the sidebar's Home item and the top bar's Home button. */
export function HomeIcon({ size = 18 }: { size?: number }) {
  return <svg className="home-icon" style={{ width: `calc(${size}px * var(--text-scale, 1))`, height: `calc(${size}px * var(--text-scale, 1))` }} viewBox="0 0 24 24" fill="none" aria-hidden>
    <path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </svg>;
}

/** Home: opens the Home view (the three workspaces live under Spaces). */
function HomeButton({ home, compact, onNavigate }: { home: boolean; compact?: boolean; onNavigate?: () => void }) {
  return <button type="button" className={`side-btn ${home ? 'is-active' : ''}`} aria-label="Home" aria-current={home ? 'page' : undefined} data-tip="Home" data-tip-side={compact ? 'top' : 'right'} onClick={() => { openHome(); onNavigate?.(); }}>
    <HomeIcon size={compact ? 16 : 18} />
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
  const settingsOpen = useStore((s) => s.ui.settingsOpen);
  const tier = useViewportTier();
  const narrow = tier === 'mobile';
  const sidebarRef = useRef<HTMLElement>(null);
  const [wide, setWide] = usePref('ogs:sidebar-wide', false);
  const [sidebarWidth, setSidebarWidth] = useState<number>(readSidebarWidth);
  const [resizing, setResizing] = useState(false);
  const dragCleanupRef = useRef<(() => void) | null>(null);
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
  const isOverlayOpen = narrow && !folded;

  // --sidebar-w drives the layout (side panels are anchored to it), so both modes live on the root.
  useEffect(() => {
    document.documentElement.classList.toggle('sidebar-wide', narrow ? (!folded || peeking) : wide);
    document.documentElement.classList.toggle('sidebar-folded', folded);
    return () => {
      document.documentElement.classList.remove('sidebar-wide', 'sidebar-folded');
    };
  }, [wide, folded, narrow, peeking]);

  useEffect(() => {
    if (narrow) {
      document.documentElement.style.removeProperty('--sidebar-wide-w');
      return;
    }
    document.documentElement.style.setProperty('--sidebar-wide-w', `${sidebarWidth / 16}rem`);
    return () => {
      document.documentElement.style.removeProperty('--sidebar-wide-w');
    };
  }, [sidebarWidth, narrow]);

  useEffect(() => () => { dragCleanupRef.current?.(); }, []);

  const startResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragCleanupRef.current?.();
    const startX = e.clientX;
    const startW = sidebarWidth;
    let latest = startW;
    setResizing(true);
    const onMove = (ev: PointerEvent) => {
      latest = Math.round(Math.max(SIDEBAR_MIN_W, Math.min(SIDEBAR_MAX_W, startW + (ev.clientX - startX))));
      setSidebarWidth(latest);
    };
    const cleanup = () => {
      setResizing(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
    };
    const onUp = () => {
      try { localStorage.setItem(SIDEBAR_WIDTH_KEY, String(latest)); } catch { /* ignore */ }
      cleanup();
    };
    dragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const resetSidebarWidth = () => {
    setSidebarWidth(SIDEBAR_DEFAULT_W);
    try { localStorage.removeItem(SIDEBAR_WIDTH_KEY); } catch { /* ignore */ }
  };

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

  const closeOverlay = narrow ? () => setFolded(true) : peeking ? () => { window.clearTimeout(hideTimer.current); setPeek(false); } : undefined;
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
        onClick={() => setFolded(true)}
      />
    )}
    <nav ref={sidebarRef} className={`sidebar ${folded && !peeking ? 'is-folded' : ''} ${peeking ? 'is-peek' : ''} ${showWide ? 'is-wide' : ''} ${resizing ? 'is-resizing' : ''}`} aria-label="Main"
      onMouseEnter={peeking ? showPeek : undefined} onMouseLeave={peeking ? hidePeek : undefined}
      onBlur={peeking ? (e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) hidePeek(); } : undefined}>
      <div className="brand">
        {!(folded && !peeking) ? <span className="brand-mark" aria-hidden /> : null}
        <span className="brand-name">Open Gen Studio</span>
        <div className="brand-actions">
          {showWide && !narrow ? (
            <button
              type="button"
              className="side-brand-btn side-width-toggle"
              aria-label="Collapse panel to the left"
              data-tip="Collapse panel to the left"
              data-tip-side="right"
              onClick={() => setWide(false)}
            >
              <PanelLeftClose size={16} />
            </button>
          ) : null}
          <button
            type="button"
            className={`side-collapse ${folded && !peeking ? 'is-menu-lines' : ''}`}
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
            {folded && !peeking ? (
              <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true">
                <path d="M4 7h16" />
                <path d="M4 12h16" />
                <path d="M4 17h16" />
              </svg>
            ) : folded ? (
              <Pin size={15} />
            ) : (
              narrow ? <X size={18} strokeWidth={1.75} /> : <PinOff size={15} />
            )}
          </button>
        </div>
      </div>
      <div className="side-group side-top">
        {!showWide ? (
          <button
            type="button"
            className="side-btn side-width-toggle"
            aria-label="Expand panel to the right"
            data-tip="Expand panel to the right"
            data-tip-side="right"
            onClick={() => setWide(true)}
          >
            <PanelLeftOpen size={18} />
          </button>
        ) : null}
        {/* New session first among the actions: clean row in wide mode, icon in narrow mode. */}
        <button type="button" className="side-btn side-new" data-tip="New session" data-tip-side="right" aria-label="New session" onClick={() => { setStudioHub(false); newSession(); closeOverlay?.(); }}>
          <Plus size={16} strokeWidth={1.8} />
          <span className="side-label wide-only">New session</span>
        </button>
      </div>
      <div className="side-scroll"><SidebarNav wide={showWide} mobile={narrow} onNavigate={closeOverlay} /></div>
      <div className="side-group side-footer">
        {showWide ? <ProviderPool wide /> : null}
        <HomeButton home={home && homeTab !== 'gallery'} compact={showWide} onNavigate={closeOverlay} />
        <button
          type="button"
          className={`side-btn ${panel === 'spending' ? 'is-open' : ''}`}
          data-tip={`Spending — ${formatSpendAmount(spent, { unknown: hasUnknownSpend })}${hasUnknownSpend && spent === 0 ? '' : ' spent'}${remaining == null ? '' : remaining < 0 ? ', over the limit' : `, ${formatUsd(remaining)} left`}`}
          data-tip-side={showWide ? 'top' : 'right'}
          aria-label="Spending"
          aria-expanded={panel === 'spending'}
          onClick={() => togglePanel('spending')}
        >
          <Wallet size={showWide ? 16 : 18} strokeWidth={1.7} />
          <span className="side-label">Spending</span>
          {remaining != null && remaining < 0 ? <span className="side-badge is-warn" aria-label="Over the limit">!</span> : null}
        </button>
        {!showWide ? <ProviderPool wide={false} /> : null}
        <button
          type="button"
          className={`side-btn side-settings ${settingsOpen ? 'is-open' : ''}`}
          data-tip="Settings"
          data-tip-side={showWide ? 'top' : 'right'}
          aria-label="Settings"
          aria-expanded={settingsOpen}
          onClick={() => {
            closeOverlay?.();
            setUi((u) => ({ settingsOpen: !u.settingsOpen }));
          }}
        >
          <Settings size={showWide ? 16 : 18} strokeWidth={1.7} />
          <span className="side-label">Settings</span>
        </button>
        <SettingsDialog open={settingsOpen} onClose={() => setUi({ settingsOpen: false })} />
      </div>
      {showWide && !narrow ? (
        <div
          className="sidebar-resize-handle"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar width"
          title="Drag to resize · Double-click to reset"
          onPointerDown={startResize}
          onDoubleClick={resetSidebarWidth}
        />
      ) : null}
    </nav>
    </>
  );
}
