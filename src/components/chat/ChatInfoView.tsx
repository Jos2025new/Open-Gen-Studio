import { useEffect, useMemo, useState } from 'react';
import {
  ChartNoAxesColumn,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Cpu,
  Download,
  FileText,
  Folder,
  History,
  Images,
  LayoutGrid,
  Loader,
  Palette,
  Plug,
  Plus,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
  UserPlus,
  Users,
  Zap,
} from '../ui/icons';
import {
  CHAT_THEME_PRESETS,
  DEFAULT_PROFILE_ID,
  assignProjectProfile,
  assignSessionProfile,
  clearSessionChat,
  deleteChatProfile,
  duplicateChatProfile,
  exportSessionChatMarkdown,
  listChatProfiles,
  setSessionChatNotes,
  setSessionChatTheme,
  type ChatProfile,
  type ChatThemeId,
} from '../../store/chatProfiles';
import { assignSessionsToProject } from '../../store/projects';
import { setUi, useStore } from '../../store/store';
import { setStudioBoard, useStudioBoard } from '../../lib/studioBoard';
import { REMOTE_PROVIDERS } from '../../engine/providers/registry';
import { formatSpendAmount, summarizeSpend } from '../../engine/spending';
import type { RemoteProviderId } from '../../engine/types';
import { AssetMedia } from '../ui/AssetMedia';
import { ConnectedProviders } from '../shell/ConnectedProviders';
import { ExternalCliLink } from '../shell/ExternalCliControl';
import { GenerationsPanel } from '../shell/GenerationsPanel';
import { SessionInfoContent } from '../shell/SessionTools';
import { SpendingPanel } from '../shell/SpendingPanel';
import { PanelEmbed } from '../shell/panelEmbed';
import { ChatAvatar } from './ChatAvatar';
import { resolveProfileModelSubtitle } from './ChatHeader';
import { ChatProfileEditor, type ProfileEditorSection } from './ChatProfileEditor';
import { MenuConfirm } from '../ui/PanelControls';
import { Segmented } from '../ui/primitives';
import { SelectMenu } from '../ui/SelectMenu';

type InfoSubView = 'main' | 'media' | 'starred' | 'providers' | 'spending' | 'spending-details' | 'generations' | 'edit' | 'new';

