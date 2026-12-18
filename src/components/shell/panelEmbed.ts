import { createContext, useContext } from 'react';
import { useStore } from '../../store/store';

/** True when a panel (Sessions, Library) is shown as a section inside Home rather than as a drawer. */
export const PanelEmbed = createContext(false);

/** True when a panel is embedded inside a compact mobile sheet (hides drawer chrome without forcing desktop expanded layout). */
export const PanelCompact = createContext(false);

/** Embedded panels always use the full-view layout and never touch the drawer's own expanded state. */
export function usePanelExpanded(): { expanded: boolean; embedded: boolean } {
  const embedded = useContext(PanelEmbed);
  const compact = useContext(PanelCompact);
  const stored = useStore((s) => s.ui.panelExpanded);
  return { expanded: compact ? false : embedded || stored, embedded: embedded || compact };
}
