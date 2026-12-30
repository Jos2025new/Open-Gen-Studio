/** Checked by map.mjs: Entrega 1 web research contract. */
export default [
  {
    id: 'web-research',
    what: 'Investigación web (100% keyless): toggle Web compacto apagado por sesión, /x/web-research montado en Vite y standalone con cascada Scaff -> FreeSerp -> Tavily keyless, contención untrustedWeb y tarjeta con extractos.',
    sides: [
      ['server/web-research.mjs', "export const SCAFF_SEARCH_URL = 'https://search.scaff.dev/api/search';"],
      ['vite.config.ts', 'webResearchPlugin()'],
      ['server/standalone.mjs', 'webResearchPlugin().configurePreviewServer(fakeViteServer);'],
      ['src/engine/webResearch.ts', 'export function untrustedWebBlockReason('],
      ['src/engine/agent/llmTurn.ts', '...(webResearchEnabled ? [RESEARCH_WEB_TOOL] : [])'],
      ['src/engine/agent/turnToolLoop.ts', "if (call.name === 'research_web')"],
      ['src/engine/agent/runtimeShared.ts', 'if (untrustedWeb) return false;'],
      ['src/components/composer/WebToggle.tsx', 'export function WebToggle()'],
      ['src/components/chat/WebResearchCard.tsx', 'export function WebResearchCard('],
    ],
    tests: ['tests/webResearchServer.test.ts', 'tests/webResearchAgent.test.ts', 'tests/webResearchUi.test.tsx'],
  },
];
