import { useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useAnyThread } from '../../engine/agent/useThread';
import { create } from 'zustand';
import { Panel } from '@xyflow/react';
import { ArrowUp, GripVertical, Info, LayoutGrid, MessageSquare, Pin, Plus, Square, X } from '../ui/icons';
import type { MediaKind } from '../../engine/types';
import { sendAgentMessage, stopAgent } from '../../engine/agent/runtime';
import { recipientOf } from '../../engine/agent/recipient';
import { nodeAttempt, nodeOutputAsset } from '../../engine/flow/graph';
import { useNodeSelection } from '../../engine/flow/selection';
import { setComposer, setUi, useStore } from '../../store/store';
import { FeedList, NoticeView } from '../chat/FeedList';
import { IconButton } from '../ui/primitives';
import { ResultSummary } from './ResultSummary';
import { AttachStrip, SendDirect } from '../composer/Composer';
import { MediaControls, ModelChip } from '../composer/MediaControls';
import { MODES } from '../composer/ModeMenu';
import { announceSidePopup, useSidePopup } from '../designer/ToolDock';
import { clampFloatingRect } from '../designer/panelModules';

type View = 'chat' | 'create';
type Space = 'node' | 'designer';

/** Which view of the corner panel is open, if any (Nodes and the Designer's side toolbox share it). The toolbox buttons drive it; not persisted. */
export const useCorner = create<{ view: View; open: boolean }>(() => ({ view: 'create', open: false }));
const openCorner = (view: View) => useCorner.setState({ view, open: true });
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
export function CornerButtons({ sessionId, space = 'node' }: { sessionId: string; space?: Space }) {
  const { view, open } = useCorner();
  const { items } = useSpaceFeed(sessionId, space);
  const pending = useAnyThread(sessionId, (a) => Boolean(a.pending) || a.busy);
  const toggle = (v: View) => {
    if (space === 'designer' && v === 'create') announceSidePopup('corner');
    toggleCorner(v);
  };
  return (
    <>
      <IconButton icon={LayoutGrid} label="Create" active={open && view === 'create'} aria-pressed={open && view === 'create'} onClick={() => toggle('create')} />
      <span className="canvas-nav-badged">
        <IconButton icon={MessageSquare} label="Conversation" active={open && view === 'chat'} aria-pressed={open && view === 'chat'} onClick={() => toggle('chat')} />
        {items.length ? <span className="canvas-nav-badge num">{items.length}</span> : null}
        {pending ? <span className="pulse-dot" /> : null}
      </span>
    </>
  );
}

/** Create: the composer's direct controls, stacked (in the Designer, only the kinds, which open the prompt box). Same store as the prompt box, so both always show the same kind, model, settings, prompt and references. */
function CreateForm({ designer = false }: { designer?: boolean }) {
  const mode = useStore((s) => s.composer.mode);
  const text = useStore((s) => s.composer.text);
  const attachments = useStore((s) => s.composer.attachments);
  const kind: MediaKind = mode === 'agent' ? lastKind : mode;
  useEffect(() => {
    if (mode !== 'agent') lastKind = mode;
  }, [mode]);
  const pickKind = (id: typeof mode) => {
    setComposer({ mode: id });
    // In the Designer the kind's settings and prompt are the prompt box's, as in Studio.
    if (designer) { setUi({ designerDock: 'prompt' }); useCorner.setState({ open: false }); }
  };
  return (
    <div className="side-create">
      <div className="side-kinds" role="radiogroup" aria-label="Kind">
        {MODES.filter((m) => m.id !== 'agent').map((m) => {
          // As in the prompt box: Designer layers hold images, text and shapes.
          const off = designer && m.id !== 'image';
          return <button key={m.id} type="button" role="radio" aria-checked={m.id === kind} disabled={off} className={`side-kind ${m.id === kind ? 'is-active' : ''}`} data-tip={off ? 'Designer layers hold images, text and shapes' : m.desc} onClick={() => pickKind(m.id)}>
            <m.icon size={14} /> {m.label}
          </button>;
        })}
      </div>
      {designer ? null : <>
      <div className="side-row"><ModelChip kind={kind} /></div>
      <textarea className="side-prompt" rows={5} value={text} placeholder="Describe what you want to create…" aria-label="Prompt" onChange={(e) => setComposer({ text: e.target.value })} />
      <AttachStrip ids={attachments} />
      <button type="button" className="side-add" onClick={() => window.dispatchEvent(new Event('ogs:attach'))}>
        <Plus size={14} /> Add references
      </button>
      <div className="side-row side-chips"><MediaControls kind={kind} showModel={false} /></div>
      <div className="side-generate"><SendDirect kind={kind} /></div>
      </>}
    </div>
  );
}

