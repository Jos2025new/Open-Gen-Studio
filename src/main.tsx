import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Inter stays for the Designer's text (engine/design/doc.ts uses 'Inter Variable'); the app UI uses DM Sans.
import '@fontsource-variable/inter';
import '@fontsource/dm-sans/400.css';
import '@fontsource/dm-sans/500.css';
import '@fontsource/dm-sans/600.css';
import '@fontsource/outfit/600.css';
import '@fontsource/outfit/700.css';
import '@xyflow/react/dist/style.css';
import { loadCatalogs } from './engine/catalog';
import { autoActivateOpenRouterAfterOAuth } from './engine/llmCatalog';
import { startKeySync } from './engine/providerKeys';
import { syncMcpStatus } from './engine/mcp/mcpClient';
import { completeOpenRouterPkceFromUrl } from './engine/providers/openrouterFree';
import { toast, useStore } from './store/store';
// Registers the load migration into the store; explicit so a saved v1 graph is upgraded whatever else loads first.
import './engine/nodecore/migrate';
// Registers Designer and Nodes hooks into storeBindings so src/store/store.ts never statically imports domain modules.
import './engine/storeWiring';
import './styles/tokens.css';
import './styles/accents.css';
import './styles/soft-contrast.css';
import './styles/high-contrast.css';
import './styles/accessibility.css';
import './styles/hierarchy.css';
import './styles/base.css';
import './styles/ui.css';
import './styles/shell.css';
import './styles/shell-panels.css';
import './styles/lightbox.css';
import './styles/composer.css';
import './styles/media-capsule.css';
import './styles/chat.css';
import './styles/chat-cards.css';
import './styles/web-research.css';
import './styles/chat-profiles.css';
import './styles/node.css';
import './styles/node-system.css';
import './styles/designer.css';
import './styles/designer-export.css';
import './styles/prompt-box.css';
import './styles/designer-connected.css';
import './styles/designer-connected-2.css';
import './styles/right-panel-modular.css';
import './styles/contextual-strip.css';
import './styles/sidebar-nav.css';
import './styles/home.css';
import './styles/space.css';
import './styles/media-quick.css';
import './styles/save-guard.css';
import './styles/writer-lock.css';
import './styles/studio.css';
import './styles/node-side.css';
import './styles/designer-side.css';
import './styles/node-notices.css';
import './styles/responsive-touch.css';
import './styles/shell-responsive.css';
import './styles/designer-mobile-dock.css';
import './styles/tablet-layout.css';
import './styles/studio-polish.css';
import './styles/browser-chrome.css';
import './styles/mobile-hub-bar.css';
import './styles/studio-hub-desktop.css';
import { App } from './App';
import { installDoneNotice } from './lib/doneNotice';
import { installOwnFonts } from './engine/fontFiles';
import { installBrandStarts, installTokenSync } from './engine/design/tokenBind';
import { installBrandSync } from './engine/brandSync';
import { installActiveKit } from './engine/activeKit';
import { installDoneSignal } from './lib/doneSignal';
import { installBoardAutoOpen } from './lib/studioBoard';
import { watchAccessibility } from './lib/theme';
import { installDiagnostics, markFirstRender } from './lib/diagnostics';
import { installHomeAutoClose, installHomeKeyGuard } from './components/shell/homeGuard';

installHomeKeyGuard();
watchAccessibility();
installDiagnostics();
installHomeAutoClose();
installBoardAutoOpen();
installDoneNotice();
installDoneSignal();
installTokenSync();
installBrandSync();
installBrandStarts();
installActiveKit();
installOwnFonts();

startKeySync();
void syncMcpStatus();
if (typeof window !== 'undefined' && window.location.search.includes('code=')) {
  const oauthHref = window.location.href;
  const stripOAuthCode = () => {
    const clean = new URL(window.location.href);
    clean.searchParams.delete('code');
    window.history.replaceState({}, '', clean.pathname + clean.search + clean.hash);
  };
  const runOAuthCallback = () => {
    void completeOpenRouterPkceFromUrl(oauthHref)
      .then((done) => {
        if (!done) return;
        stripOAuthCode();
        const autoActivateFree = autoActivateOpenRouterAfterOAuth();
        void loadCatalogs({ force: true });
        toast(
          autoActivateFree
            ? 'OpenRouter Free is ready and active for your agent'
            : 'OpenRouter connected via OAuth',
          'success',
        );
      })
      .catch((err) => {
        stripOAuthCode();
        const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
        console.error('[OGS OpenRouter OAuth]', err);
        toast(`OpenRouter OAuth did not complete${detail}. Start OAuth again in Settings → Models & Access.`, 'error');
      });
  };
  if (useStore.getState().hydrated) {
    runOAuthCallback();
  } else {
    const unsub = useStore.subscribe((s) => {
      if (s.hydrated) {
        unsub();
        runOAuthCallback();
      }
    });
  }
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
markFirstRender();

// Diagnostic bank is opt-in and checks sandbox origin before exposing any actions.
if (import.meta.env.VITE_OGS_SANDBOX === '1' && location.port === '5183' && new URLSearchParams(location.search).has('bench')) void import('./lib/designerBench');
