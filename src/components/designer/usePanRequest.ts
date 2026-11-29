import { useEffect, type Dispatch, type SetStateAction } from 'react';
import { panOffset } from '../../engine/design/nudge';
import { unprojectViewportDelta, type ViewCamera } from '../../engine/design/viewCoordinates';

/** Arrow keys with nothing picked pan the view (DesignerWorkspace dispatches ogs:pan). */
export function usePanRequest<V extends { x: number; y: number } & ViewCamera>(setView: Dispatch<SetStateAction<V>>): void {
  useEffect(() => {
    const onPan = (e: Event) => {
      const d = (e as CustomEvent<{ ux: number; uy: number; shift: boolean }>).detail;
      setView((v) => {
        const raw = panOffset({ x: 0, y: 0 }, d.ux, d.uy, d.shift);
        const delta = unprojectViewportDelta(raw.x, raw.y, v);
        return { ...v, x: v.x + delta.x, y: v.y + delta.y };
      });
    };
    window.addEventListener('ogs:pan', onPan);
    return () => window.removeEventListener('ogs:pan', onPan);
  }, [setView]);
}
