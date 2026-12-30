import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  LayoutGrid,
  MessageSquare,
  Network,
  PenTool,
  Plus,
  Workflow,
  X,
  type LucideIcon,
} from '../ui/icons';
import { toast, useStore } from '../../store/store';
import { Popover, usePopover } from '../ui/Popover';
import { MenuConfirm } from '../ui/PanelControls';
import { openOmni, openSpace, SPACES } from './navModel';
import { SessionSwitcherBody } from './SessionSwitcher';

export type SessionSpaceId = 'chat' | 'node' | 'designer' | 'omni';

export const SESSION_SPACES: ReadonlyArray<{ id: SessionSpaceId; label: string; icon: LucideIcon }> = [
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'node', label: 'Nodes', icon: Workflow },
  { id: 'designer', label: 'Designer', icon: PenTool },
  { id: 'omni', label: 'Omnicanvas', icon: Network },
];

declare module '../../engine/types' {
  interface Session {
    /** Spaces currently open as tabs in this session (max 1 per type). */
    openSpaces?: SessionSpaceId[];
  }
}

interface SpaceDef {
  id: SessionSpaceId;
  label: string;
  icon: LucideIcon;
  open: () => void;
}

const SPACE_DEFS: readonly SpaceDef[] = SESSION_SPACES.map((s) => ({
  ...s,
  open: s.id === 'omni' ? () => openOmni() : () => openSpace(SPACES[s.id === 'chat' ? 0 : s.id === 'node' ? 1 : 2]),
}));

function uniqueSpaces(list: readonly SessionSpaceId[] | undefined, active: SessionSpaceId): SessionSpaceId[] {
  const valid = new Set<SessionSpaceId>(['chat', 'node', 'designer', 'omni']);
  const out: SessionSpaceId[] = [];
  if (Array.isArray(list)) {
    for (const id of list) {
      if (valid.has(id) && !out.includes(id)) out.push(id);
    }
  }
  if (!out.includes(active)) out.push(active);
  return out;
}

function setSessionSpaces(sessionId: string, spaces: SessionSpaceId[]): void {
  useStore.setState((st) => {
    const s = st.sessions[sessionId];
    if (!s) return {};
    return { sessions: { ...st.sessions, [sessionId]: { ...s, openSpaces: spaces } } };
  });
}

/** Keeps the currently visited space registered as an open tab in the active session. */
export function useTrackActiveSpace(): { openSpaces: SessionSpaceId[]; activeSpace: SessionSpaceId } {
  const sessionId = useStore((s) => s.activeSessionId);
  const rawOpenSpaces = useStore((s) => s.sessions[s.activeSessionId]?.openSpaces);
  const workspace = useStore((s) => s.ui.workspace);
  const omni = useStore((s) => Boolean(s.ui.omni));
  const activeSpace: SessionSpaceId = omni ? 'omni' : workspace;
  const openSpaces = useMemo(() => uniqueSpaces(rawOpenSpaces, activeSpace), [rawOpenSpaces, activeSpace]);

  useEffect(() => {
    if (!sessionId) return;
    if (!Array.isArray(rawOpenSpaces) || !rawOpenSpaces.includes(activeSpace)) {
      setSessionSpaces(sessionId, uniqueSpaces(rawOpenSpaces, activeSpace));
    }
  }, [sessionId, rawOpenSpaces, activeSpace]);

  return { openSpaces, activeSpace };
}

