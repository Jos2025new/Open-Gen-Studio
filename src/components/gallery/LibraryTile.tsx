import { useState, type ReactNode } from 'react';
import {
  Box, Check, Eye, EyeOff, Folder, Palette, Pencil, Shapes, Tag, Trash, UserRound, type LucideIcon,
} from '../ui/icons';
import { setUi, toast, useStore } from '../../store/store';
import { setUserHidden } from '../../store/userHidden';
import { deleteSubject, SUBJECT_KINDS } from '../../engine/actions';
import { isKit, type KitKind } from '../../engine/libraryTypes';
import { kitColors } from '../../engine/activeKit';
import { thumbChoice } from '../../engine/libraryThumb';
import { Swatches, TemplateThumb } from './EntryThumb';
import { selectVisualStyle } from '../../engine/activeStyle';
import { isVisualStyle, styleColors } from '../../engine/styleSpec';
import { subjectAssetIds } from '../../engine/libraryGraph';
import { libraryToDesigner, libraryToStudio } from '../../engine/libraryVersions';
import { kitImageAssetIds, libraryToNodes } from '../../engine/flow/fromLibrary';
import { focusNodes } from '../../engine/flow/selection';
import { KIT_META } from './newKit';
import { hasSections } from '../../engine/librarySections';
import { setStudioBoard } from '../../lib/studioBoard';
import { Button } from '../ui/primitives';
import { AssetMedia } from '../ui/AssetMedia';
import type { Asset, Subject, SubjectKind, Workspace } from '../../engine/types';
import { CardActions, Figures } from './GalleryTiles';
import { CardMenu, MenuConfirm, MenuItem, useTapReveal, type ItemView } from '../ui/PanelControls';
import { ProjectBadge } from '../projects/ProjectIcons';
import { SendToProjectList } from '../projects/SendToProjectMenu';

export type OpenSpace = 'studio' | 'designer' | 'nodes';
export type OpenStyle = (next: 'new' | { id: string; edit?: boolean } | null) => void;

export const SUBJECT_ICONS: Record<SubjectKind, LucideIcon> = {
  character: UserRound,
  object: Shapes,
  product: Tag,
  location: Box,
  style: Palette,
};

export const spaceOf = (w: Workspace): OpenSpace => (w === 'chat' ? 'studio' : w === 'node' ? 'nodes' : 'designer');

export function coverOf(item: Subject, assets: Record<string, Asset>): string | undefined {
  if (!isKit(item)) return item.frontalAssetId ?? item.refAssetIds[0] ?? item.videoAssetId;
  const last = item.versions?.at(-1);
  const ver = last?.id === item.versionId ? last : item.versions?.find((v) => v.id === item.versionId) ?? last;
  const gAssets = (item.graph?.nodes ?? []).map((n) => (n.data.kind === 'asset' ? n.data.assetId ?? undefined : undefined));
  const hasImage = (id?: string): id is string => Boolean(id && assets[id]?.kind === 'image');
  return [item.frontalAssetId, ...gAssets, ...(ver?.assetIds ?? [])].find(hasImage) ?? subjectAssetIds(item).find(hasImage);
}

export const entryRatio = (item: Subject, assets: Record<string, Asset>): number => {
  const a = assets[coverOf(item, assets) ?? ''];
  return a && a.width > 0 && a.height > 0 ? a.width / a.height : 1;
};

export const canOpenNodes = (item: Subject, assets: Record<string, Asset>) => Boolean(item.graph?.nodes.length || kitImageAssetIds(item, assets).length);

export function goSpace(space: OpenSpace) {
  if (space === 'studio') setStudioBoard({ open: true, view: 'designer' });
  setUi({ workspace: space === 'studio' ? 'chat' : space === 'nodes' ? 'node' : 'designer', home: false, space: undefined, omni: false, panel: null });
}

export async function openKitIn(sessionId: string, id: string, space: OpenSpace) {
  const added = space === 'nodes' ? libraryToNodes(sessionId, id).added : [];
  if (space !== 'nodes') await (space === 'studio' ? libraryToStudio : libraryToDesigner)(sessionId, id);
  goSpace(space);
  focusNodes(sessionId, added.map((n) => n.id));
}

