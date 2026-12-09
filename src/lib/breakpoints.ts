import { useEffect, useState } from 'react';

/** Single source of truth for responsive tiers across shell and Designer. */
export const MOBILE_MAX = 767;
export const TABLET_MAX = 1099;

export type ViewportTier = 'mobile' | 'tablet' | 'desktop';

export function getViewportTier(width?: number): ViewportTier {
  if (width !== undefined) {
    if (width <= MOBILE_MAX) return 'mobile';
    if (width <= TABLET_MAX) return 'tablet';
    return 'desktop';
  }
  if (typeof window !== 'undefined') {
    if (window.matchMedia?.(`(max-width: ${MOBILE_MAX}px)`).matches) return 'mobile';
    if (window.matchMedia?.(`(min-width: ${MOBILE_MAX + 1}px) and (max-width: ${TABLET_MAX}px)`).matches) return 'tablet';
    if (window.innerWidth <= MOBILE_MAX) return 'mobile';
    if (window.innerWidth <= TABLET_MAX) return 'tablet';
  }
  return 'desktop';
}

export function useViewportTier(): ViewportTier {
  const [tier, setTier] = useState<ViewportTier>(() => getViewportTier());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = () => setTier(getViewportTier());
    const mMobile = window.matchMedia?.(`(max-width: ${MOBILE_MAX}px)`);
    const mTablet = window.matchMedia?.(`(min-width: ${MOBILE_MAX + 1}px) and (max-width: ${TABLET_MAX}px)`);
    mMobile?.addEventListener('change', sync);
    mTablet?.addEventListener('change', sync);
    window.addEventListener('resize', sync);
    sync();
    return () => {
      mMobile?.removeEventListener('change', sync);
      mTablet?.removeEventListener('change', sync);
      window.removeEventListener('resize', sync);
    };
  }, []);

  return tier;
}

/** Shared coordination bus so tablet overlays (sidebar vs Designer inspector) stay mutually exclusive. */
export type TabletOverlayKind = 'sidebar' | 'inspector';
const OVERLAY_OPEN_EVENT = 'ogs:tablet-overlay-open';

export function notifyOverlayOpen(kind: TabletOverlayKind): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<TabletOverlayKind>(OVERLAY_OPEN_EVENT, { detail: kind }));
}

export function onOtherOverlayOpen(self: TabletOverlayKind, handler: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onEvent = (e: Event) => {
    const kind = (e as CustomEvent<TabletOverlayKind | undefined>).detail;
    if (kind && kind !== self) handler();
  };
  window.addEventListener(OVERLAY_OPEN_EVENT, onEvent);
  return () => window.removeEventListener(OVERLAY_OPEN_EVENT, onEvent);
}
