import { useEffect, type RefObject } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const dialogStack: HTMLElement[] = [];

function visibleFocusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null);
}

/** Moves focus into a modal dialog on open, traps Tab/Shift+Tab inside the topmost modal (or its active popover), and restores focus on close. */
export function useDialogFocus(
  open: boolean,
  dialogRef: RefObject<HTMLElement | null>,
  restoreRef?: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const el = dialogRef.current;
    if (el) {
      const existing = dialogStack.indexOf(el);
      if (existing >= 0) dialogStack.splice(existing, 1);
      dialogStack.push(el);
      const first = visibleFocusables(el)[0];
      (first ?? el).focus({ preventScroll: true });
    }

    const onKeyDown = (e: KeyboardEvent) => {
      const cur = dialogRef.current;
      if (e.key !== 'Tab' || !cur) return;
      if (dialogStack.length > 0 && dialogStack[dialogStack.length - 1] !== cur) return;
      const active = document.activeElement;
      const activePop = active instanceof HTMLElement ? active.closest<HTMLElement>('.popover') : null;
      const scope = activePop ?? cur;
      const items = visibleFocusables(scope);
      if (!items.length) {
        e.preventDefault();
        cur.focus({ preventScroll: true });
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey) {
        if (active === first || !scope.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !scope.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      if (el) {
        const idx = dialogStack.lastIndexOf(el);
        if (idx >= 0) dialogStack.splice(idx, 1);
      }
      const fallback = restoreRef?.current;
      const target = prev && prev !== document.body && prev.isConnected ? prev : fallback;
      if (target && target.isConnected) target.focus({ preventScroll: true });
    };
  }, [open, dialogRef, restoreRef]);
}
