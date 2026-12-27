# 112 — Detección de entorno, MCP con consentimiento y pulido UX en Models & Access (2026-12-27)

## Resumen
Cierre del frente **Environment + MCP** en **Models & Access**: importación segura de claves API desde variables de entorno sin exponer secretos, puente MCP endurecido con descubrimiento pasivo y consentimiento por servidor y herramienta, rediseño UX/UI (jerarquía de 3 niveles, patrón Lista → Detalle `<` en MCP, marcas locales sin red) y corrección de capacidad `tools` declarada en `localGateway.ts`.

## Cambios clave
- **Detección e importación desde entorno (`server/keys.js`, `server/local-store.js`, `src/engine/providerKeys.ts`, `src/components/shell/settings/ProvidersTab.tsx`):**
  - Rutas `POST`-only `/x/store/keys/env/probe` y `/x/store/keys/env/import` sobre lista cerrada (`OPENROUTER_API_KEY`, `NVIDIA_API_KEY`/`NVIDIA_NIM_API_KEY`, `FAL_KEY`/`FAL_API_KEY`, `NANOGPT_API_KEY`, `ATLAS_API_KEY`/`ATLASCLOUD_API_KEY`), con límite de cuerpo 64 KiB y escrituras serializadas a `keys.json` (modo `0600`).
  - Nunca devuelve valores reales al navegador (y omite `last4` si el valor tiene `< 12` caracteres); devuelve únicamente el marcador `ogs:****...`.
- **MCP con consentimiento y endurecimiento (`server/mcp-net.js`, `server/mcp-discover.js`, `server/mcp-bridge.js`, `src/engine/mcp/mcpClient.ts`, `src/engine/agent/llmTurn.ts`, `src/engine/agent/turnToolLoop.ts`):**
  - **Descubrimiento pasivo (`POST /x/store/mcp/discover`):** lee configuraciones de Claude, Cursor, Antigravity, Codex TOML/JSON y `.mcp.json` (rechaza symlinks), con `configHash` SHA-256 anti-TOCTOU y redacción de secretos en `args` (incl. DSNs no-HTTP y `Bearer`/`Basic` embebidos).
  - **Puente seguro (`POST /x/store/mcp/connect|disconnect|status|call`):** Streamable HTTP/SSE con `StringDecoder`, validación IPv4/IPv6 de 128 bits, socket fijado a la IP resuelta (anti-DNS rebinding), sin redirecciones `3xx` y tope de `2 MiB`; `stdio` solo desde configs descubiertas con `expectedConfigHash`, `cwd` aislado, denylist estricta de `env`, tope `MAX_ACTIVE_SERVERS=4` y limpieza real del árbol de procesos (`SIGKILL` a `-pid`, 0 leaks de listeners `exit`).
  - **Saneamiento centralizado:** `sanitizeMcpServers` en exportación/importación ZIP, SQLite, commits y `PUT /x/store/state` (formato 1 y 2), además de `lookup` inmutable por turno con tags FNV-1a y fail-closed cuando el modelo declara `tools: false`.
- **Pulido UX/UI en Settings (`SettingsDialog.tsx`, `SettingsPanel.tsx`, `Settings.css`, `AccessBrandIcon.tsx`, `McpServersSection.tsx`, `LocalGatewaysSection.tsx`, `HostAccountsSection.tsx`, `ProvidersTab.tsx`):**
  - Modal de Settings `780px` en escritorio, jerarquía de 3 niveles con encabezado de pestaña, separación Gestalt (`2.25rem` entre secciones), separadores inset estilo iOS y limpieza de CSS muerto.
  - Patrón **Lista → Detalle (`<`)** en `MCP servers` con marcas locales (`McpMark`, `McpServerIcon` sin peticiones externas), switches de herramientas en vista de detalle, advertencia `workspace` con sanitización anti-bidi y eliminación segura en 2 pasos (`Remove…` → `Cancel` / `Remove`).
  - `Detect` + `+ Add` alineados en patrón F a la izquierda en las cuatro secciones, con deduplicación `localhost`/`127.0.0.1` en `Local apps`.
- **Deuda menor (`src/engine/providers/localGateway.ts`):**
  - `parseOpenAiModels` respeta `tools: false`, `capabilities.tools: false`, `capabilities.function_calling: false` y `supported_parameters`.

## Verificación
- **Checks de repositorio:** `npm run map && npm run check` → **22/22 PASS**.
- **Suite completa Vitest (`4d00551b`):** `npx vitest run --maxWorkers=2` → **960 passed | 5 skipped (965 archivos)**, **6,899 passed | 5 expected fail | 5 skipped (6,909 tests)**, 0 `MaxListenersExceededWarning`.
- **Batería dirigida + tests retroactivos:** `tests/localGateway.test.ts`, `tests/envKeys.test.ts`, `tests/mcpBridge.test.ts`, `tests/mcpUi.test.tsx`, `tests/modelsAccessUi.test.tsx`, `tests/hostAccountsUi.test.tsx`, `tests/settings-layout.test.ts` (**58/58 PASS**).
- **Auditorías:** 4 rondas de auditoría escéptica independiente (seguridad, KISS/DRY, adversariales, UX) cerradas sin P0/P1 abiertos + verificación visual en `dev:sandbox` (`1280×800` y `390×844`, 0 errores de consola).
