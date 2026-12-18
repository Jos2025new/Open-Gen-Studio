import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft } from './icons';

/*
 * Dropdowns align their right edge with the trigger's chevron and open below,
 * flipping above when needed. Other panels retain their explicit placement.
 */

export type Placement = 'top-start' | 'top-center' | 'bottom-start' | 'bottom-center' | 'right-start' | 'right-end' | 'left-start';

const GAP = 8;
const MARGIN = 8;

/** Choose the side that fits the whole panel; if neither fits, give it the larger scrollable area. */
export function openPopoverAbove(placement: Placement, above: number, below: number, contentH: number): boolean {
  const prefersBelow = placement === 'bottom-start' || placement === 'bottom-center';
  if (prefersBelow) return below < contentH && above > below;
  return above >= contentH || (below < contentH && above >= below);
}

/** Keep a popover within its available horizontal bounds, including narrow panels. */
export function boundPopoverWidth(requested: number, left: number, right: number): number {
  return Math.min(requested, Math.max(0, right - left));
}

/** Left limit of a start-aligned popover: the anchor's left edge while the full width fits to its right; otherwise it
 *  slides left (never past the boundary) instead of shrinking into a sliver beside the edge. */
export function startAlignedBound(anchorLeft: number, width: number, left: number, right: number): number {
  return Math.max(left, Math.min(anchorLeft, right - width));
}

export function boundPopoverLeft(preferred: number, width: number, left: number, right: number): number {
  return Math.max(left, Math.min(preferred, right - width));
}

// Open popovers, oldest first. Lets nested popovers keep their parents open.
const stack: Array<{ id: number; el: () => HTMLElement | null; anchor: () => HTMLElement | null }> = [];
let seq = 0;

interface PopoverProps {
  open: boolean;
  anchor: RefObject<HTMLElement | null>;
  onClose: () => void;
  placement?: Placement;
  /** 'content': the box takes its own width (CSS) and is placed by what it measures. */
  width?: number | 'content';
  align?: 'start' | 'end';
  /** Start-aligned only: near the boundary, 'slide' keeps the full width by moving left; the default narrows beside the anchor. */
  edge?: 'narrow' | 'slide';
  boundarySelector?: string;
  /** Opens clear of this ancestor of the anchor instead of the anchor itself (a button low in a tall box). */
  clearOf?: string;
  /** Render as a native mobile bottom sheet when viewport <= 767px (defaults to true for width >= 240). */
  mobileSheet?: boolean;
  className?: string;
  label?: string;
  children: ReactNode;
}

