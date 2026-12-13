import type { Asset } from '../types';

/**
 * The stored images newest first (createdAt), the session's own first when `sessionId` is given, cut at `limit` with the
 * count left over, so a list can end in «More…» instead of silently dropping the rest (Color panel, Change object).
 */
export function newestImages(assets: Readonly<Record<string, Asset>>, limit: number, sessionId?: string): { list: Asset[]; more: number } {
  const all = Object.values(assets).filter((a) => a.kind === 'image' && a.stored !== false)
    .sort((a, b) => (sessionId ? Number(b.sessionId === sessionId) - Number(a.sessionId === sessionId) : 0) || (b.createdAt ?? 0) - (a.createdAt ?? 0));
  const n = Math.max(0, limit);
  return { list: all.slice(0, n), more: Math.max(0, all.length - n) };
}