export function LibraryTile({ item, view, cells, onOpenKit, onOpenStyle, kitMenu }: { item: Subject; view: ItemView; /** Its columns in a list that has them. */ cells?: ReactNode; onOpenKit: (id: string) => void; onOpenStyle: OpenStyle; kitMenu: (item: Subject, close: () => void) => ReactNode }) {
  const assets = useStore((s) => s.assets), sessionId = useStore((s) => s.activeSessionId), workspace = useStore((s) => s.ui.workspace);
  const usingStyle = useStore((s) => s.composer.styleId === item.id);
  const project = useStore((s) => (item.projectId ? s.projects[item.projectId] : undefined));
  const kit = isKit(item), isStyle = !kit && isVisualStyle(item), cover = coverOf(item, assets), title = kit || isStyle ? item.name : `@${item.name}`;
  const open = () => {
    if (hasSections(item)) onOpenKit(item.id);
    else if (kit) {
      const sp = spaceOf(workspace);
      void openKitIn(sessionId, item.id, sp === 'nodes' && !canOpenNodes(item, assets) ? 'designer' : sp).catch((e) => toast((e as Error).message, 'error'));
    } else if (isStyle) onOpenStyle({ id: item.id });
    else if (cover) setUi({ lightbox: { assetIds: [cover, ...item.refAssetIds], index: 0 } });
  };
  const tap = useTapReveal(open), [confirming, setConfirming] = useState(false), [movingProject, setMovingProject] = useState(false);
  const kindLabel = kit ? KIT_META[item.kind as KitKind].singular : SUBJECT_KINDS.find((k) => k.value === (item.kind ?? 'character'))?.label;
  const KindIcon = kit ? KIT_META[item.kind as KitKind].icon : SUBJECT_ICONS[(item.kind as SubjectKind | undefined) ?? 'character'];
  const hiddenMark = item.userHidden ? <span className="pc-hidden-badge" title="Hidden"><EyeOff size={12} /></span> : null;
  const subRemoveText = `Remove ${title} from the library? Its images stay in Generated.`;
  const menu = <CardMenu label={`More actions for ${title}`} className="pc-hover">{(close) => movingProject
    ? <SendToProjectList kind="subject" ids={[item.id]} currentProjectId={item.projectId} onBack={() => setMovingProject(false)} onDone={() => { setMovingProject(false); close(); }} />
    : kit ? <>
      <MenuItem icon={Folder} onClick={() => setMovingProject(true)}>{project ? `Project: ${project.name}` : 'Move to project'}</MenuItem>
      {kitMenu(item, close)}
    </>
    : confirming ? <MenuConfirm text={subRemoveText} action="Remove" onCancel={() => setConfirming(false)} onConfirm={() => { deleteSubject(item.id); close(); }} />
      : <>
        <MenuItem icon={Folder} onClick={() => setMovingProject(true)}>{project ? `Project: ${project.name}` : 'Move to project'}</MenuItem>
        {isStyle ? <>
          <MenuItem icon={usingStyle ? Check : Palette} selected={usingStyle} onClick={() => { selectVisualStyle(usingStyle ? null : item.id); close(); }}>Use style</MenuItem>
          <MenuItem icon={Pencil} onClick={() => { onOpenStyle({ id: item.id, edit: true }); close(); }}>Edit style</MenuItem>
        </> : null}
        <MenuItem icon={item.userHidden ? Eye : EyeOff} onClick={() => { setUserHidden('subject', [item.id], !item.userHidden); close(); }}>{item.userHidden ? 'Unhide' : 'Hide'}</MenuItem>
        <MenuItem icon={Trash} tone="danger" onClick={() => setConfirming(true)}>{`Remove ${title} from the library`}</MenuItem>
      </>}</CardMenu>;
  const openButton = (className?: string) => (
    <Button size="sm" variant="secondary" className={className} disabled={!kit && !isStyle && !cover} onClick={(e) => { e.stopPropagation(); open(); }}>Open</Button>
  );
  const choice = kit ? thumbChoice(item) : { kind: 'cover' as const }, own = choice.kind !== 'cover';
  const glyphStyle = !cover && !own && (kit || isStyle || view === 'card') && view !== 'tile' ? { display: 'grid', placeItems: 'center', color: 'var(--text-3)' } : undefined;
  // With no image to tell it by, its name shows without the pointer over it, and its colors.
  const colors = !cover ? (kit ? kitColors(item).slice(0, 8) : isStyle ? styleColors(item).slice(0, 8) : []) : [];
  const thumb = choice.kind === 'swatches' ? <Swatches colors={choice.colors} /> : own ? <TemplateThumb item={item} guides={choice.kind === 'guides'} /> : cover ? <AssetMedia assetId={cover} hoverPlay={view !== 'list'} /> : view === 'card' ? <span className="glyph-named">{colors.length ? <span className="glyph-colors">{colors.map((c) => <i key={c} style={{ background: c }} />)}</span> : <KindIcon size={24} />}<small>{title}</small></span> : kit || isStyle ? <KindIcon size={view === 'list' ? 16 : 24} /> : null;
  if (view === 'list') {
    return <div className={`g-tile lib-tile pc-row${item.userHidden ? ' is-hidden-item' : ''}`}>
      <button type="button" className="g-open pc-thumb" style={glyphStyle} aria-label={`Open ${title}`} onClick={open}>{thumb}</button>
      <span className="pc-text"><span className="pc-info-title">{title}</span><span className="pc-info-sub">{item.description || kindLabel}</span></span>
      {project ? <ProjectBadge project={project} compact /> : null}
      {hiddenMark}{cells}<span className="pc-tools">{openButton('pc-go')}{menu}</span>
    </div>;
  }
  const figures = <Figures items={kit
    ? [...(item.graph?.nodes.length ? [[String(item.graph.nodes.length), 'Items'] as [string, string]] : []), [String(item.versions?.length ?? 0), 'Versions']]
    : [[String(item.refAssetIds.length), 'References'], [item.videoAssetId ? '1' : '0', 'Videos'], [kindLabel ?? '', 'Kind']]} />;
  const openCls = `g-open pc-open${!cover && !own && kit ? ' pc-glyph-cover' : ''}`;
  return (
    <div className={`g-tile lib-tile pc-card ${view === 'tile' ? 'pc-tile' : 'pc-fade'}${item.userHidden ? ' is-hidden-item' : ''}${tap.armed ? ' is-armed' : ''}`}>
      <button type="button" className={openCls} style={glyphStyle} aria-label={`Open ${title}`} onPointerDown={tap.onPointerDown} onClick={tap.onClick}>{thumb}</button>
      {hiddenMark}
      <div className={`pc-info${view === 'card' ? ' pc-hover' : ''}`}>
        <span className="pc-info-title">{title}</span>
        {project ? <ProjectBadge project={project} compact /> : null}
        {item.description ? <span className="pc-info-sub">{item.description}</span> : null}
        {figures}
        <CardActions main={openButton()}>{menu}</CardActions>
      </div>
    </div>
  );
}
