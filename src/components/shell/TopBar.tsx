import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, MessageSquare, PenTool, Workflow, type LucideIcon } from '../ui/icons';
import { renameSession, setUi, useStore, type UiState } from '../../store/store';
import { usePopover } from '../ui/Popover';
import { SessionSwitcher } from './SessionSwitcher';
import { SpaceTabsButton, useTrackActiveSpace } from './SpaceTabsButton';
import { REMOTE_PROVIDERS } from '../../engine/providers/registry';
import { getHostAccountHealth, subscribeHostAccountHealth } from '../../engine/providers/hostAccount';
import type { RemoteProviderId, Workspace } from '../../engine/types';
import { StudioReopen } from '../studio/StudioReopen';
import { getLeftSlot, subscribeLeftSlot } from './topbarSlot';
import { saveStatus } from '../../store/saveStatus';
import { useViewportTier } from '../../lib/breakpoints';
import { TopBarRightMenu, type RightSubPanel } from './TopBarHub';

const WORKSPACES: Array<{ id: Workspace; label: string; icon: LucideIcon; hint: string }> = [
  { id: 'chat', label: 'Chat', icon: MessageSquare, hint: 'Conversation, questions and results' },
  { id: 'node', label: 'Node', icon: Workflow, hint: 'Connected flows of cards' },
  { id: 'designer', label: 'Designer', icon: PenTool, hint: 'Layers: raster, vector and text' },
];

/** The top bar's «Connected» dot: green only when a provider is connected AND the local disk server is taking saves. */
export function connectedState(providers: number, saveReason: 'conflict' | 'possible-loss' | 'disk' | null): { on: boolean; title: string } {
  if (saveReason === 'disk') return { on: false, title: 'The local server is not reachable: your work is not being saved to disk.' };
  return { on: providers > 0, title: providers > 0 ? `${providers} provider(s) connected` : 'No provider connected' };
}
import '../../styles/compact-popovers.css';
import '../../styles/topbar-groups.css';

export const TopbarSlotContext = createContext<HTMLDivElement | null>(null);

/** Workspaces render their contextual actions into the top bar through this. */
/** `start`: beside the session title; `left`: inside the right [⋮] menu (Import from Chat); `right`: workspace actions; `end`: far-right panel toggle. */
export function TopbarActions({ children, side = 'right' }: { children: ReactNode; side?: 'left' | 'right' | 'start' | 'end' }) {
  const slot = useContext(TopbarSlotContext);
  const menuSlot = useSyncExternalStore(subscribeLeftSlot, getLeftSlot);
  const [destination, setDestination] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const selector = side === 'left'
      ? '#workspace-actions-left'
      : side === 'start'
        ? '#workspace-actions-start'
        : side === 'end'
          ? '#workspace-actions-end'
          : '#workspace-actions';
    setDestination(document.querySelector<HTMLDivElement>(selector));
  }, [slot, side, menuSlot]);
  const target = side === 'right' && slot?.isConnected ? slot : side === 'left' && menuSlot ? menuSlot : destination;
  return target ? createPortal(children, target) : null;
}

function leaveHome(): void {
  setUi((u) => ({
    home: false,
    ...(u.homeReturn?.space ? { space: u.homeReturn.space } : {}),
    ...(u.homeReturn?.omni ? { omni: true } : {}),
  }));
}

