# 111 — Oleada 2: Suscripciones del equipo (Antigravity, Codex/ChatGPT, Claude Code) (2026-12-25)

## Resumen
Integración de cuentas locales de suscripción (**Antigravity**, **Codex / ChatGPT** y **Claude Code**) en **Models & Access** para usar el Director/chat de Open Gen Studio con `$0` de coste API aprovechando las sesiones oficiales ya existentes en el equipo del usuario.

## Cambios clave
- **Puente servidor de cuentas locales (`server/host-accounts.js`, `server/host-accounts.d.ts`, `server/local-store.js`):**
  - Rutas protegidas por loopback + `X-OGS: 1` + `Origin`: `GET /x/store/accounts`, `POST /x/store/accounts/test` y `POST /x/store/accounts/chat`.
  - Lista cerrada estricta de binarios oficiales (`agy`, `codex`, `claude`) con `shell: false`, sin leer nunca archivos de credenciales del equipo.
  - Sondeo real por CLI oficial (`agy --version` + `agy acp` `initialize`; `codex --version` + `codex login status`; `claude --version` + `claude auth status`).
  - Streaming SSE compatible con OpenAI para los 3 runtimes (`agy acp` JSON-RPC `initialize → session/new → session/prompt → session/update`, `codex exec --json --skip-git-repo-check -` y `claude -p --output-format stream-json --verbose`), con cierre explícito de `stdin` y limpieza de subprocesos al abortar.
- **Motor LLM (`src/engine/providers/hostAccount.ts`, `src/engine/providers/llm.ts`, `src/engine/llmCatalog.ts`, `src/engine/money/transport.ts`):**
  - Nuevo `LlmProviderId`: `'host_account'` con `$0` de coste API, sin fallback silencioso a APIs de pago.
- **UX amigable sin jerga (`HostAccountsSection.tsx`, `ProvidersTab.tsx`, `AgentTab.tsx`, `WelcomeModal.tsx`, `AccessBadge.tsx`):**
  - Detección en vivo al abrir **Models & Access** con botones de 1 clic (**Use for my agent**, **Test**, **Disconnect**, **Check again**, **Get \<App\>**) y etiquetas `Subscription` / `Active` / `Ready` / `Sign in needed` / `Not installed`.

## Verificación
- `npm run map && npm run check`: **22/22 PASS**.
- Tests dirigidos: `hostAccounts.test.ts` (13/13), `hostAccountsUi.test.tsx` (5/5), `modelsAccessUi.test.tsx` (10/10), `localGateway.test.ts` (12/12), `openrouterFree.test.ts` (9/9), `nvidiaProvider.test.ts` (5/5), `provider-proxy.test.ts` (11/11), `settings-layout.test.ts` (7/7).
