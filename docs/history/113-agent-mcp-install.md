# 113 — Instalación asistida de MCPs por el agente desde el chat (`Preparar → Aprobar`) (2026-12-27)

## Resumen
Expone el área `mcp` en el Command Registry (ADR 0030) para que el agente Director pueda listar, detectar, instalar (URL remota o comando local `stdio`), conectar, ajustar permisos por herramienta, detener y eliminar servidores MCP directamente desde el chat, siempre detrás de consentimiento explícito del usuario (`consent: true`) y con tarjeta dedicada `McpConsentCard`.

## Cambios clave
- **Motor de comandos con consentimiento explícito (`src/engine/commands/types.ts`, `registry.ts`, `run.ts`, `src/engine/agent/commandCalls.ts`):**
  - Bandera `consent?: boolean` en `CommandSpec`: exige aprobación humana para callers no-UI (`agent`, `cli`, `external`), congela y verifica `review().signature` (anti-TOCTOU), exige ejecución aislada (un comando `consent` por aprobación, sin mezclar ni encadenar `$1`), y limpia secretos efímeros al cancelar o re-ofrecer revisión (`refreshCommandReview`).
  - Pausa de timers del turno (`pauseTurnGuards` / `resumeTurnGuards` en `src/engine/agent/turnGuard.ts`) mientras el usuario revisa una tarjeta de aprobación, y `roundBack` acotado (`< 2` en `llmTurn.ts`) al conectar un MCP para usarlo en el mismo turno.
- **7 comandos MCP (`src/engine/mcp/commands.ts`, `src/engine/mcp/mcpClient.ts`):**
  - `mcp.list({ scan? })` (`read`, 100% puro: nunca muta `settings` ni desconecta servidores), `mcp.add_url`, `mcp.add_stdio`, `mcp.connect`, `mcp.set_tools` (deltas `enable`/`disable` y lista `allowed`, bloqueando deltas sobre `'*'` en servidores desconectados), `mcp.disconnect` y `mcp.remove` (con `review()` legible).
  - Dedup canónico de URLs (`canonicalMcpUrl`), rollback completo si falla la conexión y verificación SHA-256 `configHash` persistente para `source: 'chat'` en `server/mcp-bridge.js` (sin tabla volátil en RAM, sobrevive reinicios, rechaza secretos literales en `args`, rutas relativas `.\`/`..\`/`..`, y `envKeys` protegidas o de prototipo).
- **Tarjeta dedicada `McpConsentCard` y paridad en Settings (`src/components/chat/McpConsentCard.tsx`, `CommandApprovalCard.tsx`, `src/components/shell/settings/McpServersSection.tsx`, `src/styles/chat-cards.css`):**
  - `McpConsentCard` muestra `McpServerIcon`, caja monoespaciada con URL/comando, banner visible de advertencia (`workspace`, `chat`, `*`), y campos de contraseña opcionales (Bearer token / `envKeys`) que viajan directo de React al servidor en RAM sin pasar nunca por el LLM ni el historial.
  - `McpServersSection` suma inputs de Bearer token y `envKeys` en el detalle al reconectar y paridad de advertencia `danger` para `source: 'chat'`.

## Verificación
- **Auditorías:** 2 rondas de auditoría paralela independiente (Seguridad/Generalista + Primeros Principios UX/Arquitectura) con reproducciones empíricas en `/tmp`; todos los P0/P1/M1-M3 cerrados.
- **Checks:** `npm run map && npm run check` → **22/22 PASS**.
- **Tests:** `tests/mcpBridge.test.ts` (`10/10`), `tests/mcpCommands.test.ts` (`4/4`), `tests/mcpUi.test.tsx` (`6/6`), `tests/commands-core.test.ts` (`28/28`), `tests/modelsAccessUi.test.tsx` (`14/14`) → **62/62 PASS**.