function DesignerChatInput({ sessionId }: { sessionId: string }) {
  const [text, setText] = useState('');
  const busy = useAnyThread(sessionId, (a) => Boolean(a.pending) || a.busy);
  const canSend = Boolean(text.trim()) && !busy;
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  }, [text]);
  const submit = () => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setText('');
    void sendAgentMessage(trimmed, {});
  };
  return (
    <div className="side-chat-composer">
      <div className="side-chat-pill">
        <textarea
          ref={inputRef}
          className="side-chat-input"
          rows={1}
          value={text}
          placeholder="Describe a design…"
          aria-label="Ask Designer agent"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
            e.stopPropagation();
          }}
        />
        {busy ? (
          <button
            type="button"
            className="side-chat-send is-stop"
            aria-label="Stop agent"
            onClick={() => stopAgent(sessionId, recipientOf(sessionId, undefined, undefined).id)}
          >
            <Square size={12} />
          </button>
        ) : (
          <button
            type="button"
            className="side-chat-send"
            aria-label="Send message"
            disabled={!canSend}
            onClick={submit}
          >
            <ArrowUp size={14} />
          </button>
        )}
      </div>
    </div>
  );
}

type Frame = (p: { result: boolean; label: string; view: View; pinned?: boolean; onTogglePin?: () => void; children: ReactNode }) => ReactElement;

