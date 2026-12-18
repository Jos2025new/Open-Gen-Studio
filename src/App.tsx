import { useEffect, useRef, useState } from 'react';
import { newSession, setUi, useStore } from './store/store';
import { Clock, Folder, MessageSquare, Network, PenTool, Plus, Workflow } from './components/ui/icons';
import { Popover, usePopover } from './components/ui/Popover';
import { CommandPalette } from './components/shell/CommandPalette';
import { ensureSchema, loadCatalogs, loadLlmCatalog } from './engine/catalog';
import { adoptRemoteAssets } from './engine/assetIO';
import { resumeInterrupted } from './engine/jobs';
import { startJobTrace } from './engine/jobTrace';
import { settleInterruptedPlans } from './engine/agent/runtime';
import { syncBlobsToDisk } from './lib/idb';
import { Sidebar } from './components/shell/Sidebar';
import { TopBar, TopbarSlotContext } from './components/shell/TopBar';
import { ExternalCliApprovalCard } from './components/shell/ExternalCliControl';
import { SaveGuardBanner } from './components/shell/SaveGuardBanner';
import { SidePanel } from './components/shell/SidePanel';
import { TextLightbox } from './components/assets/TextLightbox';
import { Lightbox } from './components/assets/Lightbox';
import { SketchEditor } from './components/assets/SketchEditor';
import { ChatWorkspace } from './components/chat/ChatWorkspace';
import { NodeWorkspace, OmniCanvas } from './components/node/NodeWorkspace';
import { DesignerWorkspace } from './components/designer/DesignerWorkspace';
import { Composer } from './components/composer/Composer';
import { Toasts } from './components/ui/Toasts';
import { TooltipLayer } from './components/ui/TooltipLayer';
import { HomeView } from './components/shell/HomeView';
import { ToolsSpace } from './components/space/ToolsSpace';
import { StudioBoard } from './components/studio/StudioBoard';
import { StudioMobileTabs, type StudioMobileTab } from './components/studio/StudioMobileTabs';
import { MobileHubBar } from './components/shell/MobileHubBar';
import { SessionSwitcherBody } from './components/shell/SessionSwitcher';
import { SPACES, newCanvas, newDesign, openLibrary, openOmni, openSpace } from './components/shell/navModel';
import { MOBILE_MAX } from './lib/breakpoints';
import { setStudioBoard, useStudioBoard } from './lib/studioBoard';
import { CreateSpace } from './components/space/CreateSpace';
import { TraceControl } from './components/shell/TraceControl';
import { WriterLockPanel } from './components/shell/WriterLockPanel';
import './store/writerHandoff';

