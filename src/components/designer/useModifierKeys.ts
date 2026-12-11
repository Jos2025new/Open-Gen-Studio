import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Mods } from '../../engine/design/modifierGate';

export function isEditableTarget(target: EventTarget | null, includeSelect = false): boolean {
  const t = target as HTMLElement | null;
  if (!t) return false;
  if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || (includeSelect && t.tagName === 'SELECT')) return true;
  if (t.isContentEditable) return true;
  for (let cur: Element | null = t instanceof Element ? t : null; cur; cur = cur.parentElement) {
    const ce = (cur as HTMLElement).contentEditable ?? cur.getAttribute('contenteditable');
    if (ce === 'false') return false;
    if (ce === 'true' || ce === '' || ce === 'plaintext-only') return true;
  }
  return false;
}

/**
 * Shift, Alt, Ctrl and Space held right now. `shift`, `alt` and `space` re-render; `held` is always current and does not.
 * Everything is released when the window loses focus, so a key let go elsewhere is not left pressed.
 */
export function useModifierKeys(insideRef: RefObject<boolean>): { shift: boolean; alt: boolean; space: boolean; held: RefObject<Mods> } {
  const [shift, setShift] = useState(false);
  const [alt, setAlt] = useState(false);
  const [space, setSpace] = useState(false);
  const held = useRef<Mods>({ shift: false, alt: false, ctrl: false });
  useEffect(() => {
    const set = (e: KeyboardEvent, on: boolean) => {
      if (e.key === 'Shift') { held.current = { ...held.current, shift: on }; setShift(on); }
      else if (e.key === 'Alt') { held.current = { ...held.current, alt: on }; setAlt(on); }
      else if (e.key === 'Control' || e.key === 'Meta') held.current = { ...held.current, ctrl: on };
      else if (e.code === 'Space') {
        if (on && isEditableTarget(e.target)) return;
        if (on) e.preventDefault();
        setSpace(on);
      }
    };
    const onDown = (e: KeyboardEvent) => { if (insideRef.current) set(e, true); };
    const onUp = (e: KeyboardEvent) => set(e, false);
    const onBlur = () => { held.current = { shift: false, alt: false, ctrl: false }; setShift(false); setAlt(false); setSpace(false); };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [insideRef]);
  return { shift, alt, space, held };
}