/** Header and body of the panel, inside the frame each space gives it; one selected result (Nodes only) shows its details instead. */
function SideContent({ sessionId, space, frame: FrameBox }: { sessionId: string; space: Space; frame: Frame }) {
  const { view, open } = useCorner();
  const { items, talked } = useSpaceFeed(sessionId, space);
  const allFeed = useStore((s) => (open ? s.sessions[sessionId]?.feed : undefined));
  const hasConversation = Boolean(allFeed?.some((f) => f.type === 'user' || f.type === 'assistant'));
  const pending = useAnyThread(sessionId, (a) => Boolean(a.pending) || a.busy);
  const selected = useSelectedResult(sessionId, space === 'node' && open);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const notices = items.filter((f) => f.type === 'notice');
  const lastKey = allFeed?.length ? `${allFeed[allFeed.length - 1].id}:${allFeed.length}` : '';
  const body = useRef<HTMLDivElement>(null);
  const shown = space === 'node' && open && selected && dismissed !== selected.node.id ? selected : null;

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

  const [chatPinned, setChatPinned] = useState(false);
  if (!open) return null;
  const Icon = shown ? Info : view === 'create' ? LayoutGrid : MessageSquare;
  return <FrameBox
    result={Boolean(shown)}
    label={shown ? 'Details' : view === 'create' ? 'Create' : 'Conversation'}
    view={view}
    pinned={chatPinned}
    onTogglePin={() => setChatPinned((v) => !v)}
  >
    <div className="side-head">
      {space === 'designer' && view === 'chat' && <span className="side-drag-grip" aria-hidden="true" title="Drag to move or undock"><GripVertical size={14} /></span>}
      <Icon size={14} />
      <span className="side-title">{shown ? shown.node.data.title : view === 'create' ? 'Create' : 'Conversation'}</span>
      {space === 'designer' && view === 'chat' && !shown && (
        <button
          type="button"
          className={`side-icon side-pin-btn${chatPinned ? ' is-pinned' : ''}`}
          aria-label={chatPinned ? 'Unpin Conversation panel' : 'Dock Conversation to side'}
          aria-pressed={chatPinned}
          data-tip={chatPinned ? 'Unpin to floating dialog' : 'Dock & expand to side'}
          onClick={() => setChatPinned((v) => !v)}
        >
          <Pin size={14} />
        </button>
      )}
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
    {space === 'designer' && view === 'chat' && !shown && <DesignerChatInput sessionId={sessionId} />}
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

/** Designer: Create opens as a compact popup beside the toolbox; Conversation opens as a floating draggable left dialog without moving the toolbar. */
export function DesignerCorner({ sessionId }: { sessionId: string }) {
  useSidePopup('corner', () => useCorner.setState((s) => (s.view === 'create' ? { open: false } : s)));
  return <SideContent sessionId={sessionId} space="designer" frame={DesignerFrame} />;
}
function defaultChatFloatStyle(): { left?: number; right?: number; bottom: number } | undefined {
  const panelOnLeft = Boolean(document.querySelector('.panel-side-left'));
  const bar = document.querySelector<HTMLElement>('.composer') ?? document.querySelector<HTMLElement>('.composer-tools-bar');
  const root = document.documentElement.classList;
  const sideInset = root.contains('sidebar-folded') ? 10 : root.contains('sidebar-wide') ? 220 : 60;
  const w = Math.min(340, window.innerWidth - sideInset - 16);
  if (bar) {
    const r = bar.getBoundingClientRect();
    if (r.width > 0) {
      if (panelOnLeft) {
        const x = Math.min(window.innerWidth - w - 10, r.right + 20);
        return { left: Math.max(sideInset, Math.round(x)), bottom: 12 };
      }
      const x = r.left - w - 20;
      if (x >= sideInset) return { left: Math.round(x), bottom: 12 };
      // Not enough room to the left of the bar: sit right above the left edge of the bar.
      return { left: Math.max(sideInset, Math.round(r.left)), bottom: Math.round(window.innerHeight - r.top + 14) };
    }
  }
  return panelOnLeft ? { right: 12, bottom: 12 } : { left: sideInset, bottom: 12 };
}

function DesignerFrame({ label, view, pinned, onTogglePin, children }: { result: boolean; label: string; view: View; pinned?: boolean; onTogglePin?: () => void; children: ReactNode }) {
  const [rect, setRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const moveDrag = useRef<{ sx: number; sy: number; x: number; y: number; w: number; h: number; wasPinned: boolean } | null>(null);
  const sizeDrag = useRef<{ sx: number; sy: number; x: number; y: number; w: number; h: number } | null>(null);
  const secRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (pinned) setRect(null);
  }, [pinned]);

  if (view !== 'chat') {
    return <section className="node-side designer-corner" aria-label={label}>{children}</section>;
  }

  const style = !pinned
    ? (rect ? { left: rect.x, top: rect.y, bottom: 'auto' as const, width: rect.w, height: rect.h } : defaultChatFloatStyle())
    : undefined;
  const dialog = (
    <section
      ref={secRef}
      className={`node-side designer-corner is-chat-float${pinned ? ' is-docked-side' : ''}`}
      aria-label={label}
      style={style}
      onPointerDown={(e) => {
        const head = (e.target as HTMLElement).closest('.side-head');
        if (!head || e.button !== 0 || (e.target as HTMLElement).closest('button') || !secRef.current) return;
        const r = secRef.current.getBoundingClientRect();
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        moveDrag.current = { sx: e.clientX, sy: e.clientY, x: r.left, y: r.top, w: r.width, h: pinned ? Math.min(448, Math.max(280, window.innerHeight - 128)) : r.height, wasPinned: Boolean(pinned) };
      }}
      onPointerMove={(e) => {
        const m = moveDrag.current;
        if (m) {
          if (m.wasPinned && Math.hypot(e.clientX - m.sx, e.clientY - m.sy) < 6) return;
          if (m.wasPinned) {
            m.wasPinned = false;
            onTogglePin?.();
          }
          const next = clampFloatingRect(
            { x: m.x + (e.clientX - m.sx), y: m.y + (e.clientY - m.sy), w: m.w, h: m.h, z: 1 },
            window.innerWidth,
            window.innerHeight,
            false,
          );
          setRect({ x: next.x, y: next.y, w: next.w, h: next.h });
          return;
        }
        const s = sizeDrag.current;
        if (s) {
          const next = clampFloatingRect(
            { x: s.x, y: s.y, w: s.w + (e.clientX - s.sx), h: s.h + (e.clientY - s.sy), z: 1 },
            window.innerWidth,
            window.innerHeight,
            true,
          );
          setRect({ x: next.x, y: next.y, w: next.w, h: next.h });
        }
      }}
      onPointerUp={() => { moveDrag.current = null; sizeDrag.current = null; }}
      onPointerCancel={() => { moveDrag.current = null; sizeDrag.current = null; }}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest('.side-head') && !(e.target as HTMLElement).closest('button')) setRect(null);
      }}
    >
      {children}
      {!pinned && (
        <div
          className="floating-module-resize"
          aria-label="Resize Conversation dialog"
          onPointerDown={(e) => {
            if (e.button !== 0 || !secRef.current) return;
            e.stopPropagation();
            const r = secRef.current.getBoundingClientRect();
            secRef.current.setPointerCapture(e.pointerId);
            sizeDrag.current = { sx: e.clientX, sy: e.clientY, x: r.left, y: r.top, w: r.width, h: r.height };
          }}
        />
      )}
    </section>
  );
  return createPortal(dialog, document.body);
}