export function App() {
  const hydrated = useStore((s) => s.hydrated);
  const activeSessionId = useStore((s) => s.activeSessionId);
  const workspace = useStore((s) => s.ui.workspace);
  const home = useStore((s) => !!s.ui.home);
  const homeTab = useStore((s) => s.ui.homeTab ?? 'home');
  const space = useStore((s) => s.ui.space);
  const omni = useStore((s) => !!s.ui.omni);
  const running = useStore((s) => Object.values(s.generations).filter((g) => g.status === 'running' || g.status === 'queued').length);
  const board = useStudioBoard();
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [mobileStudioTab, setMobileStudioTab] = useState<StudioMobileTab>('chat');
  const [prevHubRoute, setPrevHubRoute] = useState<'home' | 'create' | 'tools' | 'library' | 'studio'>('studio');
  const [studioHubOpen, setStudioHubOpen] = useState(false);
  const fabNewPop = usePopover();
  const prevBoardOpen = useRef(board.open);
  const prevActiveSessionId = useRef(activeSessionId);
  useEffect(() => {
    if (prevActiveSessionId.current !== activeSessionId) {
      prevActiveSessionId.current = activeSessionId;
      setPrevHubRoute('studio');
      setStudioHubOpen(false);
    }
  }, [activeSessionId]);
  useEffect(() => {
    if (!board.open) setMobileStudioTab('chat');
    else if (!prevBoardOpen.current && window.innerWidth <= MOBILE_MAX) setMobileStudioTab('board');
    prevBoardOpen.current = board.open;
  }, [board.open]);

  useEffect(() => {
    if (home) setPrevHubRoute(homeTab === 'gallery' ? 'library' : 'home');
    else if (space === 'create') setPrevHubRoute('create');
    else if (space === 'tools') setPrevHubRoute('tools');
    if (home || space || omni || workspace !== 'chat') setStudioHubOpen(false);
  }, [home, homeTab, space, omni, workspace]);

  const inStudio = !home && !space && !omni && workspace === 'chat';
  const inStudioSession = inStudio && !studioHubOpen;
  const handleBackToHub = () => {
    if (prevHubRoute === 'library') openLibrary();
    else if (prevHubRoute === 'create') setUi({ workspace: 'chat', home: false, space: 'create', panel: null });
    else if (prevHubRoute === 'tools') setUi({ workspace: 'chat', home: false, space: 'tools', panel: null });
    else { setStudioHubOpen(true); setUi({ home: false, space: undefined, workspace: 'chat' }); }
  };


  useEffect(() => {
    if (!hydrated) return;
    const st = useStore.getState();
    void loadCatalogs().then(() => {
      const c = useStore.getState().composer;
      void ensureSchema(c.image.modelRef);
      void ensureSchema(c.video.modelRef);
    });
    void ensureSchema(st.composer.image.modelRef);
    void ensureSchema(st.composer.video.modelRef);
    if (st.settings.agent.provider !== 'offline') void loadLlmCatalog(st.settings.agent.provider);
    startJobTrace();
    void resumeInterrupted();
    // Plans cut by the reload follow their resumed generations; results still only at a provider get saved.
    settleInterruptedPlans();
    void adoptRemoteAssets();
    // Disk copy: bring older blobs over, and ask the browser not to evict its own copy under storage pressure.
    void syncBlobsToDisk();
    void navigator.storage?.persist?.().catch(() => false);
  }, [hydrated]); // hydrated is true only after this tab took the writer lock (store.ts), so none of this runs without it

  if (!hydrated) {
    return (
      <div className="boot">
        <div className="boot-mark" />
        <WriterLockPanel />
      </div>
    );
  }

  const handleMobileStudioTab = (next: StudioMobileTab) => {
    if (next === 'board' && !board.open) setStudioBoard({ open: true });
    setMobileStudioTab(next);
  };

  return (
    <TopbarSlotContext.Provider value={slot}>
      <div className={`app ${inStudioSession ? 'is-mobile-studio-drill' : ''}`}>
        <Sidebar />
        <main className="main">
          <TopBar slotRef={setSlot} onBackToHub={inStudioSession ? handleBackToHub : undefined} studioHubOpen={studioHubOpen} />
          <SaveGuardBanner />
          {import.meta.env.VITE_OGS_SANDBOX === '1' && <ExternalCliApprovalCard />}
          <div className={`workspace ws-${omni ? 'node' : workspace} ${home ? 'is-home' : ''} ${space && !home ? 'is-space' : ''} ${omni ? 'is-omni' : ''} ${!omni && workspace === 'chat' && board.open ? `has-studio-board studio-mobile-${mobileStudioTab}` : ''}`} style={!omni && workspace === 'chat' ? ({ ['--studio-w' as string]: `${board.open ? board.width : 0}px` }) : undefined}>
            {omni ? <OmniCanvas /> : <>
              {workspace === 'chat' ? <ChatWorkspace /> : workspace === 'node' ? <NodeWorkspace /> : <DesignerWorkspace />}
              <Composer />
              {workspace === 'chat' ? <StudioBoard /> : null}
            </>}
            {home ? <HomeView /> : space === 'create' ? <CreateSpace /> : space === 'tools' ? <ToolsSpace /> : studioHubOpen ? (
              <div className="studio-sessions-hub">
                <div className="studio-hub-new" aria-label="New">
                  <span className="studio-hub-new-label">New</span>
                  <div className="studio-hub-new-grid">
                    <button type="button" className="studio-hub-new-btn" onClick={() => { newSession(); setPrevHubRoute('studio'); setStudioHubOpen(false); }}>
                      <MessageSquare size={18} strokeWidth={1.7} />
                      <span>Chat</span>
                    </button>
                    <button type="button" className="studio-hub-new-btn" onClick={() => { setStudioHubOpen(false); newCanvas(); }}>
                      <Workflow size={18} strokeWidth={1.7} />
                      <span>Canvas</span>
                    </button>
                    <button type="button" className="studio-hub-new-btn" onClick={() => { setStudioHubOpen(false); newDesign(); }}>
                      <PenTool size={18} strokeWidth={1.7} />
                      <span>Designer</span>
                    </button>
                  </div>
                </div>
                <SessionSwitcherBody
                  activeId={activeSessionId}
                  autoFocusSearch={false}
                  className="studio-sessions-body"
                  manageMode
                  onAfterPick={() => { setPrevHubRoute('studio'); setStudioHubOpen(false); }}
                />
                <div className="browser-float-dock studio-float-dock" role="navigation" aria-label="Studio sections">
                  <div className="browser-seg">
                    <button type="button" className="is-on" aria-pressed="true"><Clock size={16} />Recents</button>
                    <button type="button" className="studio-seg-soon" disabled title="Coming soon"><Folder size={16} />Projects<span className="studio-hub-soon">Soon</span></button>
                  </div>
                  <button
                    ref={fabNewPop.ref}
                    type="button"
                    className="studio-hub-fab"
                    aria-label="New"
                    aria-haspopup="menu"
                    aria-expanded={fabNewPop.open}
                    onClick={fabNewPop.toggle}
                  >
                    <Plus size={22} strokeWidth={2.2} />
                  </button>
                </div>
                <Popover open={fabNewPop.open} anchor={fabNewPop.ref} onClose={fabNewPop.close} placement="top-start" align="end" width={200} label="New">
                  <div className="pc-menu" role="menu">
                    <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { fabNewPop.close(); newSession(); setPrevHubRoute('studio'); setStudioHubOpen(false); }}>
                      <MessageSquare size={15} /><span>Chat</span>
                    </button>
                    <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { fabNewPop.close(); setStudioHubOpen(false); newCanvas(); }}>
                      <Workflow size={15} /><span>Canvas</span>
                    </button>
                    <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { fabNewPop.close(); setStudioHubOpen(false); newDesign(); }}>
                      <PenTool size={15} /><span>Designer</span>
                    </button>
                    <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { fabNewPop.close(); setStudioHubOpen(false); openOmni(); }}>
                      <Network size={15} /><span>Omnicanvas</span>
                    </button>
                  </div>
                </Popover>
              </div>
            ) : null}
          </div>
          {inStudioSession ? (
            <StudioMobileTabs tab={mobileStudioTab} running={running} onChange={handleMobileStudioTab} />
          ) : (
            <MobileHubBar studioHubOpen={studioHubOpen} onOpenStudio={() => { openSpace(SPACES[0]); setStudioHubOpen(true); }} />
          )}
        </main>
        <SidePanel />
        <Lightbox />
        <TextLightbox />
        <SketchEditor />
        <TraceControl />
        <CommandPalette />
        <Toasts />
        <TooltipLayer />
        <WriterLockPanel />
      </div>
    </TopbarSlotContext.Provider>
  );
}
