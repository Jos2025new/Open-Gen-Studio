import type { DesignDoc, Layer, LayerGroup } from '../types';
import { uid } from '../../lib/id';
import { getDoc, mutateDoc } from './actions';
import { partitionLayersByPage } from './pageOps';
import { pagesOf } from './pages';
import { useLayerSelection } from './selection';

/*
 * Layer folders. A group is a name over a run of layers (each layer says its groupId). Its eye and lock act on every
 * layer in it, and clicking it selects them all, so the Edit tool moves them together. Rendering, export and every
 * tool keep working layer by layer: nothing else needs to know about groups.
 */

export function groupMembers(doc: DesignDoc, groupId: string): Layer[] {
  return doc.layers.filter((l) => l.groupId === groupId);
}

/** Groups that still have layers (a group whose layers were all deleted or moved out is gone). */
export function liveGroups(doc: DesignDoc): LayerGroup[] {
  return (doc.groups ?? []).filter((g) => doc.layers.some((l) => l.groupId === g.id));
}

/** Put these layers in a new group; they are gathered next to each other where the topmost one was. One undo step. */
export function groupLayers(sessionId: string, docId: string, ids: string[], name?: string, minLayers = 2): string | null {
  const doc = getDoc(sessionId, docId);
  if (!doc) return null;
  const set = new Set(ids);
  const members = doc.layers.filter((l) => set.has(l.id));
  if (members.length < minLayers) return null;
  const group: LayerGroup = { id: uid('grp'), name: name?.trim() || `Group ${liveGroups(doc).length + 1}` };
  const top = Math.max(...members.map((l) => doc.layers.indexOf(l)));
  const before = doc.layers.slice(0, top + 1).filter((l) => !set.has(l.id));
  const after = doc.layers.slice(top + 1);
  const grouped = members.map((l) => ({ ...l, groupId: group.id }));
  mutateDoc(sessionId, docId, (d) => ({ ...d, updatedAt: Date.now(), groups: [...liveGroups(d), group], layers: [...before, ...grouped, ...after] }));
  return group.id;
}

export function ungroup(sessionId: string, docId: string, groupId: string): void {
  mutateDoc(sessionId, docId, (d) => ({ ...d, updatedAt: Date.now(), groups: (d.groups ?? []).filter((g) => g.id !== groupId), layers: d.layers.map((l) => (l.groupId === groupId ? { ...l, groupId: undefined } : l)) }));
}

/**
 * Organize every layer into one LayerGroup per Page (named after each page), ordered by page.
 * Single pass over `partitionLayersByPage`, preserves FX layers above the grouped stack and preserves
 * existing group `collapsed` state by page name. Single undo step. Returns created group ids.
 */
export function groupLayersByPage(sessionId: string, docId: string): string[] {
  const doc = getDoc(sessionId, docId);
  if (!doc || !doc.layers.length) return [];
  const pages = pagesOf(doc);
  if (!pages.length) return [];

  const byPage = partitionLayersByPage(doc.layers, pages);
  const ownerByLayerId = new Map<string, string>();
  const bestCount = new Map<string, number>();
  for (const pg of pages) {
    for (const part of byPage.get(pg.id) ?? []) {
      const weight = part.type === 'vector' ? (part.shapes.length + (part.strokes?.length ?? 0)) : 1;
      if (weight > (bestCount.get(part.id) ?? 0)) {
        bestCount.set(part.id, weight);
        ownerByLayerId.set(part.id, pg.id);
      }
    }
  }

  const collapsedByName = new Map<string, boolean>();
  for (const g of doc.groups ?? []) {
    if (g.collapsed) collapsedByName.set(g.name, true);
  }

  const createdGroups: LayerGroup[] = [];
  const orderedLayers: Layer[] = [];
  const ungroupedNonFx = doc.layers
    .filter((l) => l.type !== 'fx' && !ownerByLayerId.has(l.id))
    .map((l) => ({ ...l, groupId: undefined }));
  const fxLayers = doc.layers
    .filter((l) => l.type === 'fx')
    .map((l) => ({ ...l, groupId: undefined }));

  orderedLayers.push(...ungroupedNonFx);

  // Place Page 1 at the top of the Layers panel (layers are stored bottom → top).
  for (let i = pages.length - 1; i >= 0; i--) {
    const pg = pages[i];
    const members = doc.layers.filter((l) => ownerByLayerId.get(l.id) === pg.id);
    if (!members.length) continue;
    const name = pg.name || `Page ${i + 1}`;
    const grp: LayerGroup = {
      id: uid('grp'),
      name,
      ...(collapsedByName.get(name) ? { collapsed: true } : {}),
    };
    createdGroups.push(grp);
    for (const m of members) orderedLayers.push({ ...m, groupId: grp.id });
  }

  // Keep global/adjustment FX layers above the grouped content so their effect stays intact.
  orderedLayers.push(...fxLayers);

  if (!createdGroups.length) return [];
  mutateDoc(sessionId, docId, (d) => ({
    ...d,
    updatedAt: Date.now(),
    groups: createdGroups,
    layers: orderedLayers,
  }));
  return createdGroups.map((g) => g.id);
}

/** Show or hide, lock or unlock every layer of the group. */
export function setGroupFlag(sessionId: string, docId: string, groupId: string, flag: 'visible' | 'locked', value: boolean): void {
  // Hiding (or locking) the group remembers which layers already were; showing (or unlocking) it leaves those as they
  // were, so a layer hidden on purpose inside the folder does not come back.
  const keyOf = flag === 'visible' ? 'keptHidden' : 'keptLocked';
  const turningOff = flag === 'visible' ? !value : value;
  mutateDoc(sessionId, docId, (d) => {
    const group = (d.groups ?? []).find((g) => g.id === groupId);
    const members = d.layers.filter((l) => l.groupId === groupId);
    const already = members.filter((l) => (flag === 'visible' ? !l.visible : l.locked)).map((l) => l.id);
    const kept = new Set(turningOff ? already : group?.[keyOf] ?? []);
    return {
      ...d,
      updatedAt: Date.now(),
      groups: (d.groups ?? []).map((g) => (g.id === groupId ? { ...g, [keyOf]: turningOff ? already : undefined } : g)),
      layers: d.layers.map((l) => (l.groupId === groupId && (turningOff || !kept.has(l.id)) ? { ...l, [flag]: value } : l)),
    };
  });
}

export function patchGroup(sessionId: string, docId: string, groupId: string, patch: Partial<Pick<LayerGroup, 'name' | 'collapsed'>>, record = true): void {
  mutateDoc(sessionId, docId, (d) => ({ ...d, groups: (d.groups ?? []).map((g) => (g.id === groupId ? { ...g, ...patch } : g)) }), { record });
}

/** Select every layer of the group (the topmost becomes active), so Edit, Align and Transform act on all of them. */
export function selectGroup(doc: DesignDoc, groupId: string): string | null {
  const ids = groupMembers(doc, groupId).map((l) => l.id);
  if (!ids.length) return null;
  useLayerSelection.setState((s) => ({ byDoc: { ...s.byDoc, [doc.id]: ids } }));
  return ids[ids.length - 1];
}
