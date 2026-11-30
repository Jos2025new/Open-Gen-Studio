import { useMemo, useState, type RefObject } from 'react';
import {
  Archive, ArchiveRestore, ArrowUpFromLine, ChartNoAxesColumn, ChevronRight, Eye, EyeOff,
  History, Loader, Maximize, Pencil, Pin, PinOff, Trash, Wrench,
} from '../ui/icons';
import type { RemoteProviderId } from '../../engine/types';
import { deleteSession } from '../../engine/actions';
import { formatSpendAmount, summarizeSpend } from '../../engine/spending';
import { setSessionsArchived } from '../../store/sessionArchive';
import { togglePinSession, useStore } from '../../store/store';
import { setUserHidden } from '../../store/userHidden';
import { Popover, PopoverHeader } from '../ui/Popover';
import { MenuConfirm, MenuItem } from '../ui/PanelControls';
import { ConnectedProviders } from './ConnectedProviders';
import { ExternalCliLink } from './ExternalCliControl';
import { GenerationsPanel } from './GenerationsPanel';
import { RunningNote } from './SessionRow';
import { SessionInfoContent } from './SessionTools';
import { setLeftSlot } from './topbarSlot';
import { cycleDesignerToolbarPlace, toolbarPlaceLabel, useDesignerToolbarPlace } from '../designer/ToolPalette';
import { cycleZoomControlPlace, useZoomControlPlace, zoomPlaceLabel } from '../designer/ZoomPill';

/** Three horizontal lines (☰) for the far-right control center trigger. */
function MenuLinesIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M4 7h16" />
      <path d="M4 12h16" />
      <path d="M4 17h16" />
    </svg>
  );
}

export type RightSubPanel = 'connected' | 'spending' | 'generations' | null;

interface TopBarRightMenuProps {
  open: boolean;
  subPanel: RightSubPanel;
  onToggle: () => void;
  onClose: () => void;
  onOpenSub: (panel: Exclude<RightSubPanel, null>) => void;
  anchorRef: RefObject<HTMLButtonElement | null>;
  home: boolean;
  hasSession: boolean;
  onRename: () => void;
  link: { on: boolean; title: string };
  connectedCount: number;
  shownProviders: RemoteProviderId[];
  onAddProvider: (p: RemoteProviderId) => void;
}

/**
 * Compact far-right [⋮] menu containing:
 * - Connected status (+ Sandbox CLI link)
 * - Session info & spending (with live session spend)
 * - Generations (with live running count)
 * - Import from Chat (via slot) + Session actions (Rename, Pin, Archive, Hide, Delete)
 * Sub-panels open cleanly anchored to [⋮] with zero duplicate headers.
 */
