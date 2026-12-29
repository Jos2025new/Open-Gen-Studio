import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown } from '../ui/icons';
import { setComposer, setUi, useStore } from '../../store/store';
import { resolveSessionProfile } from '../../store/chatProfiles';
import { sendAgentMessage } from '../../engine/agent/runtime';
import { nodeWorkNotInChat, nodesToChat } from '../../engine/flow/fromNodes';
import { ImportFromNodes } from '../ui/ImportFromChat';
import { studioCanvases, useStudioBoard } from '../../lib/studioBoard';
import { scrollBehavior } from '../../lib/theme';
import { FeedList, matchesFeedSearch } from './FeedList';
import { ChatHeader } from './ChatHeader';
import { ChatInfoView } from './ChatInfoView';
import { useShallow } from 'zustand/react/shallow';

const SUGGESTIONS = [
  { text: 'Hero product shot of a matte black perfume bottle on wet stone, then animate a slow orbit', mode: 'agent' as const },
  { text: 'Storyboard of 4 shots: a lighthouse keeper at dawn during a storm', mode: 'agent' as const },
  { text: 'Editorial portrait of a ceramic artist in her studio, soft window light', mode: 'image' as const },
];

export function ChatWorkspace() {
  const sessionId = useStore((s) => s.activeSessionId);
  const home = useStore((s) => s.ui.home);
  const [session, generations, assets, chatProfiles, projects] = useStore(
    useShallow((s) => [s.sessions[s.activeSessionId], s.generations, s.assets, s.chatProfiles, s.projects]),
  );
  const profile = useMemo(
    () => resolveSessionProfile({ chatProfiles, sessions: session ? { [sessionId]: session } : {}, projects }, sessionId),
    [chatProfiles, session, projects, sessionId],
  );
  const activeTheme = session?.chatTheme ?? profile.chatTheme ?? 'doodle';

  const fromNodes = useMemo(
    () => nodeWorkNotInChat(sessionId).map((item) => ({ id: item.nodeId, assetId: item.assetId, label: item.label })),
    [sessionId, session, generations, assets],
  );
  const board = useStudioBoard();
  const canvases: string[] = studioCanvases(board);
  const count = useStore((s) => s.sessions[s.activeSessionId]?.feed.filter((f) => canvases.includes(f.workspace)).length ?? 0);
  const lastKey = useStore((s) => {
    const f = s.sessions[s.activeSessionId]?.feed.filter((x) => canvases.includes(x.workspace));
    const last = f?.[f.length - 1];
    if (!last) return '';
    if (last.type === 'assistant') return `${last.id}:${last.text.length}`;
    if (last.type === 'web_research') return `${last.id}:${last.status}:${last.sources.length}`;
    if (last.type === 'activity') return `${last.id}:${last.entries.length}:${last.entries.reduce((n, e) => n + (e.kind === 'thinking' ? e.text.length : 0), 0)}:${last.endedAt ?? ''}`;
    return last.id;
  });

  const scrollRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [showJump, setShowJump] = useState(false);
  const [infoState, setInfoState] = useState<null | { mode: 'main' | 'new' | 'edit'; profileId?: string }>(null);
  const openProfileInfo = useCallback((profileId: string) => setInfoState({ mode: 'main', profileId }), []);
  const viewedProfile = (infoState?.profileId && chatProfiles?.[infoState.profileId]) || profile;
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const matchCount = useMemo(() => {
    if (!searchQuery.trim()) return 0;
    return (session?.feed ?? []).filter((f) => matchesFeedSearch(f, searchQuery)).length;
  }, [session?.feed, searchQuery]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [lastKey, sessionId]);

  useEffect(() => {
    stick.current = true;
    setInfoState(null);
    setSearchOpen(false);
    setSearchQuery('');
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [sessionId]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    stick.current = atBottom;
    setShowJump(!atBottom);
  };

  return (
    <div
      className={`chat-shell is-theme-${activeTheme}`}
      style={{ ['--cp-accent' as string]: profile.color }}
    >
      {/* On Home the import does nothing, so its button is not shown. */}
      {!home && <ImportFromNodes sessionId={sessionId} items={fromNodes} noun="result" onImport={(ids) => nodesToChat(sessionId, ids)} />}

      <ChatHeader
        sessionId={sessionId}
        profile={profile}
        searchOpen={searchOpen}
        searchQuery={searchQuery}
        matchCount={matchCount}
        onToggleSearch={() => setSearchOpen((v) => !v)}
        onSearchChange={setSearchQuery}
        onOpenInfo={() => setInfoState({ mode: 'main' })}
        onCreateProfile={() => setInfoState({ mode: 'new' })}
      />

      <div className="chat" ref={scrollRef} onScroll={onScroll}>
        {count ? (
          <div className="chat-column">
            <FeedList sessionId={sessionId} studio searchQuery={searchOpen ? searchQuery : undefined} onOpenProfile={openProfileInfo} />
            {profile.quickReplies?.length ? (
              <div className="cp-quick-replies" aria-label="Quick replies">
                {profile.quickReplies.map((q, idx) => (
                  <button
                    key={`${idx}:${q}`}
                    type="button"
                    className="cp-quick-reply"
                    onClick={() => void sendAgentMessage(q, { attachments: [] })}
                  >
                    {q}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="chat-empty">
            <header className="chat-welcome">
              <div className="hero-mark" aria-hidden />
              <h1>{profile.id === 'default' ? 'What are we making?' : profile.name}</h1>
              <p className="faint">
                {profile.description || 'Images, video, node flows and layered designs — the agent plans it and asks before spending.'}
              </p>
            </header>

            {profile.quickReplies?.length ? (
              <div className="cp-quick-replies is-empty" aria-label="Quick replies">
                {profile.quickReplies.map((q, idx) => (
                  <button
                    key={`${idx}:${q}`}
                    type="button"
                    className="cp-quick-reply"
                    onClick={() => void sendAgentMessage(q, { attachments: [] })}
                  >
                    {q}
                  </button>
                ))}
              </div>
            ) : null}

            <div className="suggestions">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s.text}
                  type="button"
                  className="suggestion"
                  onClick={() => {
                    setComposer({ text: s.text, mode: s.mode });
                    setUi((u) => ({ focusComposer: u.focusComposer + 1 }));
                  }}
                >
                  <span className="faint">{s.mode === 'agent' ? 'Agent' : 'Image'}</span>
                  {s.text}
                </button>
              ))}
            </div>
          </div>
        )}
        {showJump ? (
          <button
            type="button"
            className="jump-btn"
            aria-label="Jump to latest"
            onClick={() => {
              const el = scrollRef.current;
              if (el) el.scrollTo({ top: el.scrollHeight, behavior: scrollBehavior() });
            }}
          >
            <ArrowDown size={15} />
          </button>
        ) : null}
      </div>

      {infoState ? (
        <div className="cp-overlay">
          <ChatInfoView
            sessionId={sessionId}
            profile={viewedProfile}
            initialSubView={infoState.mode}
            onClose={() => setInfoState(null)}
            onSelectProfile={(id) => setInfoState((cur) => (cur ? { ...cur, profileId: id } : cur))}
            onOpenSearch={() => {
              setInfoState(null);
              setSearchOpen(true);
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
