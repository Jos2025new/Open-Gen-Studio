/**
 * Keyboard moves in a menu (ContextMenuShell, MenuSub): the index the arrow lands on from `current`, skipping disabled
 * items and wrapping around. `current` -1 (nothing focused) lands on the first enabled item going down, the last going up.
 * Returns -1 when no item can take focus.
 */
export function nextMenuIndex(disabled: readonly boolean[], current: number, dir: 1 | -1): number {
  const n = disabled.length;
  if (!n) return -1;
  let i = current < 0 ? (dir === 1 ? -1 : n) : current;
  for (let step = 0; step < n; step++) {
    i = (i + dir + n) % n;
    if (!disabled[i]) return i;
  }
  return -1;
}

/** The items of one menu level (not those of its open submenus), in order. */
export function menuItemsOf(menu: Element): HTMLElement[] {
  return Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]')).filter((el) => el.parentElement?.closest('[role="menu"]') === menu);
}

/** Moves focus by one item in the menu that holds the focused element (or `menu` when focus is outside it). */
export function moveMenuFocus(menu: Element, dir: 1 | -1): void {
  const active = document.activeElement as HTMLElement | null;
  const level = (active && menu.contains(active) ? active.closest('[role="menu"]') : null) ?? menu;
  const items = menuItemsOf(level), at = nextMenuIndex(items.map((el) => (el as HTMLButtonElement).disabled === true), active ? items.indexOf(active) : -1, dir);
  if (at >= 0) items[at].focus();
}
