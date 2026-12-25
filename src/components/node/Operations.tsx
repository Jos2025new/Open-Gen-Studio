import { memo, useRef, useState } from 'react';
import { NodeToolbar, Position, useStore as useRfStore, type Node, type NodeProps } from '@xyflow/react';
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalDistributeCenter,
  AlignStartHorizontal, AlignStartVertical, AlignVerticalDistributeCenter, ChevronDown, ChevronRight, ClipboardCopy,
  Group, Library, Scissors, Trash, Ungroup, X,
} from '../ui/icons';
import { alignNodes, copyNodes, cutNodes, DEFAULT_GROUP_BOUNDS, groupNodes, renameGroup, resizeGroup, setGroupColor, ungroup, wholeGroup, type AlignMode, type AlignTo, type Sizes } from '../../engine/flow/arrange';
import { deleteNodes } from '../../engine/flow/actions';
import { useDeleteRequestContext, type DeleteRequestOptions } from './LinkBar';
import type { Graph, GraphGroup } from '../../engine/types';
import { toast } from '../../store/store';
import { Popover, usePopover } from '../ui/Popover';
import { SaveToLibrary } from '../gallery/SaveToLibrary';
import { ProblemBadge } from './CanvasNotices';

const ALIGN: Array<{ id: AlignMode; label: string; icon: typeof AlignStartVertical }> = [
  { id: 'left', label: 'Left edges', icon: AlignStartVertical },
  { id: 'center', label: 'Centers', icon: AlignCenterVertical },
  { id: 'right', label: 'Right edges', icon: AlignEndVertical },
  { id: 'top', label: 'Top edges', icon: AlignStartHorizontal },
  { id: 'middle', label: 'Middles', icon: AlignCenterHorizontal },
  { id: 'bottom', label: 'Bottom edges', icon: AlignEndHorizontal },
  { id: 'distribute-h', label: 'Distribute horizontally', icon: AlignHorizontalDistributeCenter },
  { id: 'distribute-v', label: 'Distribute vertically', icon: AlignVerticalDistributeCenter },
];

function SaveNodesBtn({ sessionId, group, nodeIds, cls = '', onSaved }: { sessionId: string; group?: GraphGroup; nodeIds: string[]; cls?: string; onSaved?: () => void }) {
  const pop = usePopover();
  return <>
    <button ref={pop.ref} type="button" className={`nt-btn ${cls} ${pop.open ? 'is-open' : ''}`} onClick={pop.toggle}><Library size={13} /> Save to Library</button>
    <Popover open={pop.open} anchor={pop.ref} onClose={pop.close} width={300} label="Save to Library">
      <SaveToLibrary space="nodes" sessionId={sessionId} group={group} nodeIds={nodeIds} onDone={() => { pop.close(); onSaved?.(); }} />
    </Popover>
  </>;
}

/**
 * Several nodes selected: "Operations ▾" over them, in the same bar as a node's tools; it opens only on click into
 * Group (or Ungroup) · Align › (its options show on hover, with what to align to) · copy · cut · delete.
 */
