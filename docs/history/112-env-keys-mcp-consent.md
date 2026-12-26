# 112 — Detección de entorno, MCP con consentimiento y capacidad tools en gateways locales (2026-12-26)

## Resumen
Cierre del frente **Environment + MCP** en **Models & Access**: importación segura de claves API desde variables de entorno sin exponer secretos, puente MCP con descubrimiento pasivo y consentimiento por servidor y por herramienta, y corrección de capacidad `tools` declarada en `localGateway.ts`.

## Cambios clave
- **Detección e importación desde entorno (`server/keys.js`, `server/local-store.js`, `src/engine/providerKeys.ts`, `src/components/shell/settings/ProvidersTab.tsx`):**
  - Rutas `POST`-only `/x/store/keys/env/probe` y `/x/store/keys/env/import` sobre lista cerrada de variables (`OPENROUTER_API_KEY`, `NVIDIA_API_KEY`, `NVIDIA_NIM_API_KEY`, `FAL_KEY`, `FAL_API_KEY`, `NANOGPT_API_KEY`, `ATLAS_API_KEY`, `ATLASCLOUD_API_KEY`).
  - Nunca devuelve valores reales al navegador: solo nombre de variable, últimos 4 caracteres y estado; al pulsar **Import** / **Import all new**, el servidor guarda directamente en el llavero (`secret-tool` o `keys.json` modo 600) y devuelve únicamente el marcador `ogs:****1234`.
- **MCP con consentimiento (`server/mcp-discover.js`, `server/mcp-bridge.js`, `src/engine/mcp/mcpClient.ts`, `src/components/shell/settings/McpServersSection.tsx`, `src/engine/agent/llmTurn.ts`, `src/engine/agent/turnToolLoop.ts`):**
  - **Descubrimiento pasivo (`POST /x/store/mcp/discover`):** lee configuraciones estándar de Claude, Cursor, Antigravity, Codex y `.mcp.json` del workspace sin ejecutar procesos ni exponer valores de `env`/`headers`.
  - **Conexión y ejecución con consentimiento (`POST /x/store/mcp/connect`, `/disconnect`, `/status`, `/call`):** soporte para Streamable HTTP (JSON y SSE, protección SSRF bloqueando `http://` remoto, LAN/metadata y redirecciones `3xx`) y stdio local (`shell: false`, `env` por lista blanca, limpieza de árbol de procesos en `Stop`).
  - **Consentimiento en UI y agente:** confirmación contextual inline mostrando el comando exacto antes de ejecutar cualquier servidor stdio, control granular por herramienta (`Tools (M/N)`) y botón `Stop` inmediato. Las herramientas consentidas se exponen al Director como `mcp__<server>__<tool>`.
  - Limpieza de `settings.mcpServers[].authHeader` en exportaciones ZIP (`server/store-admin.js`, `server/store-sqlite.js`).
- **Deuda menor (`src/engine/providers/localGateway.ts`):**
  - `parseOpenAiModels` respeta `tools: false`, `capabilities.tools: false`, `capabilities.function_calling: false` y `supported_parameters` cuando el gateway declara que un modelo no soporta herramientas.

## Verificación
- `npm run map && npm run check`: ver resultado de cierre.
- Tests dirigidos: `tests/localGateway.test.ts`, `tests/envKeys.test.ts`, `tests/mcpBridge.test.ts`, `tests/mcpUi.test.tsx`, `tests/modelsAccessUi.test.tsx`.
