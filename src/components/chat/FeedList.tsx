import { reconcileUnknownCharge } from '../../engine/money/storeBridge';
import { memo, useState } from 'react';
import { resolveOwner } from '../../engine/agent/lanes';
import { feedOwner, firstAgentId } from '../../engine/agent/threads';
import { useThread, useWorkingPhase } from '../../engine/agent/useThread';
import { ignoreExcess, openBudgetSettings } from '../../engine/budget';
import { ChevronDown, CircleAlert, Copy, Info, LoaderCircle, Pencil, RotateCw, Star, Trash, X } from '../ui/icons';
import { buildMessageMetaSummary, formatMessageTimeShort } from '../../engine/feedMeta';
import type { FeedItem, NoticeFeedItem } from '../../engine/types';
import { deleteGarbled, deleteUserMessage, editUserMessage, retryAgentTurn, undoNodeDeletion } from '../../engine/agent/runtime';
import { copyText } from '../../engine/actions';
import { splitProfileMentions, toggleStarredMessage } from '../../store/chatProfiles';
import { removeFeedItem, useStore } from '../../store/store';
import { IconButton } from '../ui/primitives';
import { AssetMedia } from '../ui/AssetMedia';
import { fontById } from '../../engine/fontFiles';
import { docById } from '../../engine/documentFiles';
import { FontThumb } from '../ui/FontThumb';
import { StudioGeneration } from './StudioGeneration';
import { GenerationCard } from './GenerationCard';
import { PlanCard } from './PlanCard';
import { CommandApprovalCard } from './CommandApprovalCard';
import { ActivityBlock } from './ActivityBlock';
import { QuestionsCard } from './QuestionsCard';
import { SettingsCard } from './SettingsCard';
import { WebResearchCard } from './WebResearchCard';

type MetaFeedItem = Extract<FeedItem, { type: 'user' | 'assistant' | 'notice' | 'plan' | 'questions' | 'settings' | 'commands' | 'web_research' }>;

function MessageMeta({ item, className = '' }: { item: MetaFeedItem; className?: string }) {
  const [open, setOpen] = useState(false);
  const s = buildMessageMetaSummary(item);
  const shortTime = formatMessageTimeShort(item.createdAt, item.meta?.timeZone);
  const detailText = s.detailParts.join(' · ');
  return (
    <div className={`msg-meta ${className}`.trim()} data-tip={s.tooltip}>
      <span className="ws-badge">{s.spaceLabel}</span>
      <time className="msg-time msg-time-full num" dateTime={new Date(item.createdAt).toISOString()}>
        {s.dateTime}
      </time>
      <time className="msg-time msg-time-short num" dateTime={new Date(item.createdAt).toISOString()}>
        {shortTime}
      </time>
      {detailText ? (
        <>
          <button
            type="button"
            className={`msg-meta-more${open ? ' is-open' : ''}`}
            aria-expanded={open}
            aria-label={open ? 'Ocultar detalles del turno' : 'Mostrar detalles del turno'}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? '−' : '+'}
          </button>
          <span className={`msg-meta-detail${open ? '' : ' is-collapsed'}`}>{detailText}</span>
        </>
      ) : null}
    </div>
  );
}