export function TopBarRightMenu({
  open, subPanel, onToggle, onClose, onOpenSub, anchorRef, home, hasSession, onRename,
  link, connectedCount, shownProviders, onAddProvider,
}: TopBarRightMenuProps) {
  const session = useStore((s) => s.sessions[s.activeSessionId]);
  const sessionId = useStore((s) => s.activeSessionId);
  const workspace = useStore((s) => s.ui.workspace);
  const spendLog = useStore((s) => s.spendLog);
  const generations = useStore((s) => s.generations);
  const [confirming, setConfirming] = useState(false);
  const toolbarPlace = useDesignerToolbarPlace();
  const zoomPlace = useZoomControlPlace();

  const visibleDocs = session ? session.docs.filter((d) => d.view !== 'studio' && d.library?.view !== 'studio') : [];
  const hasDoc = visibleDocs.length > 0;

  const runningCount = useMemo(
    () => Object.values(generations).filter((g) => g.status === 'queued' || g.status === 'running').length,
    [generations],
  );
  const totalGens = useMemo(
    () => Object.values(generations).filter((g) => g.sessionId === sessionId).length,
    [generations, sessionId],
  );
  const spend = useMemo(
    () => summarizeSpend(spendLog.filter((e) => e.sessionId === sessionId), 0),
    [spendLog, sessionId],
  );
  const spendLabel = spend.total > 0 || spend.unknownCount > 0
    ? formatSpendAmount(spend.total, { unknown: spend.unknownCount > 0 })
    : '$0.00';

  const connLabel = !link.on
    ? 'Offline'
    : connectedCount > 0
      ? `Connected · ${connectedCount}`
      : 'Local';

  const closeAll = () => {
    setConfirming(false);
    onClose();
  };

  const backToMenu = () => {
    setConfirming(false);
    window.dispatchEvent(new Event('ogs:open-topbar-menu'));
  };

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        className={`icon-btn icon-btn-sm topbar-more-btn ${open || subPanel ? 'is-active' : ''}`}
        aria-label="Control center"
        aria-haspopup="menu"
        aria-expanded={open || Boolean(subPanel)}
        title={`${link.title}${runningCount > 0 ? ` · ${runningCount} running` : ''}`}
        onClick={() => {
          setConfirming(false);
          const ev = new CustomEvent('ogs:designer-export-close', { cancelable: true });
          window.dispatchEvent(ev);
          if (ev.defaultPrevented) return;
          onToggle();
        }}
      >
        <MenuLinesIcon size={16} />
        <span
          className={`topbar-more-dot ${runningCount > 0 ? 'is-busy' : link.on ? 'is-on' : 'is-off'}`}
          aria-hidden="true"
        />
      </button>

      <Popover
        open={open}
        anchor={anchorRef}
        onClose={closeAll}
        width={268}
        className="pc-menu-pop topbar-touch-menu-pop"
        label="Control center"
      >
        <div className="pc-menu topbar-touch-menu" role="menu">
          {!home && session && confirming ? (
            <MenuConfirm
              text={`Delete “${session.title}” with its conversation, nodes, designs and assets?`}
              extra={<RunningNote ids={[session.id]} />}
              action="Delete"
              onCancel={() => setConfirming(false)}
              onConfirm={() => { closeAll(); deleteSession(session.id); }}
            />
          ) : (
            <>
              {!home && workspace === 'designer' && hasDoc && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    className="pc-menu-item topbar-menu-status topbar-menu-export"
                    onClick={() => {
                      closeAll();
                      window.dispatchEvent(new Event('ogs:designer-export'));
                    }}
                  >
                    <ArrowUpFromLine size={15} aria-hidden="true" />
                    <span>Export…</span>
                    <ChevronRight size={14} className="topbar-menu-chev" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="pc-menu-item topbar-menu-status"
                    onClick={() => { cycleDesignerToolbarPlace(); }}
                  >
                    <Wrench size={15} aria-hidden="true" />
                    <span>Toolbar position</span>
                    <span className="topbar-menu-meta">{toolbarPlaceLabel(toolbarPlace)}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="pc-menu-item topbar-menu-status"
                    onClick={() => { cycleZoomControlPlace(); }}
                  >
                    <Maximize size={15} aria-hidden="true" />
                    <span>Zoom control</span>
                    <span className="topbar-menu-meta">{zoomPlaceLabel(zoomPlace)}</span>
                  </button>
                  <hr className="pc-menu-sep" />
                </>
              )}

              <button
                type="button"
                role="menuitem"
                className="pc-menu-item topbar-menu-status"
                onClick={() => onOpenSub('connected')}
              >
                <span className={`pool-dot ${link.on ? 'is-on' : ''}`} aria-hidden="true" />
                <span>{connLabel}</span>
                <ChevronRight size={14} className="topbar-menu-chev" aria-hidden="true" />
              </button>

              {!home && hasSession && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    className="pc-menu-item topbar-menu-status"
                    onClick={() => onOpenSub('spending')}
                  >
                    <ChartNoAxesColumn size={15} aria-hidden="true" />
                    <span>Session info &amp; spending</span>
                    <span className="topbar-menu-meta num">{spendLabel}</span>
                    <ChevronRight size={14} className="topbar-menu-chev" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    className="pc-menu-item topbar-menu-status"
                    onClick={() => onOpenSub('generations')}
                  >
                    {runningCount > 0
                      ? <Loader size={15} className="spin" aria-hidden="true" />
                      : <History size={15} aria-hidden="true" />}
                    <span>Generations</span>
                    {runningCount > 0
                      ? <span className="pc-menu-badge is-accent num">{runningCount} running</span>
                      : totalGens > 0
                        ? <span className="topbar-menu-meta num">{totalGens}</span>
                        : null}
                    <ChevronRight size={14} className="topbar-menu-chev" aria-hidden="true" />
                  </button>
                </>
              )}

              {!home && session && (
                <>
                  <hr className="pc-menu-sep" />
                  <div className="topbar-menu-imports" ref={setLeftSlot} />
                  <MenuItem icon={Pencil} onClick={() => { closeAll(); onRename(); }}>Rename</MenuItem>
                  <MenuItem icon={session.pinned ? PinOff : Pin} onClick={() => { closeAll(); togglePinSession(session.id); }}>
                    {session.pinned ? 'Unpin' : 'Pin'}
                  </MenuItem>
                  <hr className="pc-menu-sep" />
                  <MenuItem icon={session.archived ? ArchiveRestore : Archive} onClick={() => { closeAll(); setSessionsArchived([session.id], !session.archived); }}>
                    {session.archived ? 'Restore session' : 'Archive session'}
                  </MenuItem>
                  <MenuItem icon={session.userHidden ? Eye : EyeOff} onClick={() => { closeAll(); setUserHidden('session', [session.id], !session.userHidden); }}>
                    {session.userHidden ? 'Unhide' : 'Hide'}
                  </MenuItem>
                  <hr className="pc-menu-sep" />
                  <MenuItem icon={Trash} tone="danger" onClick={() => setConfirming(true)}>Delete</MenuItem>
                </>
              )}
            </>
          )}
        </div>
      </Popover>

      <Popover
        open={subPanel === 'connected'}
        anchor={anchorRef}
        onClose={closeAll}
        width={shownProviders.length ? 340 : 240}
        label="Connected providers"
        className="provider-connections-popover"
      >
        <PopoverHeader title="Connection" onBack={backToMenu} backSide="right" backLabel="Back to Control center" />
        <div className="hub-connected-body">
          <ConnectedProviders providers={shownProviders} onAdd={onAddProvider} />
          {import.meta.env.VITE_OGS_SANDBOX === '1' && <ExternalCliLink />}
        </div>
      </Popover>

      <Popover
        open={subPanel === 'spending'}
        anchor={anchorRef}
        onClose={closeAll}
        width={320}
        className="session-info-pop"
        label="Session info"
      >
        <PopoverHeader title="Session info & spending" onBack={backToMenu} backSide="right" backLabel="Back to Control center" />
        <SessionInfoContent onClose={closeAll} onGenerations={() => onOpenSub('generations')} />
      </Popover>

      <Popover
        open={subPanel === 'generations'}
        anchor={anchorRef}
        onClose={closeAll}
        width={440}
        label="Generations"
        className="generations-popover"
      >
        <PopoverHeader title="Generations" onBack={backToMenu} backSide="right" backLabel="Back to Control center" />
        <GenerationsPanel onClose={closeAll} />
      </Popover>
    </>
  );
}