/** On Home: the place the user came from (Home is an overlay, so the workspace, Space and session are still there). */
function BackToWorkspace({ workspace, homeReturn, title }: { workspace: string; homeReturn?: UiState['homeReturn']; title: string }) {
  const spaceLabel = homeReturn?.space === 'tools' ? 'Create · Tools' : homeReturn?.space === 'create' ? 'Create' : '';
  const wsLabel = spaceLabel || (homeReturn?.omni ? 'Omnicanvas' : WORKSPACES.find((w) => w.id === workspace)?.label ?? '');
  const sessionTitle = title || 'Untitled';
  const label = spaceLabel ? wsLabel : `${wsLabel} · ${sessionTitle}`;
  const maxTitle = Math.max(8, 28 - wsLabel.length - 3);
  const shortTitle = sessionTitle.length > maxTitle ? `${sessionTitle.slice(0, maxTitle - 1)}…` : sessionTitle;
  return (
    <button type="button" className="topbar-back" aria-label={`Back to ${label}`} title={`Back to ${label}`} onClick={leaveHome}>
      <ArrowLeft size={14} />
      <span>{wsLabel}{spaceLabel ? null : <span className="topbar-back-title"> · {shortTitle}</span>}</span>
    </button>
  );
}

export function TopBar({
  slotRef,
  onBackToHub,
  studioHubOpen = false,
}: {
  slotRef: (el: HTMLDivElement | null) => void;
  onBackToHub?: () => void;
  studioHubOpen?: boolean;
}) {
  const sessionId = useStore((s) => s.activeSessionId);
  const title = useStore((s) => s.sessions[s.activeSessionId]?.title ?? '');
  const hasSession = useStore((s) => Boolean(s.sessions[s.activeSessionId]));
  const workspace = useStore((s) => s.ui.workspace);
  const home = useStore((s) => s.ui.home);
  const homeReturn = useStore((s) => s.ui.homeReturn);
  const homeTab = useStore((s) => s.ui.homeTab);
  const space = useStore((s) => s.ui.space);
  const omni = useStore((s) => !!s.ui.omni);
  const narrow = useViewportTier() === 'mobile';
  useTrackActiveSpace();
  const inSpace = space === 'create' || space === 'tools';
  const inMobileLibrary = narrow && Boolean(home) && homeTab === 'gallery';
  const hideSessionChrome = inSpace && !home;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const inputRef = useRef<HTMLInputElement>(null);
  const keys = useStore((s) => s.settings.keys);
  const agentProvider = useStore((s) => s.settings.agent.provider);
  const activeHostAccountId = useStore((s) => s.settings.activeHostAccountId);
  const activeLocalGatewayId = useStore((s) => s.settings.activeLocalGatewayId);
  const localGateways = useStore((s) => s.settings.localGateways);
  const menuPop = usePopover();
  const [subPanel, setSubPanel] = useState<RightSubPanel>(null);
  const [addedProviders, setAddedProviders] = useState<RemoteProviderId[]>([]);
  const connected = REMOTE_PROVIDERS.filter((p) => keys[p]?.trim());
  const hasNvidia = Boolean(keys.nvidia?.trim());
  const isUsingHost = agentProvider === 'host_account' && Boolean(activeHostAccountId);
  const hostHealth = useSyncExternalStore(subscribeHostAccountHealth, () => getHostAccountHealth(activeHostAccountId || undefined).state);
  const hasHost = isUsingHost && hostHealth !== 'error';
  const hasGateway = Boolean(activeLocalGatewayId && localGateways?.some((g) => g.id === activeLocalGatewayId && g.enabled));
  const connectedTotal = connected.length + (hasNvidia ? 1 : 0) + (hasHost ? 1 : 0) + (hasGateway ? 1 : 0);
  const baseLink = connectedState(connectedTotal, useSyncExternalStore(saveStatus.subscribe, () => saveStatus.getState().reason));
  const link = isUsingHost && hostHealth === 'error'
    ? { on: false, title: 'Subscription needs attention — check sign-in or account status.' }
    : baseLink;
  const shownProviders = [...new Set([...addedProviders, ...connected])];

  useEffect(() => {
    if (!editing) setDraft(title);
  }, [title, editing]);

  // Allow ImportFromChat / Export inside [☰] to close or return to the menu cleanly without overlapping popovers.
  const closeMenu = menuPop.close;
  const setMenuOpen = menuPop.setOpen;
  useEffect(() => {
    const onCloseMenu = () => {
      closeMenu();
      setSubPanel(null);
    };
    const onOpenMenu = () => {
      setSubPanel(null);
      setMenuOpen(true);
    };
    window.addEventListener('ogs:close-topbar-menu', onCloseMenu);
    window.addEventListener('ogs:open-topbar-menu', onOpenMenu);
    return () => {
      window.removeEventListener('ogs:close-topbar-menu', onCloseMenu);
      window.removeEventListener('ogs:open-topbar-menu', onOpenMenu);
    };
  }, [closeMenu, setMenuOpen]);

  // Escape on Home goes back to where the user was, unless a field has focus or a popover, panel or lightbox is open.
  useEffect(() => {
    if (!home || !hasSession) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.matches('input, textarea, select') || el.isContentEditable)) return;
      const ui = useStore.getState().ui;
      if (document.querySelector('.popover') || ui.panel || ui.lightbox || ui.sketch || ui.settingsOpen) return;
      leaveHome();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [home, hasSession]);

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  const commit = () => {
    setEditing(false);
    if (draft.trim() && draft.trim() !== title) renameSession(sessionId, draft);
  };

  const closeAll = () => {
    menuPop.close();
    setSubPanel(null);
    setUi({ settingsOpen: false });
  };

  const rightActions = (
    <>
      <div id="workspace-actions" className="topbar-slot" ref={slotRef} />
      {!(narrow && (hideSessionChrome || inMobileLibrary || studioHubOpen)) && (
        <TopBarRightMenu
          open={menuPop.open}
          subPanel={subPanel}
          onToggle={() => {
            if (menuPop.open || subPanel) {
              closeAll();
            } else {
              closeAll();
              menuPop.setOpen(true);
            }
          }}
          onClose={closeAll}
          onOpenSub={(panel) => {
            menuPop.close();
            setSubPanel(panel);
          }}
          anchorRef={menuPop.ref}
          home={Boolean(home)}
          hasSession={hasSession}
          showSpaces={narrow && !home && !space && !studioHubOpen}
          onBackToHub={onBackToHub}
          onRename={() => setEditing(true)}
          link={link}
          connectedCount={connectedTotal}
          shownProviders={shownProviders}
          onAddProvider={(p) => setAddedProviders((prev) => prev.includes(p) ? prev : [...prev, p])}
        />
      )}
    </>
  );

  return (
    <header className={`topbar ${home ? 'is-home' : ''}`}>
      <div className="topbar-left">
        {!narrow && !home && !space && !studioHubOpen && (
          <SpaceTabsButton onBackToHub={onBackToHub} />
        )}
        {home && hasSession && !inMobileLibrary && <BackToWorkspace workspace={workspace} homeReturn={homeReturn} title={title} />}
        {!home && studioHubOpen && narrow && <span className="topbar-studio-title">Studio</span>}
        {/* Always mounted (hidden on Home), so the portals into it survive a visit to Home. */}
        <div id="workspace-actions-start" className="topbar-slot topbar-slot-start" />
        {!home && !studioHubOpen && !hideSessionChrome && !(workspace === 'designer' && !omni) && (!(workspace === 'chat' && !omni) || editing) && <>
          {editing ? (
            <input
              ref={inputRef}
              className="title-input"
              value={draft}
              maxLength={80}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commit();
                if (e.key === 'Escape') {
                  setDraft(title);
                  setEditing(false);
                }
              }}
              aria-label="Session title"
            />
          ) : (
            <SessionSwitcher activeId={sessionId} title={title} onRename={() => setEditing(true)} />
          )}
        </>}
      </div>
      <div className="topbar-right">
        {!hideSessionChrome && !home && !omni && !studioHubOpen && workspace === 'chat'
          ? <div className="cp-topbar-pill">{rightActions}</div>
          : rightActions}
        {!hideSessionChrome && !home && !omni && !studioHubOpen && workspace === 'chat' ? <StudioReopen /> : null}
        <div id="workspace-actions-end" className="topbar-slot topbar-slot-end" />
      </div>
    </header>
  );
}