/** Minimal inline formatting: paragraphs, **bold**, `code` and "- " lists. */
function RichText({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  const inline = (s: string, key: number) => {
    const parts = s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return (
      <span key={key}>
        {parts.map((p, i) =>
          p.startsWith('**') && p.endsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : p.startsWith('`') && p.endsWith('`') ? <code key={i}>{p.slice(1, -1)}</code> : p,
        )}
      </span>
    );
  };
  return (
    <>
      {blocks.map((b, i) => {
        const lines = b.split('\n');
        if (lines.every((l) => /^\s*[-*•]\s+/.test(l))) {
          return (
            <ul key={i}>
              {lines.map((l, j) => (
                <li key={j}>{inline(l.replace(/^\s*[-*•]\s+/, ''), j)}</li>
              ))}
            </ul>
          );
        }
        return <p key={i}>{lines.map((l, j) => (j ? [<br key={`b${j}`} />, inline(l, j)] : inline(l, j)))}</p>;
      })}
    </>
  );
}

function UserText({ text, onOpenProfile }: { text: string; onOpenProfile?: (profileId: string) => void }) {
  const hasAt = text.includes('@');
  const chatProfiles = useStore((s) => (hasAt ? s.chatProfiles : undefined));
  if (!hasAt) return <p>{text}</p>;
  const segments = splitProfileMentions(chatProfiles, text);
  return (
    <p>
      {segments.map((seg, i) => {
        if (!seg.profile) return <span key={i}>{seg.text}</span>;
        const p = seg.profile;
        return onOpenProfile ? (
          <button
            key={i}
            type="button"
            className="cp-mention-link"
            style={{ ['--mention-color' as string]: p.color }}
            title={`Open ${p.name} profile`}
            onClick={() => onOpenProfile(p.id)}
          >
            {seg.text}
          </button>
        ) : (
          <span key={i} className="cp-mention-link is-static" style={{ ['--mention-color' as string]: p.color }}>
            {seg.text}
          </span>
        );
      })}
    </p>
  );
}

/** One of the user's messages; copy, edit and delete show on hover or focus. Editing makes the answer again. */
function UserMessage({ item, sessionId, onOpenProfile }: { item: Extract<FeedItem, { type: 'user' }>; sessionId: string; onOpenProfile?: (profileId: string) => void }) {
  const busy = useThread(sessionId, resolveOwner(sessionId, item.meta?.agentNodeId), (a) => a.busy, false);
  const starred = useStore((s) => Boolean(s.sessions[sessionId]?.starredIds?.includes(item.id)));
  const [editing, setEditing] = useState(false);
  // How many rows follow is shown only while editing: reading it for every message on every streamed token made the chat slower the longer it was.
  const later = useStore((s) => {
    if (!editing) return 0;
    const feed = s.sessions[sessionId]?.feed ?? [];
    return feed.length - 1 - feed.findIndex((f) => f.id === item.id);
  });
  const current = useStore((s) => s.ui.workspace);
  // A message written in Studio's chat stays editable there, whatever the board shows (2026-10-24).
  const editable = item.workspace === current || current === 'chat';
  const [draft, setDraft] = useState(item.text);
  const save = () => {
    if (!draft.trim() && !item.attachments.length) return;
    setEditing(false);
    void editUserMessage(sessionId, item.id, draft);
  };
  return (
    <div className="msg msg-user">
      <div className={`bubble ${item.text.includes('\n') ? 'is-multiline' : ''}`}>
        {item.attachments.length ? (
          <div className="bubble-attachments">
            {item.attachments.map((id) => {
              const doc = docById(id);
              return (
                <span key={id} className="attach-thumb small">
                  {fontById(id) ? <FontThumb font={fontById(id)!} /> : doc ? (
                    <span className="attach-doc-chip" title={doc.name}>
                      <span className="attach-doc-ext">{doc.format.toUpperCase()}</span>
                      <span className="attach-doc-name">{doc.name}</span>
                    </span>
                  ) : id.startsWith('docf_') ? (
                    <span className="attach-doc-chip" title="Deleted document">
                      <span className="attach-doc-ext">DOC</span>
                      <span className="attach-doc-name">Document</span>
                    </span>
                  ) : <AssetMedia assetId={id} hoverPlay={false} />}
                </span>
              );
            })}
          </div>
        ) : null}
        {editing ? (
          <div className="msg-edit">
            <textarea
              autoFocus
              value={draft}
              rows={Math.min(10, draft.split('\n').length + 1)}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setEditing(false);
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  save();
                }
              }}
            />
            {later ? <span className="faint">Everything after this message is replaced by the new answer; results stay in Assets.</span> : null}
            <div className="msg-edit-actions">
              <button type="button" className="notice-retry" onClick={() => setEditing(false)}>Cancel</button>
              <button type="button" className="notice-retry is-primary" disabled={busy} onClick={save}>Send</button>
            </div>
          </div>
        ) : item.text ? (
          <UserText text={item.text} onOpenProfile={onOpenProfile} />
        ) : null}
      </div>
      {!editing ? (
        <div className="msg-foot">
          <MessageMeta item={item} />
          <div className="msg-actions">
            <IconButton icon={Star} label={starred ? 'Unstar' : 'Star'} size="sm" active={starred} onClick={() => toggleStarredMessage(sessionId, item.id)} />
            <IconButton icon={Copy} label="Copy" size="sm" onClick={() => void copyText(item.text)} />
            {editable ? (
              <IconButton icon={Pencil} label="Edit" size="sm" disabled={busy} onClick={() => { setDraft(item.text); setEditing(true); }} />
            ) : null}
            <IconButton icon={Trash} label="Delete" size="sm" tone="danger" disabled={busy} onClick={() => deleteUserMessage(sessionId, item.id)} />
          </div>
        </div>
      ) : null}
    </div>
  );
}

