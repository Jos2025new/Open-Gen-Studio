/** Checked by map.mjs: Entrega 1 web research contract. */
export default [
  {
    id: 'web-research',
    what: 'Investigación web (0 claves obligatorias, 4 plugins opcionales + cascada keyless): toggle Web compacto apagado por sesión, /x/web-research montado en Vite y standalone con cascada LangSearch/Tavily/Exa/Consensus -> Scaff -> FreeSerp -> Tavily keyless, contención untrustedWeb y tarjeta con extractos.',
    sides: [
      ['server/web-research-providers.mjs', 'export function buildProviderCascade('],
      ['server/web-research.mjs', 'export function createWebResearchMiddleware('],
      ['vite.config.ts', "webResearchPlugin({ dataDir: process.env.DATA_DIR || 'data' })"],
      ['server/standalone.mjs', "webResearchPlugin({ dataDir: resolve(root, dataDir ?? 'data') }).configurePreviewServer(fakeViteServer);"],
      ['src/engine/webResearch.ts', 'export function untrustedWebBlockReason('],
      ['src/engine/agent/llmTurn.ts', '...(webResearchEnabled ? [RESEARCH_WEB_TOOL] : [])'],
      ['src/engine/agent/turnToolLoop.ts', "if (call.name === 'research_web')"],
      ['src/engine/agent/runtimeShared.ts', 'if (untrustedWeb) return false;'],
      ['src/components/composer/WebToggle.tsx', 'export function WebToggle()'],
      ['src/components/chat/WebResearchCard.tsx', 'export function WebResearchCard('],
      ['src/components/shell/settings/WebSearchPluginsSection.tsx', 'export function WebSearchPluginsSection()'],
    ],
    tests: ['tests/webResearchPlugins.test.ts', 'tests/webResearchServer.test.ts', 'tests/webResearchAgent.test.ts', 'tests/webResearchUi.test.tsx'],
  },
];
