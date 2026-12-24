import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { ArrowUp, GripVertical, Pin, Square } from '../ui/icons';
import { useAnyThread } from '../../engine/agent/useThread';
import { sendAgentMessage, stopAgent } from '../../engine/agent/runtime';
import { recipientOf } from '../../engine/agent/recipient';
import { fontById } from '../../engine/fontFiles';
import { docById } from '../../engine/documentFiles';
import { useStore } from '../../store/store';
import { AttachStrip } from '../composer/Composer';
import { announceSidePopup, useSidePopup } from './ToolDock';
import { bringFloatingSurface, clampFloatingRect, floatingSurfaceZ, subscribeFloatingOrder } from './panelModules';
import { openCorner, SideContent, useCorner, type ToolbarPlace, type View } from '../node/NodeSide';

/** Preserves Designer Conversation UI state (pinned, custom floating rect, per-session draft) across Toolbar position remounts. */
interface DesignerChatUi {
  pinned: boolean;
  rect: { x: number; y: number; w: number; h: number } | null;
  drafts: Record<string, string>;
}
const useDesignerChatUi = create<DesignerChatUi>(() => ({ pinned: false, rect: null, drafts: {} }));

export function setDesignerChatDraft(sessionId: string, text: string): void {
  useDesignerChatUi.setState((s) => ({ drafts: { ...s.drafts, [sessionId]: text } }));
}

function DesignerChatInput({ sessionId }: { sessionId: string }) {
  const text = useDesignerChatUi((s) => s.drafts[sessionId] ?? '');
  const setText = (next: string) => setDesignerChatDraft(sessionId, next);
  const attachments = useStore((s) => s.composer.attachments);
  const assets = useStore((s) => s.assets);
  const liveAttachments = attachments.filter((id) => Boolean(assets[id] || fontById(id) || docById(id)));
  const busy = useAnyThread(sessionId, (a) => Boolean(a.pending) || a.busy);
  const canSend = Boolean(text.trim() || liveAttachments.length) && !busy;
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  }, [text]);
  const submit = () => {
    const trimmed = text.trim();
    if ((!trimmed && !liveAttachments.length) || busy) return;
    const sentText = text;
    let cleared = false;
    const clearDraft = () => {
      if (cleared) return;
      cleared = true;
      useDesignerChatUi.setState((s) => ((s.drafts[sessionId] ?? '') === sentText ? { drafts: { ...s.drafts, [sessionId]: '' } } : s));
    };
    void sendAgentMessage(trimmed, { keepComposerText: true, onAccepted: clearDraft });
  };
  return (
    <div className="side-chat-composer">
      {liveAttachments.length > 0 && <AttachStrip ids={liveAttachments} />}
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
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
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

/** Designer: Create opens as a compact popup beside the toolbox; Conversation opens as a floating draggable left dialog without moving the toolbar. */
export function DesignerCorner({ sessionId, toolbarPlace = 'bottom' }: { sessionId: string; toolbarPlace?: ToolbarPlace }) {
  const cornerOpen = useCorner((s) => s.open);
  useSidePopup('corner', () => useCorner.setState((s) => (s.view === 'create' ? { open: false } : s)));
  useEffect(() => {
    if (!cornerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest('.popover') || t?.tagName === 'SELECT') return;
      e.preventDefault();
      useCorner.setState({ open: false });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cornerOpen]);
  useEffect(() => {
    let raf = 0;
    const onOpen = (e: Event) => {
      const raw = (e as CustomEvent<View | { view: View; ifClosed?: boolean }>).detail;
      const target = typeof raw === 'string' ? raw : raw?.view;
      const ifClosed = typeof raw === 'object' && Boolean(raw?.ifClosed);
      if (target !== 'chat' && target !== 'create') return;
      if (ifClosed && useCorner.getState().open) return;
      if (target === 'create') announceSidePopup('corner');
      openCorner(target);
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const selector = target === 'chat' ? '.designer-corner .side-chat-input' : '.designer-corner .side-prompt';
        document.querySelector<HTMLTextAreaElement>(selector)?.focus();
      });
    };
    window.addEventListener('ogs:designer-corner', onOpen);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('ogs:designer-corner', onOpen);
    };
  }, []);
  const chatPinned = useDesignerChatUi((s) => s.pinned);
  const toggleChatPinned = () => useDesignerChatUi.setState((s) => ({ pinned: !s.pinned }));
  return (
    <SideContent
      sessionId={sessionId}
      space="designer"
      toolbarPlace={toolbarPlace}
      frame={DesignerFrame}
      pinned={chatPinned}
      onTogglePin={toggleChatPinned}
      headStart={<span className="side-drag-grip" aria-hidden="true" title="Drag to move or undock"><GripVertical size={14} /></span>}
      headActions={
        <button
          type="button"
          className={`side-icon side-pin-btn${chatPinned ? ' is-pinned' : ''}`}
          aria-label={chatPinned ? 'Unpin Conversation panel' : 'Dock Conversation to side'}
          aria-pressed={chatPinned}
          data-tip={chatPinned ? 'Unpin to floating dialog' : 'Dock & expand to side'}
          onClick={toggleChatPinned}
        >
          <Pin size={14} />
        </button>
      }
      footer={<DesignerChatInput sessionId={sessionId} />}
    />
  );
}