const ERROR_PROVIDERS = new Set(['OpenRouter', 'NanoGPT', 'Atlas Cloud', 'NVIDIA NIM', 'Local Gateway', 'Account']);

function splitCauseDetail(cause: string): { summary: string; extended?: string } {
  const clean = cause.trim();
  const nl = clean.indexOf('\n');
  if (nl >= 0) {
    const first = clean.slice(0, nl).trim();
    return { summary: first.length > 90 ? `${first.slice(0, 87).trimEnd()}…` : first, extended: clean };
  }
  if (clean.length <= 90) return { summary: clean };
  const sepMatch = clean.match(/^(.{20,85}?)(?:\.\s+|;\s+|:\s+|\s+—\s+)(.+)$/);
  if (sepMatch) return { summary: sepMatch[1], extended: clean };
  const cut = clean.slice(0, 87);
  const space = cut.lastIndexOf(' ');
  return { summary: `${(space > 40 ? cut.slice(0, space) : cut).trimEnd()}…`, extended: clean };
}

function splitErrorNotice(text: string): { title: string; cause: string; extended?: string } {
  const idx = text.indexOf(': ');
  if (idx > 0 && idx < 30) {
    const head = text.slice(0, idx);
    if (ERROR_PROVIDERS.has(head)) {
      const { summary, extended } = splitCauseDetail(text.slice(idx + 2));
      return { title: `${head} request failed`, cause: summary, ...(extended ? { extended } : {}) };
    }
  }
  const { summary, extended } = splitCauseDetail(text);
  return { title: 'Request failed', cause: summary, ...(extended ? { extended } : {}) };
}

