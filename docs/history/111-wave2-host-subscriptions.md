# 111 — Oleada 2: Suscripciones del equipo (Antigravity, Codex/ChatGPT, Claude Code) (2026-12-25)

## Resumen
Integración de cuentas locales de suscripción (**Antigravity**, **Codex / ChatGPT** y **Claude Code**) en **Models & Access** con **paridad completa del Director** (herramientas de la app OGS + análisis multimodal de imágenes) aprovechando las sesiones oficiales ya existentes en el equipo del usuario, sin leer archivos de credenciales y sin fallback silencioso a APIs de pago.

## Cambios clave
- **Puente servidor endurecido (`server/host-accounts.js`, `server/host-accounts-parse.js`, `server/host-accounts.d.ts`, `server/local-store.js`):**
  - Rutas **POST-only** protegidas por loopback + `X-OGS: 1` + `Origin`: `POST /x/store/accounts/probe`, `POST /x/store/accounts/test` y `POST /x/store/accounts/chat`.
  - Lista cerrada estricta de binarios oficiales (`agy`, `codex`, `claude`) con `shell: false`, `env` filtrado por lista blanca (sin heredar `OPENAI_API_KEY` ni secretos del entorno), `cwd` temporal vacío (`ogs-host-*`), single-flight en probe, máximo 2 chats concurrentes (`429`), límites de salida/diagnóstico/inactividad y limpieza de árbol de procesos (grupo POSIX `-pid` + `SIGKILL` de respaldo; `taskkill /T /F` en Windows).
  - ACP v1 conforme (`protocolVersion: 1`, `clientCapabilities: {}`, sondeo `session/new`, denegación inmediata de `session/request_permission` y `-32601` para otras peticiones servidor→cliente).
  - Claude Code ejecutado con `--tools "" --strict-mcp-config --mcp-config <empty>` para aislar herramientas/MCP globales por defecto.
  - **Paridad completa del Director:** puente de `ToolSpec[]` de OGS mediante bloques `ogs-tool-call` validados contra la lista blanca de herramientas de la petición → emisión nativa OpenAI SSE `delta.tool_calls` (`finish_reason: 'tool_calls'`), de modo que OGS sigue siendo el único ejecutor de sus herramientas. Transporte nativo de imágenes (máx. 8 / 10 MiB): `-i <scratch>/img-N` en Codex, bloques `{ type: 'image' }` en ACP `session/prompt` y `--input-format stream-json` con bloques Anthropic base64 en Claude.
- **Motor LLM y presupuesto (`src/engine/providers/hostAccount.ts`, `src/engine/providers/llm.ts`, `src/engine/llmCatalog.ts`, `src/engine/budget.ts`, `src/engine/money/transport.ts`):**
  - `LlmProviderId: 'host_account'` con `tools: true, vision: true` y sin fallback silencioso a APIs de pago.
  - Eliminado el `$0` incondicional para `host_account` y routers `local_gateway` (solo `ollama`/`lmstudio` marcan `$0`; el resto pasa por control de presupuesto si está activo).
- **Endurecimiento gateway local (`server/local-gateway.js`, `server/store-admin.js`, `server/store-sqlite.js`):**
  - Timeout de inactividad durante el streaming del cuerpo (`15s` GET / `120s` POST) y limpieza de `settings.localGateways[].apiKey` en exportaciones ZIP.
- **UX amigable sin jerga (`HostAccountsSection.tsx`, `ProvidersTab.tsx`, `AgentTab.tsx`, `WelcomeModal.tsx`, `AccessBadge.tsx`):**
  - Detección en vivo al abrir **Models & Access** con botones de 1 clic (**Use for my agent**, **Check sign-in**, **Stop using**, **Check again**, **Get \<App\>**).

## Verificación
- `npm run map && npm run check`: **22/22 PASS**.
- Tests dirigidos (mocks CLI + seguridad + UI + herramientas/visión): `hostAccounts.test.ts`, `hostAccountsTools.test.ts`, `hostAccountsUi.test.tsx`, `modelsAccessUi.test.tsx`, `localGateway.test.ts`, `openrouterFree.test.ts`, `nvidiaProvider.test.ts`, `provider-proxy.test.ts`, `settings-layout.test.ts`.
- *Nota honesta:* las pruebas de CLI en esta rama usan mocks deterministas; la prueba en vivo contra binarios reales (`agy`, `codex`, `claude`) queda lista para ejecutarse en `dev:sandbox` con las cuentas del equipo.