function defaultChatFloatStyle(): { left?: number; right?: number; top?: number; bottom?: number | 'auto' } {
  const panelOnLeft = Boolean(document.querySelector('.panel-side-left'));
  const cornerBar = document.querySelector<HTMLElement>('.designer-desktop-corner-bar');
  const cornerRect = cornerBar?.getBoundingClientRect();
  const root = document.documentElement.classList;
  const sideInset = root.contains('sidebar-folded') ? 10 : root.contains('sidebar-wide') ? 220 : 60;
  const sideEl = document.querySelector<HTMLElement>('.designer-side');
  const sideRect = sideEl?.getBoundingClientRect();
  const sideVisible = Boolean(sideEl && sideRect && sideRect.width > 0);
  const hasLeftSide = sideVisible && !sideEl!.classList.contains('is-side-right');
  const hasRightSide = sideVisible && sideEl!.classList.contains('is-side-right');
  const leftInset = Math.max(sideInset, hasLeftSide && sideRect ? Math.round(sideRect.right + 12) : 0);
  const rightInset = Math.max(12, hasRightSide && sideRect ? Math.round(window.innerWidth - sideRect.left + 12) : 12);
  const w = Math.min(340, Math.max(220, window.innerWidth - leftInset - rightInset));

  // Anchor right below the top-left corner pill that invoked Chat (or beside the left side toolbox).
  if (cornerRect && cornerRect.width > 0) {
    const top = Math.max(48, Math.round(cornerRect.bottom + 8));
    if (panelOnLeft) {
      const maxX = window.innerWidth - rightInset - w;
      const desiredX = Math.max(leftInset, Math.round(cornerRect.left));
      if (desiredX <= maxX) return { left: desiredX, top, bottom: 'auto' };
      return { right: rightInset, top, bottom: 'auto' };
    }
    const left = Math.min(Math.max(leftInset, Math.round(cornerRect.left)), Math.max(leftInset, window.innerWidth - rightInset - w));
    return { left, top, bottom: 'auto' };
  }

  if (sideVisible && sideRect) {
    const top = Math.max(48, Math.round(sideRect.top));
    return hasRightSide ? { right: rightInset, top, bottom: 'auto' } : { left: leftInset, top, bottom: 'auto' };
  }

  return panelOnLeft ? { right: rightInset, top: 64, bottom: 'auto' } : { left: leftInset, top: 64, bottom: 'auto' };
}