export function Popover({ open, anchor, onClose, placement = 'top-start', width = 300, align = 'end', edge = 'narrow', boundarySelector, clearOf, mobileSheet, className, label, children }: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const hadRectRef = useRef(false);
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden' });
  const [isSheet, setIsSheet] = useState(false);
  const isSheetRef = useRef(false);
  const useSheet = mobileSheet ?? (typeof width === 'number' && width >= 240);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const place = useCallback(() => {
    const a = anchor.current;
    const el = ref.current;
    if (!a || !el) return;
    if (!a.isConnected || a.closest('.is-hidden')) {
      onCloseRef.current();
      return;
    }
    const r = a.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const hasBox = r.width > 0 || r.height > 0;
    if (hasBox) hadRectRef.current = true;
    if ((!hasBox && hadRectRef.current) || (hasBox && (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw))) {
      onCloseRef.current();
      return;
    }
    const scrollHost = a.closest('.modular-stack, .layers-panel, .side-panel');
    if (hasBox && scrollHost) {
      const sr = scrollHost.getBoundingClientRect();
      if (sr.width > 0 && sr.height > 0 && (r.bottom < sr.top || r.top > sr.bottom)) {
        onCloseRef.current();
        return;
      }
    }
    const nextSheet = Boolean(useSheet && vw <= 767);
    isSheetRef.current = nextSheet;
    setIsSheet(nextSheet);
    if (nextSheet) {
      const next: CSSProperties = { visibility: 'visible' };
      const parent = a.closest('.popover');
      if (parent) {
        const z = typeof getComputedStyle === 'function' ? getComputedStyle(parent).zIndex : (parent as HTMLElement).style.zIndex;
        next.zIndex = (Number.parseInt(z, 10) || 140) + 2;
      } else {
        next.zIndex = 140;
      }
      setStyle(next);
      return;
    }
    const fit = width === 'content';
    const box = a.closest(boundarySelector ?? '[data-pop-bound], .side-panel, .results-popover, .model-list, .agent-model-pop')?.getBoundingClientRect();
    const lo = Math.max(MARGIN, box?.left ?? 0);
    const hi = Math.min(vw - MARGIN, box?.right ?? vw);
    const start = align === 'start' && placement !== 'right-start' && placement !== 'right-end' && placement !== 'left-start' ? (edge === 'slide' ? startAlignedBound(r.left, fit ? el.offsetWidth : width, lo, hi) : Math.max(lo, Math.min(r.left, hi))) : lo;
    const w = boundPopoverWidth(fit ? el.offsetWidth : width, start, hi);
    const contentH = el.scrollHeight;
    const next: CSSProperties = { ...(fit ? { maxWidth: Math.max(0, hi - start) } : { width: w }), visibility: 'visible' };
    if (placement === 'right-start') {
      // Beside the anchor, aligned to its top (a rail's flyout).
      next.left = Math.max(MARGIN, Math.min(r.right + GAP, vw - w - MARGIN));
      next.top = Math.max(MARGIN, Math.min(r.top, vh - contentH - MARGIN));
      next.maxHeight = vh - next.top - MARGIN;
    } else if (placement === 'left-start') {
      next.left = Math.max(MARGIN, Math.min(r.left - w - GAP, vw - w - MARGIN));
      next.top = Math.max(MARGIN, Math.min(r.top, vh - contentH - MARGIN));
      next.maxHeight = vh - next.top - MARGIN;
    } else if (placement === 'right-end') {
      next.left = Math.max(MARGIN, Math.min(r.right + GAP, vw - w - MARGIN));
      next.bottom = Math.max(MARGIN, vh - r.bottom);
      next.maxHeight = r.bottom - MARGIN;
    } else {
      const left = placement === 'bottom-center' || placement === 'top-center' ? r.left + (r.width - w) / 2 : align === 'start' ? r.left : r.right - w;
      next.left = boundPopoverLeft(left, w, start, hi);
      const top = (clearOf ? a.closest(clearOf)?.getBoundingClientRect().top : undefined) ?? r.top;
      const above = top - GAP - MARGIN;
      const below = vh - r.bottom - GAP - MARGIN;
      const openAbove = openPopoverAbove(placement, above, below, contentH);
      if (openAbove) {
        next.bottom = vh - top + GAP;
        next.maxHeight = above;
      } else {
        next.top = r.bottom + GAP;
        next.maxHeight = below;
      }
    }
    // A popover opened from inside another (or a space mobile sheet) stacks above it.
    const parent = a.closest('.popover, .space-mobile-sheet');
    if (parent) {
      const fallback = parent.classList.contains('space-mobile-sheet') ? 125 : 100;
      const z = typeof getComputedStyle === 'function' ? getComputedStyle(parent).zIndex : (parent as HTMLElement).style.zIndex;
      next.zIndex = (Number.parseInt(z, 10) || fallback) + (useSheet ? 2 : 1);
    }
    setStyle(next);
  }, [anchor, placement, width, align, edge, boundarySelector, clearOf, useSheet]);

  useLayoutEffect(() => {
    if (!open) {
      hadRectRef.current = false;
      return;
    }
    place();
    const el = ref.current;
    const a = anchor.current;
    const ro = new ResizeObserver(() => place());
    if (el) ro.observe(el);
    if (a) ro.observe(a);
    const strip = a?.closest('.contextual-action-strip') as HTMLElement | null;
    const mo = strip ? new MutationObserver(() => place()) : null;
    if (strip && mo) mo.observe(strip, { attributes: true, attributeFilter: ['style', 'class'] });
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      ro.disconnect();
      mo?.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place, anchor]);

  useEffect(() => {
    if (!open) return;
    const anchorEl = anchor.current;
    anchorEl?.setAttribute('data-popover-open', '');
    const id = ++seq;
    stack.push({ id, el: () => ref.current, anchor: () => anchor.current });
    const onPointer = (e: PointerEvent) => {
      const t = e.target as Node;
      const idx = stack.findIndex((s) => s.id === id);
      if (idx < 0) return;
      if (isSheetRef.current && idx !== stack.length - 1) return;
      // Inside this popover, its anchor, or any popover opened after it: keep open.
      for (const s of stack.slice(idx)) {
        if (s.el()?.contains(t) || (s.id === id && s.anchor()?.contains(t))) return;
      }
      const wasSheet = isSheetRef.current;
      if (wasSheet && (t as Element | null)?.classList?.contains('popover-scrim')) {
        e.preventDefault();
        e.stopPropagation();
      }
      onCloseRef.current();
      if (wasSheet) {
        const swallow = (ev: MouseEvent) => { ev.preventDefault(); ev.stopPropagation(); };
        document.addEventListener('click', swallow, { capture: true, once: true });
        window.setTimeout(() => document.removeEventListener('click', swallow, true), 0);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (stack[stack.length - 1]?.id !== id) return;
      if (document.querySelector('.cmd-palette')) return;
      if ((e.target as HTMLElement | null)?.tagName === 'SELECT') return;
      e.preventDefault();
      e.stopPropagation();
      onCloseRef.current();
      anchor.current?.focus();
    };
    const onWheel = (e: WheelEvent) => {
      const t = e.target as Node | null;
      const idx = stack.findIndex((s) => s.id === id);
      if (idx < 0) return;
      if (t) {
        for (const s of stack.slice(idx)) {
          if (s.el()?.contains(t)) return;
        }
      }
      onCloseRef.current();
    };
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('wheel', onWheel, { capture: true, passive: true });
    return () => {
      anchorEl?.removeAttribute('data-popover-open');
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('wheel', onWheel, true);
      const i = stack.findIndex((s) => s.id === id);
      if (i >= 0) stack.splice(i, 1);
    };
  }, [open, anchor]);

  if (!open) return null;
  return createPortal(
    <>
      {isSheet ? (
        <div
          className="popover-scrim"
          aria-hidden="true"
          style={style.zIndex ? { zIndex: Number(style.zIndex) - 1 } : undefined}
        />
      ) : null}
      <div
        ref={ref}
        role="dialog"
        aria-label={label}
        className={`popover ${className ?? ''}${isSheet ? ' is-mobile-sheet' : ''}`}
        style={style}
        data-placement={isSheet ? 'sheet' : placement}
      >
        {isSheet ? <div className="popover-sheet-handle" aria-hidden="true" /> : null}
        {children}
      </div>
    </>,
    document.body,
  );
}

export function usePopover<T extends HTMLElement = HTMLButtonElement>() {
  const ref = useRef<T>(null);
  const [open, setOpen] = useState(false);
  const toggle = useCallback(() => setOpen((o) => !o), []);
  const close = useCallback(() => setOpen(false), []);
  return useMemo(() => ({ ref, open, setOpen, toggle, close }), [open, toggle, close]);
}

export function PopoverHeader({ title, sub, right, onBack, backSide = 'left', backLabel = 'Back' }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; onBack?: () => void; backSide?: 'left' | 'right'; backLabel?: string }) {
  const backBtn = onBack ? (
    <button type="button" className={`icon-btn icon-btn-sm pop-head-back${backSide === 'right' ? ' is-right' : ''}`} aria-label={backLabel} title={backLabel} onClick={onBack}>
      <ArrowLeft size={14} aria-hidden="true" />
    </button>
  ) : null;
  return (
    <div className="pop-head">
      {backSide === 'left' && backBtn}
      <div className="pop-head-text">
        <div className="pop-title">{title}</div>
        {sub ? <div className="pop-sub">{sub}</div> : null}
      </div>
      {right}
      {backSide === 'right' && backBtn}
    </div>
  );
}