export function Operations({ sessionId, graph, ids, sizes, onSelect, onDelete }: { sessionId: string; graph: Graph; ids: string[]; sizes: Sizes; onSelect: (ids: string[]) => void; onDelete?: (ids: string[], edgeIds?: string[], beforeDelete?: () => void, options?: DeleteRequestOptions) => void }) {
  const [open, setOpen] = useState(false);
  const [align, setAlign] = useState(false);
  const [to, setTo] = useState<AlignTo>('selection');
  const contextDelete = useDeleteRequestContext();
  if (ids.length < 2) return null;
  const group = wholeGroup(graph, ids);
  const requestDelete = onDelete ?? contextDelete;
  return (
    <NodeToolbar nodeId={ids} isVisible position={Position.Top} offset={14}>
      <div className="nt-bar ops-bar nodrag">
        {!open ? (
          <button type="button" className="nt-btn" onClick={() => setOpen(true)}>
            Operations · {ids.length} <ChevronDown size={13} />
          </button>
        ) : (
          <>
            {group ? (
              <button type="button" className="nt-btn" data-tip="Ctrl+Shift+G" onClick={() => ungroup(sessionId, group.id)}>
                <Ungroup size={13} /> {'detachedOutputs' in group ? 'Reattach outputs' : 'Ungroup'}
              </button>
            ) : (
              <button type="button" className="nt-btn" data-tip="Ctrl+G" onClick={() => groupNodes(sessionId, ids)}>
                <Group size={13} /> Group
              </button>
            )}
            <div className="ops-align" onMouseEnter={() => setAlign(true)} onMouseLeave={() => setAlign(false)}>
              <button type="button" className={`nt-btn ${align ? 'is-open' : ''}`} onClick={() => setAlign((v) => !v)}>
                <AlignStartVertical size={13} /> Align <ChevronRight size={12} />
              </button>
              {align ? (
                <div className="ops-sub nt-bar">
                  {ALIGN.map((a) => (
                    <button key={a.id} type="button" className="nt-btn ops-row" disabled={a.id.startsWith('distribute') && ids.length < 3} onClick={() => alignNodes(sessionId, ids, a.id, to, sizes)}>
                      <a.icon size={13} /> {a.label}
                    </button>
                  ))}
                  <div className="ops-to">
                    <span>Relative to</span>
                    {(['selection', 'first'] as const).map((t) => (
                      <button key={t} type="button" className={`nt-btn ${to === t ? 'is-open' : ''}`} aria-pressed={to === t} onClick={() => setTo(t)}>
                        {t === 'selection' ? 'Selection' : 'First selected'}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
            <span className="nt-sep" />
            <button type="button" className="nt-btn nt-icon" aria-label="Copy" data-tip="Copy (Ctrl+C)" onClick={() => toast(`Copied ${copyNodes(sessionId, ids)} nodes · Ctrl+V to paste`, 'success')}>
              <ClipboardCopy size={14} />
            </button>
            <button type="button" className="nt-btn nt-icon" aria-label="Cut" data-tip="Cut (Ctrl+X)" onClick={() => { if (requestDelete) requestDelete(ids, [], () => { copyNodes(sessionId, ids); onSelect([]); }); else { cutNodes(sessionId, ids); onSelect([]); } }}>
              <Scissors size={14} />
            </button>
            <button type="button" className="nt-btn nt-icon nt-danger" aria-label="Delete" data-tip="Delete" onClick={() => { if (requestDelete) requestDelete(ids, [], () => { onSelect([]); }, { confirm: true }); else { deleteNodes(sessionId, ids); onSelect([]); } }}>
              <Trash size={14} />
            </button>
            <span className="nt-sep" />
            <SaveNodesBtn sessionId={sessionId} group={group} nodeIds={ids} onSaved={() => setOpen(false)} />
            <span className="nt-sep" />
            <button type="button" className="nt-btn nt-icon" aria-label="Close" data-tip="Close" onClick={() => { setOpen(false); setAlign(false); }}>
              <X size={13} />
            </button>
          </>
        )}
      </div>
    </NodeToolbar>
  );
}

const COLORS = [undefined, '#d8ff3a', '#5ec8ff', '#b892ff', '#ff7ab6', '#ffc25e', '#86e3a5'];

export type GroupFlowNode = Node<{ group: GraphGroup; sessionId: string; collapsed: boolean; problems: number; hasErrors?: boolean; empty?: boolean; toggle(groupId: string): void }, 'group'>;

/**
 * A group as a container on the canvas: a frame behind its nodes, sized from them (it follows them as they move).
 * Dragging it — also in hand mode — moves everything inside. Title: double-click to rename; the dot sets an
 * optional background color (none by default).
 */
export const GroupNode = memo(function GroupNode({ data, selected }: NodeProps<GroupFlowNode>) {
  const { group, sessionId, collapsed, problems, hasErrors, empty, toggle } = data;
  const [editing, setEditing] = useState(false);
  const [palette, setPalette] = useState(false);
  const [preview, setPreview] = useState<{ w: number; h: number } | null>(null);
  const drag = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const zoom = useRfStore((s) => s.transform[2]) || 1;
  const base = group.bounds ?? DEFAULT_GROUP_BOUNDS;
  const sizeAt = (e: React.PointerEvent) => ({
    w: Math.max(160, Math.round(drag.current!.w + (e.clientX - drag.current!.x) / zoom)),
    h: Math.max(100, Math.round(drag.current!.h + (e.clientY - drag.current!.y) / zoom)),
  });
  const frameStyle = {
    ...(!collapsed && group.color ? { background: `color-mix(in srgb, ${group.color} 10%, transparent)`, borderColor: `color-mix(in srgb, ${group.color} 55%, transparent)` } : {}),
    ...(preview ? { width: preview.w, height: preview.h } : {}),
  };
  return (
    <div className={`group-frame ${selected ? 'is-selected' : ''}${collapsed ? ' is-collapsed' : ''}`} style={Object.keys(frameStyle).length ? frameStyle : undefined}>
      <div className="group-head">
        <button type="button" className="nt-btn nodrag" aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand group' : 'Collapse group'} data-tip={collapsed ? 'Expand group' : 'Collapse group'}
          onClick={() => toggle(group.id)}>
          {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
        </button>
        {editing ? (
          <input
            autoFocus
            className="group-title nodrag"
            defaultValue={group.title}
            onBlur={(e) => { renameGroup(sessionId, group.id, e.target.value); setEditing(false); }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              if (e.key === 'Escape') setEditing(false);
              e.stopPropagation();
            }}
          />
        ) : (
          <span className="group-title" title="Drag the group to move everything in it · double-click to rename" onDoubleClick={() => setEditing(true)}>
            {group.title}
          </span>
        )}
        <ProblemBadge count={problems} hasErrors={hasErrors} />
        {'detachedOutputs' in group ? <button type="button" className="nt-btn nodrag" onClick={() => ungroup(sessionId, group.id)}>Reattach outputs</button> : null}
        {group.library ? <SaveNodesBtn sessionId={sessionId} group={group} nodeIds={group.nodeIds} cls="nodrag" /> : null}
        <button type="button" className="group-dot nodrag" aria-label="Background color" data-tip="Background color" style={group.color ? { background: group.color } : undefined} onClick={() => setPalette((v) => !v)} />
        {palette ? (
          <span className="group-palette nodrag">
            {COLORS.map((c) => (
              <button key={c ?? 'none'} type="button" className={`group-swatch ${c === group.color ? 'is-on' : ''} ${c ? '' : 'is-none'}`} aria-label={c ?? 'No color'} style={c ? { background: c } : undefined} onClick={() => { setGroupColor(sessionId, group.id, c); setPalette(false); }} />
            ))}
          </span>
        ) : null}
      </div>
      {empty && !collapsed ? (
        <div
          className="group-resize nodrag"
          aria-label="Resize group"
          onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture?.(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, w: base.width, h: base.height }; }}
          onPointerMove={(e) => { if (!drag.current) return; e.stopPropagation(); setPreview(sizeAt(e)); }}
          onPointerUp={(e) => {
            if (!drag.current) return;
            e.stopPropagation();
            const { w, h } = sizeAt(e);
            drag.current = null;
            setPreview(null);
            if (w !== base.width || h !== base.height) resizeGroup(sessionId, group.id, { ...base, width: w, height: h });
          }}
        />
      ) : null}
    </div>
  );
});