/** Shared body for switching, adding, and closing session spaces (used in TopBar desktop popover & mobile Control Center). */
export function SpaceTabsContent({ onClose, onBackToHub }: { onClose: () => void; onBackToHub?: () => void }) {
  const sessionId = useStore((s) => s.activeSessionId);
  const session = useStore((s) => s.sessions[s.activeSessionId]);
  const { openSpaces, activeSpace } = useTrackActiveSpace();
  const [confirmClose, setConfirmClose] = useState<SessionSpaceId | null>(null);

  useEffect(() => {
    setConfirmClose(null);
  }, [sessionId]);

  const closedSpaces = useMemo(
    () => SPACE_DEFS.filter((d) => !openSpaces.includes(d.id)),
    [openSpaces],
  );

  const summaryFor = (id: SessionSpaceId): string => {
    if (!session) return '';
    if (id === 'chat') {
      const n = session.feed.filter((f) => f.type === 'user' || f.type === 'assistant').length;
      return n ? `${n} msg${n === 1 ? '' : 's'}` : 'Empty';
    }
    if (id === 'node') {
      const n = session.graph.nodes.length;
      return n ? `${n} node${n === 1 ? '' : 's'}` : 'Empty';
    }
    if (id === 'designer') {
      const n = session.docs.length;
      return n ? `${n} doc${n === 1 ? '' : 's'}` : 'Empty';
    }
    return 'Session graph';
  };

  const activate = (id: SessionSpaceId) => {
    const def = SPACE_DEFS.find((d) => d.id === id);
    if (!def) return;
    if (!openSpaces.includes(id)) setSessionSpaces(sessionId, [...openSpaces, id]);
    def.open();
    onClose();
  };

  const closeTab = (id: SessionSpaceId) => {
    if (openSpaces.length <= 1) return;
    const def = SPACE_DEFS.find((d) => d.id === id);
    const closedSession = sessionId;
    const next = openSpaces.filter((x) => x !== id);
    setConfirmClose(null);
    setSessionSpaces(closedSession, next);
    if (activeSpace === id) {
      const fallback = SPACE_DEFS.find((d) => d.id === next[0]);
      fallback?.open();
    }
    if (def) {
      toast(`Closed ${def.label} space`, 'info', undefined, {
        label: 'Undo',
        run: () => {
          const s = useStore.getState().sessions[closedSession];
          if (!s) return;
          const current = (Array.isArray(s.openSpaces) ? s.openSpaces : []).filter((x): x is SessionSpaceId => x === 'chat' || x === 'node' || x === 'designer' || x === 'omni');
          if (!current.includes(id)) setSessionSpaces(closedSession, [...current, id]);
        },
      });
    }
  };

  return (
    <>
      <div className="space-tabs-grid" role="list">
        {openSpaces.map((id) => {
          const def = SPACE_DEFS.find((d) => d.id === id)!;
          const Icon = def.icon;
          const isActive = id === activeSpace;
          return (
            <div key={id} className={`space-tab-card ${isActive ? 'is-active' : ''}`} role="listitem">
              <button type="button" className="space-tab-hit" onClick={() => activate(id)}>
                <span className="space-tab-icon"><Icon size={15} /></span>
                <span className="space-tab-text">
                  <span className="space-tab-name">{def.label}</span>
                  <span className="space-tab-meta">{summaryFor(id)}</span>
                </span>
              </button>
              {openSpaces.length > 1 ? (
                <button
                  type="button"
                  className="space-tab-close"
                  aria-label={`Close ${def.label}`}
                  title={`Close ${def.label}`}
                  onClick={() => setConfirmClose(id)}
                >
                  <X size={12} />
                </button>
              ) : null}
            </div>
          );
        })}
      </div>

      {confirmClose ? (
        <div className="space-tabs-confirm">
          <MenuConfirm
            text={`Close ${SPACE_DEFS.find((d) => d.id === confirmClose)?.label ?? 'space'}? Your work stays saved in this session.`}
            action="Close"
            onCancel={() => setConfirmClose(null)}
            onConfirm={() => closeTab(confirmClose)}
          />
        </div>
      ) : null}

      {closedSpaces.length ? (
        <div className="space-tabs-add">
          <span className="space-tabs-add-label">Add space</span>
          <div className="space-tabs-add-row">
            {closedSpaces.map((def) => {
              const Icon = def.icon;
              return (
                <button key={def.id} type="button" className="space-tab-add-chip" onClick={() => activate(def.id)}>
                  <Plus size={12} />
                  <Icon size={13} />
                  <span>{def.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {onBackToHub ? (
        <div className="space-tabs-foot">
          <button
            type="button"
            className="space-tabs-hub-btn"
            data-topbar-hub-back
            onClick={() => {
              onClose();
              onBackToHub();
            }}
          >
            <ArrowLeft size={13} />
            <span>All sessions (Studio Hub)</span>
          </button>
        </div>
      ) : null}
    </>
  );
}

export function SpaceTabsButton({ onBackToHub }: { onBackToHub?: () => void }) {
  const { openSpaces } = useTrackActiveSpace();
  const activeId = useStore((s) => s.activeSessionId);
  const pop = usePopover();
  const [tab, setTab] = useState<'spaces' | 'sessions'>('spaces');

  const close = () => {
    pop.close();
    setTab('spaces');
  };

  return (
    <>
      <button
        ref={pop.ref}
        type="button"
        className={`topbar-space-tabs-btn ${pop.open ? 'is-open' : ''}`}
        aria-label={`Session spaces (${openSpaces.length} open)`}
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        title="Session spaces"
        onClick={pop.toggle}
      >
        <LayoutGrid size={16} />
      </button>

      <Popover open={pop.open} anchor={pop.ref} onClose={close} width={320} align="start" label="Session spaces">
        <div className="space-tabs-head">
          <div className="space-tabs-seg" role="tablist" aria-label="Spaces or sessions">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'spaces'}
              className={`space-tabs-seg-btn${tab === 'spaces' ? ' is-active' : ''}`}
              onClick={() => setTab('spaces')}
            >
              Spaces
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'sessions'}
              className={`space-tabs-seg-btn${tab === 'sessions' ? ' is-active' : ''}`}
              onClick={() => setTab('sessions')}
            >
              Sessions
            </button>
          </div>
        </div>
        {tab === 'spaces' ? (
          <SpaceTabsContent onClose={close} onBackToHub={onBackToHub} />
        ) : (
          <SessionSwitcherBody
            activeId={activeId}
            onAfterPick={close}
            onOpenAll={onBackToHub ? () => { close(); onBackToHub(); } : undefined}
            className="space-tabs-sessions"
          />
        )}
      </Popover>
    </>
  );
}
