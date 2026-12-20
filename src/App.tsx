import { useEffect, useRef, useState } from 'react';
import { newSession, setUi, useStore } from './store/store';
import { MessageSquare, Network, PenTool, Plus, Workflow } from './components/ui/icons';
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
import { setStudioHub, useStudioHub } from './lib/studioHub';
import { MobileHubBar } from './components/shell/MobileHubBar';
import { SessionsPanel } from './components/shell/SessionsPanel';
import { PanelEmbed } from './components/shell/panelEmbed';
import { newCanvas, newDesign, openHome, openLibrary, openOmni } from './components/shell/navModel';
import { MOBILE_MAX } from './lib/breakpoints';
import { setStudioBoard, useStudioBoard } from './lib/studioBoard';
import { CreateSpace } from './components/space/CreateSpace';
import { TraceControl } from './components/shell/TraceControl';
import { WriterLockPanel } from './components/shell/WriterLockPanel';
import { WelcomeModal } from './components/shell/WelcomeModal';
import { resetTextScale, stepTextScale } from './lib/theme';
import { toast } from './store/toasts';
import './store/writerHandoff';

export function App() {
  const hydrated = useStore((s) => s.hydrated);
  const activeSessionId = useStore((s) => s.activeSessionId);
  const workspace = useStore((s) => s.ui.workspace);
  const home = useStore((s) => !!s.ui.home);
  const homeTab = useStore((s) => s.ui.homeTab ?? 'home');
  const space = useStore((s) => s.ui.space);
  const omni = useStore((s) => !!s.ui.omni);
  const panel = useStore((s) => s.ui.panel);
  const running = useStore((s) => Object.values(s.generations).filter((g) => g.status === 'running' || g.status === 'queued').length);
  const board = useStudioBoard();
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [mobileStudioTab, setMobileStudioTab] = useState<StudioMobileTab>('chat');
  const [prevHubRoute, setPrevHubRoute] = useState<'home' | 'create' | 'tools' | 'library' | 'studio'>('studio');
  const studioHubOpen = useStudioHub();
  const fabNewPop = usePopover();
  const prevBoardOpen = useRef(board.open);
  const prevActiveSessionId = useRef(activeSessionId);
  useEffect(() => {
    if (prevActiveSessionId.current !== activeSessionId) {
      prevActiveSessionId.current = activeSessionId;
      setPrevHubRoute('studio');
      setStudioHub(false);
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
    else if (studioHubOpen) setPrevHubRoute('studio');
    if (home || space || omni || workspace !== 'chat' || panel === 'gallery') setStudioHub(false);
  }, [home, homeTab, space, omni, workspace, panel, studioHubOpen]);

  const inStudio = !home && !space && !omni && workspace === 'chat';
  const inStudioSession = inStudio && !studioHubOpen;
  const inWorkspaceDrill = !home && !space && !studioHubOpen && (inStudioSession || workspace !== 'chat' || omni);
  const handleBackToHub = () => {
    if (prevHubRoute === 'library') openLibrary();
    else if (prevHubRoute === 'home') openHome();
    else if (prevHubRoute === 'create') setUi({ workspace: 'chat', home: false, space: 'create', panel: null });
    else if (prevHubRoute === 'tools') setUi({ workspace: 'chat', home: false, space: 'tools', panel: null });
    else { setStudioHub(true); setUi({ home: false, space: undefined, workspace: 'chat', omni: false, panel: null }); }
  };


  useEffect(() => {
    if (!hydrated) return;
    const st = useStore.getState();
    try {
      const s = st.sessions[st.activeSessionId];
      const hasContent = Boolean(s && (s.feed.length || s.docs.length || s.graph.nodes.some((n) => n.data?.kind !== 'ref' && !n.omni)));
      if (localStorage.getItem('ogs:studio-board') === null && !hasContent) setStudioBoard({ open: false });
    } catch { /* storage unavailable */ }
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented) return;
      const ui = useStore.getState().ui;
      const inDesignerCanvas = ui.workspace === 'designer' && !ui.home && !ui.space && !ui.omni && !ui.settingsOpen;
      if (inDesignerCanvas) return;
      if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') {
        e.preventDefault();
        const next = stepTextScale(1);
        toast(`Text size: ${Math.round(next * 100)} %`);
      } else if (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract') {
        e.preventDefault();
        const next = stepTextScale(-1);
        toast(`Text size: ${Math.round(next * 100)} %`);
      } else if (e.key === '0' || e.code === 'Numpad0') {
        e.preventDefault();
        resetTextScale();
        toast('Text size: 100 %');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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
          <TopBar slotRef={setSlot} onBackToHub={inWorkspaceDrill ? handleBackToHub : undefined} studioHubOpen={studioHubOpen} />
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
                <PanelEmbed.Provider value>
                  <SessionsPanel
                    titleOverride="Studio"
                    showHeaderSearch
                    onOpenSession={() => { setPrevHubRoute('studio'); setStudioHub(false); }}
                    rightDockSlot={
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
                    }
                  />
                </PanelEmbed.Provider>
                <Popover open={fabNewPop.open} anchor={fabNewPop.ref} onClose={fabNewPop.close} placement="top-start" align="end" width={200} label="New">
                  <div className="pc-menu" role="menu">
                    <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { fabNewPop.close(); newSession(); setPrevHubRoute('studio'); setStudioHub(false); }}>
                      <MessageSquare size={15} /><span>Chat</span>
                    </button>
                    <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { fabNewPop.close(); setStudioHub(false); newCanvas(); }}>
                      <Workflow size={15} /><span>Canvas</span>
                    </button>
                    <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { fabNewPop.close(); setStudioHub(false); newDesign(); }}>
                      <PenTool size={15} /><span>Designer</span>
                    </button>
                    <button type="button" role="menuitem" className="pc-menu-item" onClick={() => { fabNewPop.close(); setStudioHub(false); openOmni(); }}>
                      <Network size={15} /><span>Omnicanvas</span>
                    </button>
                  </div>
                </Popover>
              </div>
            ) : null}
          </div>
          {inStudioSession ? (
            <StudioMobileTabs tab={mobileStudioTab} running={running} onChange={handleMobileStudioTab} />
          ) : inWorkspaceDrill ? null : (
            <MobileHubBar />
          )}
        </main>
        <SidePanel />
        <Lightbox />
        <TextLightbox />
        <SketchEditor />
        <TraceControl />
        <CommandPalette />
        <WelcomeModal />
        <Toasts />
        <TooltipLayer />
        <WriterLockPanel />
      </div>
    </TopbarSlotContext.Provider>
  );
}