export function ChatInfoView({
  sessionId,
  profile,
  initialSubView = 'main',
  onClose,
  onOpenSearch,
  onSelectProfile,
}: {
  sessionId: string;
  profile: ChatProfile;
  initialSubView?: 'main' | 'new' | 'edit';
  onClose: () => void;
  onOpenSearch: () => void;
  onSelectProfile?: (profileId: string) => void;
}) {
  const [sub, setSub] = useState<InfoSubView>(initialSubView);
  const [editSection, setEditSection] = useState<ProfileEditorSection | null>(null);
  const openEditSection = (section: ProfileEditorSection | null) => {
    setEditSection(section);
    setSub('edit');
  };
  useEffect(() => {
    setSub(initialSubView);
    if (initialSubView !== 'edit') setEditSection(null);
  }, [initialSubView]);
  const [notesOpen, setNotesOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [projectOpen, setProjectOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    setConfirmDelete(false);
  }, [profile.id]);
  const [addedProviders, setAddedProviders] = useState<RemoteProviderId[]>([]);

  const session = useStore((s) => s.sessions[sessionId]);
  const settings = useStore((s) => s.settings);
  const assets = useStore((s) => s.assets);
  const documents = useStore((s) => s.documents);
  const projects = useStore((s) => s.projects);
  const chatProfiles = useStore((s) => s.chatProfiles);
  const spendLog = useStore((s) => s.spendLog);
  const generations = useStore((s) => s.generations);
  const board = useStudioBoard();

  const connectedProviders = useMemo(
    () => REMOTE_PROVIDERS.filter((p) => settings.keys[p]?.trim()),
    [settings.keys],
  );
  const shownProviders = useMemo(
    () => [...new Set([...addedProviders, ...connectedProviders])],
    [addedProviders, connectedProviders],
  );
  const runningGens = useMemo(
    () => Object.values(generations).filter((g) => g.status === 'queued' || g.status === 'running').length,
    [generations],
  );
  const sessionGens = useMemo(
    () => Object.values(generations).filter((g) => g.sessionId === sessionId).length,
    [generations, sessionId],
  );
  const spend = useMemo(
    () => summarizeSpend(spendLog.filter((e) => e.sessionId === sessionId), 0),
    [spendLog, sessionId],
  );
  const spendLabel = spend.total > 0 || spend.unknownCount > 0
    ? formatSpendAmount(spend.total, { unknown: spend.unknownCount > 0 })
    : '$0.00';

  const profiles = useMemo(() => listChatProfiles(chatProfiles), [chatProfiles]);
  const projectList = useMemo(() => Object.values(projects).sort((a, b) => a.name.localeCompare(b.name)), [projects]);
  const currentProject = session?.projectId ? projects[session.projectId] : undefined;

  const sessionMedia = useMemo(
    () => Object.values(assets).filter((a) => a.sessionId === sessionId).sort((a, b) => b.createdAt - a.createdAt),
    [assets, sessionId],
  );
  const sessionDocs = useMemo(() => {
    const ids = new Set<string>();
    for (const f of session?.feed ?? []) {
      if (f.type === 'user' && f.attachments) {
        for (const id of f.attachments) if (documents[id]) ids.add(id);
      }
    }
    return [...ids].map((id) => documents[id]).filter(Boolean);
  }, [session?.feed, documents]);

  const starredItems = useMemo(() => {
    const ids = new Set(session?.starredIds ?? []);
    return (session?.feed ?? []).filter((f) => ids.has(f.id));
  }, [session?.feed, session?.starredIds]);

  const activeTheme: ChatThemeId = session?.chatTheme ?? profile.chatTheme ?? 'doodle';
  const subtitle = resolveProfileModelSubtitle(
    profile,
    settings.agent,
    (p) => Boolean(settings.keys[p as keyof typeof settings.keys]?.trim()),
  );

  const enabledFunctions = useMemo(
    () => Object.entries(profile.functions).filter(([, on]) => on).map(([k]) => k),
    [profile.functions],
  );

  if (sub === 'providers') {
    return (
      <div className="cp-sheet" role="region" aria-label="Providers and connection">
        <div className="cp-sheet-bar">
          <button type="button" className="cp-bar-btn" onClick={() => setSub('main')}>
            <ChevronLeft size={16} />
            <span>Back</span>
          </button>
          <span className="cp-bar-title">Providers</span>
          <span className="cp-bar-spacer" />
        </div>
        <div className="cp-sheet-scroll">
          <section className="cp-card cp-pad">
            <ConnectedProviders
              providers={shownProviders}
              onAdd={(p) => setAddedProviders((prev) => (prev.includes(p) ? prev : [...prev, p]))}
            />
            {import.meta.env.VITE_OGS_SANDBOX === '1' && <ExternalCliLink />}
          </section>
        </div>
      </div>
    );
  }

  if (sub === 'spending') {
    return (
      <div className="cp-sheet" role="region" aria-label="Session info and spending">
        <div className="cp-sheet-bar">
          <button type="button" className="cp-bar-btn" onClick={() => setSub('main')}>
            <ChevronLeft size={16} />
            <span>Back</span>
          </button>
          <span className="cp-bar-title">Session info &amp; spending</span>
          <span className="cp-bar-spacer" />
        </div>
        <div className="cp-sheet-scroll">
          <section className="cp-card cp-pad">
            <SessionInfoContent
              onClose={() => setSub('main')}
              onGenerations={() => setSub('generations')}
              onSpendingDetails={() => setSub('spending-details')}
            />
          </section>
        </div>
      </div>
    );
  }

  if (sub === 'spending-details') {
    return (
      <div className="cp-sheet" role="region" aria-label="Spending details">
        <div className="cp-sheet-bar">
          <button type="button" className="cp-bar-btn" onClick={() => setSub('spending')}>
            <ChevronLeft size={16} />
            <span>Back</span>
          </button>
          <span className="cp-bar-title">Spending</span>
          <span className="cp-bar-spacer" />
        </div>
        <div className="cp-sheet-scroll">
          <section className="cp-card cp-pad">
            <PanelEmbed.Provider value>
              <SpendingPanel />
            </PanelEmbed.Provider>
          </section>
        </div>
      </div>
    );
  }

  if (sub === 'generations') {
    return (
      <div className="cp-sheet" role="region" aria-label="Generations">
        <div className="cp-sheet-bar">
          <button type="button" className="cp-bar-btn" onClick={() => setSub('main')}>
            <ChevronLeft size={16} />
            <span>Back</span>
          </button>
          <span className="cp-bar-title">Generations</span>
          <span className="cp-bar-spacer" />
        </div>
        <div className="cp-sheet-scroll">
          <section className="cp-card cp-pad">
            <GenerationsPanel onClose={() => setSub('main')} />
          </section>
        </div>
      </div>
    );
  }

  if (sub === 'edit') {
    return (
      <ChatProfileEditor
        key={`${profile.id}:${editSection ?? 'top'}`}
        sessionId={sessionId}
        profile={profile}
        initialSection={editSection}
        onCancel={() => { setEditSection(null); setSub('main'); }}
        onSaved={() => { setEditSection(null); setSub('main'); }}
      />
    );
  }

  if (sub === 'new') {
    return (
      <ChatProfileEditor
        sessionId={sessionId}
        onCancel={() => (initialSubView === 'new' ? onClose() : setSub('main'))}
        onSaved={(savedId) => {
          onSelectProfile?.(savedId);
          setSub('main');
        }}
      />
    );
  }

  if (sub === 'media') {
    const mediaIds = sessionMedia.filter((a) => a.kind === 'image' || a.kind === 'video').map((a) => a.id);
    return (
      <div className="cp-sheet" role="region" aria-label="Media, links and docs">
        <div className="cp-sheet-bar">
          <button type="button" className="cp-bar-btn" onClick={() => setSub('main')}>
            <ChevronLeft size={16} />
            <span>Back</span>
          </button>
          <span className="cp-bar-title">Media &amp; docs</span>
          <span className="cp-bar-spacer" />
        </div>
        <div className="cp-sheet-scroll">
          {sessionMedia.length ? (
            <section className="cp-card cp-pad">
              <div className="cp-section-head">Media ({sessionMedia.length})</div>
              <div className="cp-media-grid">
                {sessionMedia.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    className="cp-media-tile"
                    onClick={() => {
                      const idx = mediaIds.indexOf(a.id);
                      if (idx >= 0) setUi({ lightbox: { assetIds: mediaIds, index: idx } });
                    }}
                  >
                    <AssetMedia assetId={a.id} hoverPlay={false} draggable={false} />
                  </button>
                ))}
              </div>
            </section>
          ) : null}
          {sessionDocs.length ? (
            <section className="cp-card cp-pad">
              <div className="cp-section-head">Documents ({sessionDocs.length})</div>
              <div className="cp-doc-list">
                {sessionDocs.map((d) => (
                  <div key={d.id} className="cp-doc-row">
                    <FileText size={15} />
                    <span className="truncate">{d.name}</span>
                    <span className="faint num">{d.format.toUpperCase()}</span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
          {!sessionMedia.length && !sessionDocs.length ? (
            <div className="cp-empty-sub">No media or documents in this chat yet.</div>
          ) : null}
        </div>
      </div>
    );
  }

  if (sub === 'starred') {
    return (
      <div className="cp-sheet" role="region" aria-label="Starred messages">
        <div className="cp-sheet-bar">
          <button type="button" className="cp-bar-btn" onClick={() => setSub('main')}>
            <ChevronLeft size={16} />
            <span>Back</span>
          </button>
          <span className="cp-bar-title">Starred ({starredItems.length})</span>
          <span className="cp-bar-spacer" />
        </div>
        <div className="cp-sheet-scroll">
          {starredItems.length ? (
            <div className="cp-starred-list">
              {starredItems.map((item) => (
                <div key={item.id} className="cp-card cp-starred-item">
                  <div className="cp-starred-meta">
                    <strong>{item.type === 'user' ? 'You' : item.type === 'assistant' ? (item.meta?.agent || profile.name) : item.type}</strong>
                    <span className="faint num">{new Date(item.createdAt).toLocaleString()}</span>
                  </div>
                  <p>{item.type === 'user' || item.type === 'assistant' || item.type === 'notice' ? item.text : item.type === 'plan' ? item.plan.title : 'Card'}</p>
                </div>
              ))}
            </div>
          ) : (
            <div className="cp-empty-sub">No starred messages yet. Hover any message in the chat and tap the star icon to save it here.</div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="cp-sheet" role="region" aria-label="Chat and profile info">
      <div className="cp-sheet-bar">
        <button type="button" className="cp-bar-btn" onClick={onClose} aria-label="Back to chat">
          <ChevronLeft size={16} />
          <span>Chat</span>
        </button>
        <span className="cp-bar-title">Profile info</span>
        <button type="button" className="cp-bar-btn" onClick={() => setSub('edit')}>
          Edit
        </button>
      </div>

      <div className="cp-sheet-scroll">
        {/* Hero */}
        <div className="cp-hero">
          <ChatAvatar profile={profile} size="xl" />
          <h2 className="cp-hero-name">{profile.name}</h2>
          <p className="cp-hero-sub">{subtitle}</p>
          {profile.description ? <p className="cp-hero-desc">{profile.description}</p> : null}
        </div>

        {/* 3 Quick Action Cards (WhatsApp style) */}
        <div className="cp-quick-grid">
          <button type="button" className="cp-quick-card" onClick={onOpenSearch}>
            <Search size={18} />
            <span>Search</span>
          </button>
          <button type="button" className="cp-quick-card" onClick={() => setSub('new')}>
            <UserPlus size={18} />
            <span>New profile</span>
          </button>
          <button
            type="button"
            className="cp-quick-card"
            onClick={() => {
              setStudioBoard({ open: !board.open });
              onClose();
            }}
          >
            <LayoutGrid size={18} />
            <span>{board.open ? 'Hide board' : 'Show board'}</span>
          </button>
        </div>

        {/* Card 1: Chat Notes */}
        <section className="cp-card">
          <button type="button" className="cp-row" onClick={() => setNotesOpen((v) => !v)}>
            <FileText size={17} className="cp-row-icon" />
            <span className="cp-row-label is-accent">{session?.chatNotes ? 'Chat notes' : 'Add notes'}</span>
            <span className="cp-row-val">{session?.chatNotes ? 'Saved' : ''}</span>
            <ChevronRight size={15} className="cp-row-chev" />
          </button>
          {notesOpen ? (
            <div className="cp-row-expand">
              <textarea
                rows={3}
                value={session?.chatNotes ?? ''}
                onChange={(e) => setSessionChatNotes(sessionId, e.target.value)}
                placeholder="Private notes or brief reminders for this chat…"
              />
            </div>
          ) : null}
        </section>

        {/* Card 2: Project, Media, Storage, Starred */}
        <section className="cp-card">
          <button type="button" className="cp-row" onClick={() => setProjectOpen((v) => !v)}>
            <Folder size={17} className="cp-row-icon" />
            <span className="cp-row-label">Project</span>
            <span className="cp-row-val">{currentProject?.name ?? 'None'}</span>
            <ChevronRight size={15} className="cp-row-chev" />
          </button>
          {projectOpen ? (
            <div className="cp-row-expand">
              <SelectMenu
                variant="field"
                align="start"
                width={280}
                ariaLabel="Session project"
                value={session?.projectId ?? ''}
                options={[
                  { value: '', label: 'No project' },
                  ...projectList.map((p) => ({ value: p.id, label: p.name })),
                ]}
                onChange={(v) => assignSessionsToProject([sessionId], v || null)}
              />
              {currentProject ? (
                <button
                  type="button"
                  className="cp-inline-link"
                  onClick={() => assignProjectProfile(currentProject.id, currentProject.defaultProfileId === profile.id ? undefined : profile.id)}
                >
                  {currentProject.defaultProfileId === profile.id
                    ? `✓ Default profile for "${currentProject.name}"`
                    : `Set "${profile.name}" as default for "${currentProject.name}"`}
                </button>
              ) : null}
            </div>
          ) : null}

          <button type="button" className="cp-row" onClick={() => setSub('media')}>
            <Images size={17} className="cp-row-icon" />
            <span className="cp-row-label">Media, links and docs</span>
            <span className="cp-row-val num">{sessionMedia.length + sessionDocs.length}</span>
            <ChevronRight size={15} className="cp-row-chev" />
          </button>

          <button type="button" className="cp-row" onClick={() => setSub('providers')}>
            <Plug size={17} className="cp-row-icon" />
            <span className="cp-row-label">
              Providers
              <span className={`pool-dot ${connectedProviders.length ? 'is-on' : ''}`} aria-hidden="true" />
            </span>
            <span className="cp-row-val">
              {connectedProviders.length ? `${connectedProviders.length} connected` : 'Offline'}
            </span>
            <ChevronRight size={15} className="cp-row-chev" />
          </button>

          <button type="button" className="cp-row" onClick={() => setSub('spending')}>
            <ChartNoAxesColumn size={17} className="cp-row-icon" />
            <span className="cp-row-label">Session info &amp; spending</span>
            <span className="cp-row-val num">{spendLabel}</span>
            <ChevronRight size={15} className="cp-row-chev" />
          </button>

          <button type="button" className="cp-row" onClick={() => setSub('generations')}>
            {runningGens > 0
              ? <Loader size={17} className="cp-row-icon spin" />
              : <History size={17} className="cp-row-icon" />}
            <span className="cp-row-label">Generations</span>
            <span className="cp-row-val num">
              {runningGens > 0 ? `${runningGens} running` : sessionGens || 'None'}
            </span>
            <ChevronRight size={15} className="cp-row-chev" />
          </button>

          <button type="button" className="cp-row" onClick={() => setSub('starred')}>
            <Star size={17} className="cp-row-icon" />
            <span className="cp-row-label">Starred</span>
            <span className="cp-row-val num">{starredItems.length || 'None'}</span>
            <ChevronRight size={15} className="cp-row-chev" />
          </button>
        </section>

        {/* Card 3: Theme, Model, Functions, Offline */}
        <section className="cp-card">
          <button type="button" className="cp-row" onClick={() => setThemeOpen((v) => !v)}>
            <Palette size={17} className="cp-row-icon" />
            <span className="cp-row-label">Chat theme</span>
            <span className="cp-row-val">{CHAT_THEME_PRESETS.find((t) => t.id === activeTheme)?.label ?? 'Default'}</span>
            <ChevronRight size={15} className="cp-row-chev" />
          </button>
          {themeOpen ? (
            <div className="cp-row-expand">
              <Segmented size="sm" value={activeTheme} onChange={(id) => setSessionChatTheme(sessionId, id)} options={CHAT_THEME_PRESETS.map((t) => ({ value: t.id, label: t.label, tip: t.desc }))} />
            </div>
          ) : null}

          <button type="button" className="cp-row" onClick={() => openEditSection('model')}>
            <Cpu size={17} className="cp-row-icon" />
            <span className="cp-row-label">Model &amp; mode</span>
            <span className="cp-row-val">
              {profile.modelMode === 'composer' ? 'Composer' : profile.modelMode === 'offline' ? 'Offline' : 'Custom'}
            </span>
            <ChevronRight size={15} className="cp-row-chev" />
          </button>

          <button type="button" className="cp-row" onClick={() => openEditSection('functions')}>
            <SlidersHorizontal size={17} className="cp-row-icon" />
            <span className="cp-row-label">Functions</span>
            <span className="cp-row-val num">{enabledFunctions.length} active</span>
            <ChevronRight size={15} className="cp-row-chev" />
          </button>

          <button type="button" className="cp-row" onClick={() => openEditSection('offline')}>
            <Zap size={17} className="cp-row-icon" />
            <span className="cp-row-label">Offline &amp; quick replies</span>
            <span className="cp-row-val">
              {profile.functions.offlineReplies ? `On · ${(profile.offlineRules?.length ?? 0)} rules` : 'Off'}
            </span>
            <ChevronRight size={15} className="cp-row-chev" />
          </button>
        </section>

        {/* Card 4: Global Profiles Switcher */}
        <div className="cp-group-title">Global profiles</div>
        <section className="cp-card">
          {profiles.map((p) => (
            <button
              key={p.id}
              type="button"
              className="cp-row"
              onClick={() => {
                assignSessionProfile(sessionId, p.id);
                onSelectProfile?.(p.id);
              }}
            >
              <ChatAvatar profile={p} size="xs" />
              <span className="cp-row-label">
                {p.name}
                {p.id === DEFAULT_PROFILE_ID ? <span className="cp-badge">Default</span> : null}
              </span>
              <span className="cp-row-val">
                {p.id === profile.id ? <Check size={15} className="cp-check" /> : null}
              </span>
            </button>
          ))}
          <button type="button" className="cp-row" onClick={() => setSub('new')}>
            <Plus size={17} className="cp-row-icon is-accent" />
            <span className="cp-row-label is-accent">Create new profile</span>
            <ChevronRight size={15} className="cp-row-chev" />
          </button>
        </section>
        <p className="cp-hint">
          <Users size={12} /> Mention <code>@{profile.name}</code> in any chat to invoke this profile as a subagent.
        </p>

        {/* Card 5: Chat & Profile Actions */}
        <section className="cp-card">
          <button type="button" className="cp-row" onClick={() => exportSessionChatMarkdown(sessionId)}>
            <Download size={16} className="cp-row-icon is-accent" />
            <span className="cp-row-label is-accent">Export chat (.md)</span>
          </button>
          <button
            type="button"
            className="cp-row"
            onClick={() => {
              const copy = duplicateChatProfile(profile.id);
              if (copy) {
                assignSessionProfile(sessionId, copy.id);
                onSelectProfile?.(copy.id);
              }
            }}
          >
            <Copy size={16} className="cp-row-icon is-accent" />
            <span className="cp-row-label is-accent">Duplicate profile</span>
          </button>
          {confirmClear ? (
            <MenuConfirm text="Clear all messages in this chat?" action="Clear" onCancel={() => setConfirmClear(false)} onConfirm={() => { clearSessionChat(sessionId); setConfirmClear(false); onClose(); }} />
          ) : (
            <button type="button" className="cp-row" onClick={() => setConfirmClear(true)}>
              <Trash2 size={16} className="cp-row-icon is-danger" />
              <span className="cp-row-label is-danger">Clear chat</span>
            </button>
          )}
          {!profile.builtIn ? (
            confirmDelete ? (
              <MenuConfirm text={`Delete profile “${profile.name}”?`} action="Delete" onCancel={() => setConfirmDelete(false)} onConfirm={() => { deleteChatProfile(profile.id); setConfirmDelete(false); }} />
            ) : (
              <button type="button" className="cp-row" onClick={() => setConfirmDelete(true)}>
                <Trash2 size={16} className="cp-row-icon is-danger" />
                <span className="cp-row-label is-danger">Delete {profile.name}</span>
              </button>
            )
          ) : null}
        </section>
      </div>
    </div>
  );
}
