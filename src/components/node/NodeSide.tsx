import { useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { useAnyThread } from '../../engine/agent/useThread';
import { create } from 'zustand';
import { Panel } from '@xyflow/react';
import { ChevronDown, ChevronRight, FolderOpen, Info, LayoutGrid, MessageSquare, Minus, Paperclip, Plus, X } from '../ui/icons';
import type { MediaKind } from '../../engine/types';
import { nodeAttempt, nodeOutputAsset } from '../../engine/flow/graph';
import { useNodeSelection } from '../../engine/flow/selection';
import { isListed } from '../../lib/assetFilter';
import { setComposer, useStore } from '../../store/store';
import { FeedList, NoticeView } from '../chat/FeedList';
import { AssetMedia } from '../ui/AssetMedia';
import { Popover, usePopover } from '../ui/Popover';
import { IconButton } from '../ui/primitives';
import { ResultSummary } from './ResultSummary';
import { AttachStrip, SendDirect } from '../composer/Composer';
import { DesignerTargetChip } from '../composer/DesignerTargetChip';
import { MediaControls, ModelChip } from '../composer/MediaControls';
import { MODES } from '../composer/ModeMenu';

export type View = 'chat' | 'create';
type Space = 'node' | 'designer';
export type ToolbarPlace = 'bottom' | 'left' | 'right';

/** Which view of the corner panel is open, if any (Nodes and the Designer's side toolbox share it). The toolbox buttons drive it; not persisted. */
export const useCorner = create<{ view: View; open: boolean }>(() => ({ view: 'create', open: false }));
export const openCorner = (view: View) => useCorner.setState({ view, open: true });
/** A toolbox button: opens its view, or closes the panel when that view is already open. */
const toggleCorner = (view: View) => useCorner.setState((s) => (s.open && s.view === view ? { open: false } : { view, open: true }));

// Create shows the last direct kind used while the composer is in Agent mode.
let lastKind: MediaKind = 'image';

function useSpaceFeed(sessionId: string, space: Space) {
  const feed = useStore((s) => s.sessions[sessionId]?.feed);
  const items = feed?.filter((f) => f.workspace === space) ?? [];
  // Nodes shows its thread once the agent was asked there; the Designer, once anything was sent there.
  return { items, talked: items.some((f) => f.type === 'user' && (space !== 'node' || f.mode === 'agent')) };
}

/** The one node selected on the canvas, when it has a result to describe. */
function useSelectedResult(sessionId: string, active: boolean) {
  const ids = useNodeSelection((s) => (active ? s.bySession[sessionId] : undefined));
  const selectedId = active && ids?.length === 1 ? ids[0] : undefined;
  const node = useStore((s) => (selectedId ? s.sessions[sessionId]?.graph.nodes.find((n) => n.id === selectedId) : undefined));
  const generation = useStore((s) => (active && node ? nodeAttempt(node, s.generations) : undefined));
  const asset = useStore((s) => (active && node ? s.assets[nodeOutputAsset(node, s.generations) ?? ''] : undefined));
  return active && node && asset ? { node, generation: generation?.status === 'done' ? generation : undefined, asset } : null;
}

/** Create and Conversation in the canvas toolbox (Nodes, beside Add node; the Designer's side toolbox, under Designs). */
export function CornerButtons({ sessionId, space = 'node', showLabels = false, size = 'md' }: { sessionId: string; space?: Space; showLabels?: boolean; size?: 'sm' | 'md' }) {
  const { view, open } = useCorner();
  const { items } = useSpaceFeed(sessionId, space);
  const pending = useAnyThread(sessionId, (a) => Boolean(a.pending) || a.busy);
  const toggle = (v: View) => {
    if (space === 'designer' && v === 'create') window.dispatchEvent(new CustomEvent('ogs:side-popup', { detail: 'corner' }));
    toggleCorner(v);
  };
  if (showLabels) {
    return (
      <>
        <button type="button" className={`mbs-quick-btn${open && view === 'create' ? ' is-active' : ''}`} aria-label="Create" aria-pressed={open && view === 'create'} onClick={() => toggle('create')}>
          <LayoutGrid size={16} />
          <span>Create</span>
        </button>
        <span className="canvas-nav-badged mbs-quick-badged">
          <button type="button" className={`mbs-quick-btn${open && view === 'chat' ? ' is-active' : ''}`} aria-label="Chat" aria-pressed={open && view === 'chat'} onClick={() => toggle('chat')}>
            <MessageSquare size={16} />
            <span>Chat</span>
          </button>
          {items.length ? <span className="canvas-nav-badge num">{items.length}</span> : null}
          {pending ? <span className="pulse-dot" /> : null}
        </span>
      </>
    );
  }
  return (
    <>
      <IconButton icon={LayoutGrid} label="Create" size={size} active={open && view === 'create'} aria-pressed={open && view === 'create'} onClick={() => toggle('create')} />
      <span className="canvas-nav-badged">
        <IconButton icon={MessageSquare} label="Chat" size={size} active={open && view === 'chat'} aria-pressed={open && view === 'chat'} onClick={() => toggle('chat')} />
        {items.length ? <span className="canvas-nav-badge num">{items.length}</span> : null}
        {pending ? <span className="pulse-dot" /> : null}
      </span>
    </>
  );
}

/** Header controls for Create: subtle divider, collapsible media-kind pill, and ModelChip. */
function CreateHeadControls({ designer = false }: { designer?: boolean }) {
  const mode = useStore((s) => s.composer.mode);
  const kind: MediaKind = mode === 'agent' ? lastKind : mode;
  const kindPop = usePopover();
  useEffect(() => {
    if (mode !== 'agent') lastKind = mode;
  }, [mode]);
  const pickKind = (id: typeof mode) => {
    setComposer({ mode: id });
    kindPop.close();
  };
  const activeKind = MODES.find((m) => m.id === kind) ?? MODES[1];
  const KindIcon = activeKind.icon;
  return (
    <div className="side-head-controls">
      <span className="side-head-sep" aria-hidden="true" />
      <button
        ref={kindPop.ref}
        type="button"
        className="side-kind-pill"
        aria-haspopup="menu"
        aria-expanded={kindPop.open}
        aria-label={`Kind: ${activeKind.label}`}
        onClick={kindPop.toggle}
      >
        <KindIcon size={13} aria-hidden="true" />
        <span>{activeKind.label}</span>
        <ChevronDown size={11} aria-hidden="true" />
      </button>
      <Popover open={kindPop.open} anchor={kindPop.ref} onClose={kindPop.close} placement="bottom-start" align="start" width={180} mobileSheet={false} label="Media kind">
        <div className="menu" role="menu">
          {MODES.filter((m) => m.id !== 'agent').map((m) => {
            const off = designer && m.id !== 'image';
            return (
              <button
                key={m.id}
                type="button"
                role="menuitemradio"
                aria-checked={m.id === kind}
                disabled={off}
                className={`menu-item side-kind${m.id === kind ? ' is-active' : ''}`}
                data-tip={off ? 'Designer layers hold images, text and shapes' : m.desc}
                onClick={() => pickKind(m.id)}
              >
                <m.icon size={14} aria-hidden="true" />
                <span className="menu-label">{m.label}</span>
              </button>
            );
          })}
        </div>
      </Popover>
      <ModelChip kind={kind} />
    </div>
  );
}

/** "+" button beside the prompt: Attach (file picker) or Library (pick an existing image as reference). */
function AddReferenceMenu() {
  const pop = usePopover();
  const [showLib, setShowLib] = useState(false);
  const assets = useStore((s) => s.assets);
  const attachments = useStore((s) => s.composer.attachments);
  useEffect(() => {
    if (!pop.open) setShowLib(false);
  }, [pop.open]);
  const libraryImages = showLib
    ? Object.values(assets)
        .filter((a) => isListed(a) && a.kind === 'image')
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 12)
    : [];
  const attachFromLibrary = (id: string) => {
    setComposer((c) => ({ attachments: c.attachments.includes(id) ? c.attachments : [...c.attachments, id] }));
    pop.close();
  };
  return (
    <>
      <button
        ref={pop.ref}
        type="button"
        className={`side-add-btn${pop.open ? ' is-open' : ''}`}
        aria-label="Add references"
        aria-haspopup="menu"
        aria-expanded={pop.open}
        data-tip="Add references"
        onClick={pop.toggle}
      >
        <Plus size={15} />
      </button>
      <Popover open={pop.open} anchor={pop.ref} onClose={pop.close} placement="top-start" align="start" width={232} mobileSheet={false} label="Add references">
        <div className="menu side-ref-menu" role="menu">
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              pop.close();
              window.dispatchEvent(new Event('ogs:attach'));
            }}
          >
            <Paperclip size={14} aria-hidden="true" />
            <span className="menu-label">Attach</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className={`menu-item${showLib ? ' is-active' : ''}`}
            aria-expanded={showLib}
            onClick={() => setShowLib((v) => !v)}
          >
            <FolderOpen size={14} aria-hidden="true" />
            <span className="menu-label">Library</span>
            {showLib ? <ChevronDown size={13} className="menu-right" aria-hidden="true" /> : <ChevronRight size={13} className="menu-right" aria-hidden="true" />}
          </button>
          {showLib ? (
            libraryImages.length ? (
              <div className="side-ref-lib-grid" role="list" aria-label="Library images">
                {libraryImages.map((a) => {
                  const picked = attachments.includes(a.id);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      role="listitem"
                      className={`side-ref-lib-thumb${picked ? ' is-picked' : ''}`}
                      aria-label={`Attach ${a.name || 'image'} from Library`}
                      onClick={() => attachFromLibrary(a.id)}
                    >
                      <AssetMedia assetId={a.id} hoverPlay={false} autoPlay={false} draggable={false} />
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="side-ref-lib-empty">No images in Library yet.</p>
            )
          ) : null}
        </div>
      </Popover>
    </>
  );
}

/** Create: the composer's direct controls, stacked inline so opening Create never swaps or moves the Designer toolbox. */
function CreateForm({ designer = false }: { designer?: boolean }) {
  const mode = useStore((s) => s.composer.mode);
  const text = useStore((s) => s.composer.text);
  const attachments = useStore((s) => s.composer.attachments);
  const assets = useStore((s) => s.assets);
  const liveAttachments = attachments.filter((id) => Boolean(assets[id]));
  const kind: MediaKind = mode === 'agent' ? lastKind : mode;
  const taRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (mode !== 'agent') lastKind = mode;
  }, [mode]);
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    const max = 112;
    const sh = ta.scrollHeight;
    ta.style.height = `${Math.min(sh, max)}px`;
    ta.style.overflowY = sh > max ? 'auto' : 'hidden';
  }, [text]);
  return (
    <div className="side-create">
      <AttachStrip ids={liveAttachments} />
      <div className="side-prompt-row">
        <AddReferenceMenu />
        <textarea
          ref={taRef}
          className="side-prompt is-auto"
          rows={1}
          value={text}
          placeholder="Describe what you want to create…"
          aria-label="Prompt"
          onChange={(e) => setComposer({ text: e.target.value })}
        />
      </div>
      {designer && kind === 'image' ? (
        <div className="side-ref-row">
          <DesignerTargetChip checkbox />
        </div>
      ) : null}
      <div className="side-footer-row">
        <div className="side-row side-chips"><MediaControls kind={kind} showModel={false} /></div>
        <div className="side-generate"><SendDirect kind={kind} showCost={false} /></div>
      </div>
    </div>
  );
}