export function NoticeView({ item, sessionId }: { item: NoticeFeedItem; sessionId: string }) {
  // Retry only on the latest item: after a new message it would answer out of order.
  // Latest of its own agent's conversation: another agent's newer row does not hide it (read from the end, no copy).
  const owner = resolveOwner(sessionId, item.meta?.agentNodeId);
  const isLast = useStore((s) => {
    const feed = s.sessions[sessionId]?.feed ?? [];
    const first = firstAgentId(s.sessions[sessionId]?.graph);
    for (let i = feed.length - 1; i >= 0; i--) if (feedOwner(feed[i], 'agent', first) === owner) return feed[i].id === item.id;
    return false;
  });
  const busy = useThread(sessionId, owner, (a) => a.busy, false);
  const [unknownOpen, setUnknownOpen] = useState(false);
  const ticketId = item.uncertainTicketId ?? item.uncertainLlmTicketId ?? (item.meta?.runId ? `llm:${item.meta.runId}` : undefined);
  const uncertain = useStore((s) => Boolean(ticketId && s.tickets[ticketId]?.sends.some((send) => send.status === 'uncertain') &&
    (item.uncertainTicketId || item.uncertainLlmTicketId || !s.sessions[sessionId]?.feed.some((f) => f.type === 'notice' && f.uncertainTicketId === ticketId))));
  const errorParts = item.level === 'error' ? splitErrorNotice(item.text) : null;
  const moreDetail = item.detail || errorParts?.extended;
  return (
    <div className={`notice notice-${item.level}`}>
      <div className="notice-main">
        {item.level === 'error' ? <CircleAlert size={14} /> : <Info size={14} />}
        <div className="notice-copy">
          {errorParts ? (
            <>
              <strong className="notice-title">{errorParts.title}</strong>
              <span className="notice-cause">{errorParts.cause}</span>
            </>
          ) : (
            <span>{item.text}</span>
          )}
        </div>
        <div className="notice-actions">
          {item.undoNodes && !item.undone ? <button type="button" className="notice-retry" onClick={() => undoNodeDeletion(sessionId, item.id)}>Undo</button> : null}
          {item.garbledItemId !== undefined && isLast ? (
            <button type="button" className="notice-retry" disabled={busy} onClick={() => deleteGarbled(sessionId, item.id)}>
              Delete
            </button>
          ) : null}
          {item.overLimitFor && !item.overLimitFor.ignored ? (
            <>
              <button type="button" className="notice-retry" onClick={openBudgetSettings}>Review limit</button>
              <button type="button" className="notice-retry" onClick={() => ignoreExcess(sessionId, item.id)}>Ignore</button>
            </>
          ) : null}
          {uncertain && ticketId && item.level !== 'error' ? (
            <button type="button" className="notice-retry" title="Release the reservation and keep the charge recorded as unknown" onClick={() => reconcileUnknownCharge(sessionId, ticketId)}>
              Record unknown charge
            </button>
          ) : null}
          {item.retry && isLast ? (
            <button type="button" className="notice-retry" disabled={busy} onClick={() => void retryAgentTurn(sessionId, item.id)}>
              <RotateCw size={13} />
              Retry
            </button>
          ) : null}
          {!uncertain && !(item.overLimitFor && !item.overLimitFor.ignored) ? (
            <IconButton icon={X} label="Dismiss notice" size="sm" onClick={() => removeFeedItem(sessionId, item.id)} />
          ) : null}
        </div>
      </div>
      {moreDetail ? (
        <details className="notice-more">
          <summary className="notice-more-toggle">Mostrar más</summary>
          <div className="notice-more-body">{moreDetail}</div>
        </details>
      ) : null}
      {uncertain && ticketId && item.level === 'error' ? (
        <div className="notice-unknown">
          <button type="button" className="notice-unknown-toggle" aria-expanded={unknownOpen} onClick={() => setUnknownOpen((v) => !v)}>
            <ChevronDown size={13} className={unknownOpen ? '' : 'is-closed'} />
            <span>Possible unknown charge</span>
          </button>
          {unknownOpen ? (
            <div className="notice-unknown-body">
              <span className="faint">This interrupted request may have been charged an unknown amount.</span>
              <button type="button" className="notice-retry" title="Release the reservation and keep the charge recorded as unknown" onClick={() => reconcileUnknownCharge(sessionId, ticketId)}>
                Record unknown charge
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      <MessageMeta item={item} className="notice-meta faint" />
    </div>
  );
}

function AssistantMessage({ item, sessionId }: { item: Extract<FeedItem, { type: 'assistant' }>; sessionId: string }) {
  const starred = useStore((s) => Boolean(s.sessions[sessionId]?.starredIds?.includes(item.id)));
  if (!item.streaming && !item.text.trim()) return null;
  const senderLabel = item.meta?.agent && item.meta.agent !== 'Director' && item.meta.agent !== 'Local planner' ? item.meta.agent : null;
  return (
    <div className="msg msg-agent">
      <span className="agent-mark" aria-hidden />
      <div className="agent-text">
        {senderLabel ? <div className="agent-sender-name">{senderLabel}</div> : null}
        <RichText text={item.text} />
        {item.streaming ? <span className="caret" /> : null}
        <div className="msg-foot agent-foot">
          <MessageMeta item={item} className="agent-meta faint" />
          {!item.streaming ? (
            <div className="msg-actions">
              <IconButton icon={Star} label={starred ? 'Unstar' : 'Star'} size="sm" active={starred} onClick={() => toggleStarredMessage(sessionId, item.id)} />
              <IconButton icon={Copy} label="Copy" size="sm" onClick={() => void copyText(item.text)} />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** One row. Memoized: while the agent writes only its own bubble changes, so the rest of the conversation is not redrawn. */
export const FeedItemView = memo(function FeedItemView({ item, sessionId, compact, studio, onOpenProfile }: { item: FeedItem; sessionId: string; compact?: boolean; studio?: boolean; onOpenProfile?: (profileId: string) => void }) {
  switch (item.type) {
    case 'user':
      return <UserMessage item={item} sessionId={sessionId} onOpenProfile={onOpenProfile} />;
    case 'assistant':
      return <AssistantMessage item={item} sessionId={sessionId} />;
    case 'activity':
      return <ActivityBlock item={item} sessionId={sessionId} />;
    case 'questions':
      return (
        <div className="feed-card-wrap">
          <QuestionsCard item={item} sessionId={sessionId} />
          <MessageMeta item={item} className="card-meta faint" />
        </div>
      );
    case 'settings':
      return item.inline ? null : (
        <div className="feed-card-wrap">
          <SettingsCard item={item} sessionId={sessionId} />
          <MessageMeta item={item} className="card-meta faint" />
        </div>
      );
    case 'plan':
      return (
        <div className="feed-card-wrap">
          <PlanCard item={item} sessionId={sessionId} />
          <MessageMeta item={item} className="card-meta faint" />
        </div>
      );
    case 'commands':
      return (
        <div className="feed-card-wrap">
          <CommandApprovalCard item={item} sessionId={sessionId} />
          <MessageMeta item={item} className="card-meta faint" />
        </div>
      );
    case 'generation':
      if (studio) return <StudioGeneration generationId={item.generationId} fallback={<GenerationCard generationId={item.generationId} compact={compact} initialOutputIndex={item.outputIndex} mirroredFrom={item.mirroredFrom} />} />;
      return <GenerationCard generationId={item.generationId} compact={compact} initialOutputIndex={item.outputIndex} mirroredFrom={item.mirroredFrom} />;
    case 'web_research':
      return (
        <div className="feed-card-wrap">
          <WebResearchCard item={item} sessionId={sessionId} />
          <MessageMeta item={item} className="card-meta faint" />
        </div>
      );
    case 'notice':
      return <NoticeView item={item} sessionId={sessionId} />;
  }
});

export function matchesFeedSearch(item: FeedItem, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (item.type === 'user' || item.type === 'assistant' || item.type === 'notice') {
    return item.text.toLowerCase().includes(q) || Boolean(item.meta?.agent?.toLowerCase().includes(q));
  }
  if (item.type === 'plan') {
    return item.plan.title.toLowerCase().includes(q) || (item.plan.summary ?? '').toLowerCase().includes(q);
  }
  if (item.type === 'web_research') {
    return (
      item.question.toLowerCase().includes(q) ||
      item.queriesSent.some((x) => x.toLowerCase().includes(q)) ||
      item.sources.some((s) => s.title.toLowerCase().includes(q) || s.domain.toLowerCase().includes(q))
    );
  }
  return false;
}

type WebGroupRow = { kind: 'web_group'; items: Extract<FeedItem, { type: 'web_research' }>[] };
type GroupedFeedRow = FeedItem | FeedItem[] | WebGroupRow;
const isWebGroup = (row: GroupedFeedRow): row is WebGroupRow =>
  !Array.isArray(row) && !('type' in row) && row.kind === 'web_group';

function canGroupWebResearch(
  a: Extract<FeedItem, { type: 'web_research' }>,
  b: Extract<FeedItem, { type: 'web_research' }>,
): boolean {
  const runA = a.meta?.runId?.trim();
  const runB = b.meta?.runId?.trim();
  if (!runA || !runB || runA !== runB) return false;
  return (a.meta?.agentNodeId ?? '') === (b.meta?.agentNodeId ?? '');
}

export function groupConsecutiveWebResearch(rows: Array<FeedItem | FeedItem[]>): GroupedFeedRow[] {
  const out: GroupedFeedRow[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) && row.type === 'web_research') {
      const prev = out[out.length - 1];
      if (prev && isWebGroup(prev) && canGroupWebResearch(prev.items[prev.items.length - 1], row)) {
        prev.items.push(row);
      } else {
        out.push({ kind: 'web_group', items: [row] });
      }
    } else {
      out.push(row);
    }
  }
  return out;
}

/** `studio`: Studio's chat, where generations show as small inline results instead of cards. */
export function FeedList({ sessionId, compact, studio, searchQuery, onOpenProfile }: { sessionId: string; compact?: boolean; studio?: boolean; searchQuery?: string; onOpenProfile?: (profileId: string) => void }) {
  // The conversation is continuous across Spaces; every message carries its own Space badge instead of hiding others.
  const rawFeed = useStore((s) => s.sessions[sessionId]?.feed ?? EMPTY);
  const feed = searchQuery?.trim() ? rawFeed.filter((item) => matchesFeedSearch(item, searchQuery)) : rawFeed;
  const phase = useWorkingPhase(sessionId);
  const last = rawFeed[rawFeed.length - 1];
  // While text streams, its caret already shows activity; an open activity block shows its own progress (L3).
  const liveActivity = rawFeed.some((f) => f.type === 'activity' && !f.endedAt);
  const showStatus = phase && !liveActivity && !(last?.type === 'assistant' && last.streaming);
  const rows = groupConsecutiveWebResearch(studio ? studioRuns(feed) : feed);
  return (
    <div className={`feed ${compact ? 'is-compact' : ''}`}>
      {rows.map((row) => {
        if (Array.isArray(row)) return <StudioRun key={row[0].id} items={row} />;
        if (isWebGroup(row)) {
          const tail = row.items[row.items.length - 1];
          return (
            <div key={row.items[0].id} className="feed-card-wrap">
              <WebResearchCard item={tail} items={row.items} sessionId={sessionId} />
              <MessageMeta item={tail} className="card-meta faint" />
            </div>
          );
        }
        return <FeedItemView key={row.id} item={row} sessionId={sessionId} compact={compact} studio={studio} onOpenProfile={onOpenProfile} />;
      })}
      {showStatus ? (
        <div className="agent-status faint" role="status">
          <LoaderCircle size={13} className="spin" />
          <span>{PHASE_TEXT[phase]}</span>
        </div>
      ) : null}
    </div>
  );
}

/** A run of results, three to a row; each row folds as a whole. */
function StudioRun({ items }: { items: FeedItem[] }) {
  const rows = Array.from({ length: Math.ceil(items.length / 3) }, (_, i) => items.slice(i * 3, i * 3 + 3));
  return <div className="feed-gen-run">{rows.map((row) => <StudioRunRow key={row[0].id} items={row} />)}</div>;
}

function StudioRunRow({ items }: { items: FeedItem[] }) {
  const [open, setOpen] = useState(true);
  const files = useStore((s) => items.reduce((n, item) => n + (item.type === 'generation' ? s.generations[item.generationId]?.assetIds.length ?? 0 : 0), 0));
  return <div className="feed-gen-row">
    <button type="button" className="studio-gen-head" aria-expanded={open} onClick={() => setOpen(!open)}>
      Created {files} file{files === 1 ? '' : 's'}
      <ChevronDown size={13} className={open ? '' : 'is-closed'} />
    </button>
    {open ? <div className="feed-gen-grid">
      {items.map((item) => item.type === 'generation' ? <StudioGeneration key={item.id} generationId={item.generationId} grouped fallback={<GenerationCard generationId={item.generationId} initialOutputIndex={item.outputIndex} mirroredFrom={item.mirroredFrom} />} /> : null)}
    </div> : null}
  </div>;
}

/** Studio's chat lays consecutive results side by side: each run of two or more generations becomes one row group. */
export function studioRuns(feed: FeedItem[]): Array<FeedItem | FeedItem[]> {
  const rows: Array<FeedItem | FeedItem[]> = [];
  let run: FeedItem[] = [];
  const flush = () => {
    if (run.length > 1) rows.push(run);
    else rows.push(...run);
    run = [];
  };
  for (const item of feed) {
    if (item.type === 'generation') run.push(item);
    else {
      flush();
      rows.push(item);
    }
  }
  flush();
  return rows;
}

const EMPTY: FeedItem[] = [];
const PHASE_TEXT = { working: 'Working on it…', drafting: 'Drafting the plan…', checking: 'Checking the plan…' } as const;