function DesignerFrame({ label, view, pinned, folded, toolbarPlace = 'bottom', onTogglePin, children }: { result: boolean; label: string; view: View; pinned?: boolean; folded?: boolean; toolbarPlace?: ToolbarPlace; onTogglePin?: () => void; children: ReactNode }) {
  const rect = useDesignerChatUi((s) => s.rect);
  const setRect = (next: { x: number; y: number; w: number; h: number } | null) => useDesignerChatUi.setState({ rect: next });
  const moveDrag = useRef<{ sx: number; sy: number; x: number; y: number; w: number; h: number; wasPinned: boolean } | null>(null);
  const sizeDrag = useRef<{ sx: number; sy: number; x: number; y: number; w: number; h: number } | null>(null);
  const sheetDrag = useRef<{ sy: number; h: number } | null>(null);
  const [mobileH, setMobileH] = useState<number | null>(null);
  const secRef = useRef<HTMLElement>(null);
  const [vp, setVp] = useState(() => ({ w: window.innerWidth, h: window.innerHeight, tick: 0 }));
  const zIndex = useSyncExternalStore(subscribeFloatingOrder, () => floatingSurfaceZ('chat', 5));

  useEffect(() => {
    if (view === 'chat') bringFloatingSurface('chat');
  }, [view]);

  useEffect(() => {
    if (pinned) setRect(null);
  }, [pinned]);

  useEffect(() => {
    if (view !== 'chat') return;
    const refresh = () => setVp((cur) => ({ w: window.innerWidth, h: window.innerHeight, tick: cur.tick + 1 }));
    window.addEventListener('resize', refresh);
    window.addEventListener('ogs:designer-layout', refresh);
    const mo = new MutationObserver(refresh);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => {
      window.removeEventListener('resize', refresh);
      window.removeEventListener('ogs:designer-layout', refresh);
      mo.disconnect();
    };
  }, [view, toolbarPlace]);

  const [createOffset, setCreateOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const createDrag = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null);

  if (view !== 'chat') {
    const mobileCreate = vp.w <= 767;
    const createDialog = (
      <section
        className={`node-side designer-corner is-create-movable${folded ? ' is-folded' : ''}`}
        aria-label={label}
        style={mobileCreate ? {
          left: 8,
          right: 8,
          top: 56,
          width: 'auto',
          bottom: undefined,
          height: 'auto',
          zIndex: Math.max(zIndex, 46),
        } : {
          ...defaultChatFloatStyle(),
          bottom: undefined,
          height: 'auto',
          zIndex: Math.max(zIndex, 46),
          ...(createOffset.x || createOffset.y ? { transform: `translate(${createOffset.x}px, ${createOffset.y}px)` } : {}),
        }}
        onPointerDown={(e) => {
          bringFloatingSurface('chat');
          if (window.innerWidth <= 767 || e.button !== 0) return;
          const head = (e.target as HTMLElement).closest('.side-head');
          if (!head || (e.target as HTMLElement).closest('button, select, input, [role="combobox"]')) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          createDrag.current = { sx: e.clientX, sy: e.clientY, ox: createOffset.x, oy: createOffset.y };
        }}
        onPointerMove={(e) => {
          const d = createDrag.current;
          if (!d) return;
          const maxX = Math.max(0, (window.innerWidth || 1024) - 120);
          const maxY = Math.max(0, (window.innerHeight || 768) - 120);
          setCreateOffset({
            x: Math.max(-maxX, Math.min(maxX, d.ox + (e.clientX - d.sx))),
            y: Math.max(-maxY, Math.min(maxY, d.oy + (e.clientY - d.sy))),
          });
        }}
        onPointerUp={() => { createDrag.current = null; }}
        onPointerCancel={() => { createDrag.current = null; }}
      >
        {children}
      </section>
    );
    return createPortal(createDialog, document.body);
  }

  const isMobile = vp.w <= 767;
  const clampedRect = !isMobile && rect ? clampFloatingRect({ ...rect, z: 1 }, vp.w, vp.h) : null;
  const baseStyle = !isMobile && !pinned
    ? (clampedRect ? { left: clampedRect.x, top: clampedRect.y, bottom: 'auto' as const, width: clampedRect.w, height: clampedRect.h } : defaultChatFloatStyle())
    : undefined;
  const style = isMobile
    ? { zIndex: Math.max(zIndex, 45), ...(mobileH != null ? { height: `${mobileH}px` } : {}) }
    : { ...baseStyle, zIndex };
  const dialog = (
    <section
      ref={secRef}
      className={`node-side designer-corner is-chat-float${pinned && !isMobile ? ' is-docked-side' : ''}${folded ? ' is-folded' : ''}`}
      aria-label={label}
      style={style}
      onPointerDown={(e) => {
        bringFloatingSurface('chat');
        if (window.innerWidth <= 767) return;
        const head = (e.target as HTMLElement).closest('.side-head');
        if (!head || e.button !== 0 || (e.target as HTMLElement).closest('button') || !secRef.current) return;
        const r = secRef.current.getBoundingClientRect();
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        moveDrag.current = { sx: e.clientX, sy: e.clientY, x: r.left, y: r.top, w: r.width, h: pinned ? Math.min(448, Math.max(280, window.innerHeight - 128)) : r.height, wasPinned: Boolean(pinned) };
      }}
      onPointerMove={(e) => {
        const sh = sheetDrag.current;
        if (sh) {
          const maxH = Math.max(220, window.innerHeight - 104);
          setMobileH(Math.round(Math.min(maxH, Math.max(160, sh.h + (sh.sy - e.clientY)))));
          return;
        }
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
      onPointerUp={() => { moveDrag.current = null; sizeDrag.current = null; sheetDrag.current = null; }}
      onPointerCancel={() => { moveDrag.current = null; sizeDrag.current = null; sheetDrag.current = null; }}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest('.side-head') && !(e.target as HTMLElement).closest('button')) setRect(null);
      }}
    >
      {isMobile && (
        <div
          className="chat-sheet-handle"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize chat height"
          onPointerDown={(e) => {
            if (e.button !== 0 || !secRef.current) return;
            e.stopPropagation();
            const r = secRef.current.getBoundingClientRect();
            secRef.current.setPointerCapture(e.pointerId);
            sheetDrag.current = { sy: e.clientY, h: r.height };
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            setMobileH(null);
          }}
        >
          <span className="chat-sheet-grip" aria-hidden="true" />
        </div>
      )}
      {children}
      {!pinned && !isMobile && (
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