export type Frame = (p: { result: boolean; label: string; view: View; pinned?: boolean; folded?: boolean; toolbarPlace?: ToolbarPlace; onTogglePin?: () => void; children: ReactNode }) => ReactElement;

interface SideContentProps {
  sessionId: string;
  space: Space;
  toolbarPlace?: ToolbarPlace;
  frame: Frame;
  pinned?: boolean;
  onTogglePin?: () => void;
  headStart?: ReactNode;
  headActions?: ReactNode;
  footer?: ReactNode;
}

/** Header and body of the panel, inside the frame each space gives it; one selected result (Nodes only) shows its details instead. */
export function SideContent({ sessionId, space, toolbarPlace = 'bottom', frame: FrameBox, pinned, onTogglePin, headStart, headActions, footer }: SideContentProps) {
  const { view, open } = useCorner();
  const { items, talked } = useSpaceFeed(sessionId, space);
  const allFeed = useStore((s) => (open ? s.sessions[sessionId]?.feed : undefined));
  const hasConversation = Boolean(allFeed?.some((f) => f.type === 'user' || f.type === 'assistant'));
  const pending = useAnyThread(sessionId, (a) => Boolean(a.pending) || a.busy);
  const selected = useSelectedResult(sessionId, space === 'node' && open);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [foldedByView, setFoldedByView] = useState<{ create: boolean; chat: boolean }>({ create: false, chat: false });
  const notices = items.filter((f) => f.type === 'notice');
  const lastKey = allFeed?.length ? `${allFeed[allFeed.length - 1].id}:${allFeed.length}` : '';
  const body = useRef<HTMLDivElement>(null);
  const shown = space === 'node' && open && selected && dismissed !== selected.node.id ? selected : null;
  const folded = !shown && foldedByView[view];

  // Nodes: a session with a Nodes conversation opens on it. Both: the agent at work brings it up.
  useEffect(() => {
    if (space === 'node' && talked) openCorner('chat');
  }, [sessionId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (pending) openCorner('chat');
  }, [pending]);
  useLayoutEffect(() => {
    const el = body.current;
    if (!el || shown || !open || view !== 'chat') return;
    el.scrollTop = el.scrollHeight;
    const id = requestAnimationFrame(() => (el.scrollTop = el.scrollHeight));
    return () => cancelAnimationFrame(id);
  }, [shown, open, view, lastKey]);

  if (!open) return null;
  const Icon = shown ? Info : view === 'create' ? LayoutGrid : MessageSquare;
  return <FrameBox
    result={Boolean(shown)}
    label={shown ? 'Details' : view === 'create' ? 'Create' : 'Chat'}
    view={view}
    pinned={pinned}
    folded={folded}
    toolbarPlace={toolbarPlace}
    onTogglePin={onTogglePin}
  >
    <div className="side-head">
      {!shown ? headStart : null}
      <Icon size={14} />
      <span className={`side-title${!shown && view === 'create' ? ' is-create' : ''}`}>{shown ? shown.node.data.title : view === 'create' ? 'Create' : 'Chat'}</span>
      {!shown && !folded && view === 'create' ? <CreateHeadControls designer={space === 'designer'} /> : null}
      {!shown && (
        <button
          type="button"
          className="side-icon"
          aria-label={folded ? 'Expand panel' : 'Collapse panel'}
          aria-expanded={!folded}
          data-tip={folded ? 'Expand' : 'Collapse'}
          onClick={() => setFoldedByView((cur) => ({ ...cur, [view]: !cur[view] }))}
        >
          {folded ? <ChevronDown size={14} /> : <Minus size={14} />}
        </button>
      )}
      {view === 'chat' && !shown && !folded ? headActions : null}
      {shown ? (
        <button type="button" className="side-icon" aria-label="Close details" data-tip="Back" onClick={() => setDismissed(shown.node.id)}>
          <X size={14} />
        </button>
      ) : (
        <button type="button" className="side-icon" aria-label="Close panel" data-tip="Close" onClick={() => useCorner.setState({ open: false })}>
          <X size={14} />
        </button>
      )}
    </div>
    {!folded && (
      <div className="side-body" ref={body}>
        {shown ? (
          <ResultSummary generation={shown.generation} asset={shown.asset} />
        ) : view === 'create' ? (
          <CreateForm designer={space === 'designer'} />
        ) : talked || hasConversation ? (
          <FeedList sessionId={sessionId} compact />
        ) : notices.length ? (
          <div className="composer-alerts">{notices.map((item) => item.type === 'notice' && <NoticeView key={item.id} item={item} sessionId={sessionId} />)}</div>
        ) : (
          <p className="faint thread-empty">Ask the agent below; the conversation shows here.</p>
        )}
      </div>
    )}
    {view === 'chat' && !shown && !folded ? footer : null}
  </FrameBox>;
}

/**
 * Nodes: the panel the toolbox's Create and Conversation buttons open, at the toolbox's right. One selected result shows
 * its details there. It steps aside while another toolbox menu (Add node, zoom, search, history, map) is open.
 */
export function NodeSide({ sessionId }: { sessionId: string }) {
  return <SideContent sessionId={sessionId} space="node" frame={NodeFrame} />;
}
const NodeFrame: Frame = ({ result, label, children }) => (
  <Panel position="top-left" className={`node-side nodrag nowheel ${result ? 'has-result' : ''}`} aria-label={label}>{children}</Panel>
);
