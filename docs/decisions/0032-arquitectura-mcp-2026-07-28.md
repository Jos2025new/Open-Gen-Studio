# 0032 — Arquitectura MCP alineada a `2026-07-28`, seguridad por llamada y ruta OAuth 2.1

## Estado

Aceptado

Implementado en `task/agent-mcp-install` (el diagnóstico y diseño final de OAuth 2.1 / CIMD queda programado para sesión dedicada sobre el seam ya dejado).

## Fecha

2026-12-27

## Contexto

- Al contrastar nuestro puente MCP (`server/mcp-bridge.js`, `mcp-net.js`, `src/engine/mcp/*`) contra la especificación oficial MCP **`2026-07-28`** vía Context7 (`/websites/modelcontextprotocol_io_specification_2026-07-28`) y someter el diseño a un estratega externo escéptico de primeros principios, surgieron 4 puntos reales:
  1. **Versionado y modo stateless (`2026-07-28`):** `2026-07-28` (SEP-2575 / SEP-2567) elimina `initialize`, `notifications/initialized` y `Mcp-Session-Id`; cada petición declara su versión y capacidades en `_meta` y cabecera coincidente `MCP-Protocol-Version`, respondiendo `-32022 UnsupportedProtocolVersionError` ante incompatibilidad. Quedarse clavado en `2025-03-26` sin `MCP-Protocol-Version` rompe servidores modernos.
  2. **OAuth 2.1 y CIMD en apps locales:** OGS corre en `localhost` / `127.0.0.1:0` (`server/standalone.mjs`) y hoy no cuenta con un dominio HTTPS público permanente para hospedar un Client ID Metadata Document (CIMD); además `openrouterFree.ts` es un flujo propietario sin `state` ni discovery (no reutilizable), `server/keys.js` está acoplado a 5 proveedores de API keys y cada URL OAuth descubierta abre superficie SSRF.
  3. **Seguridad por llamada y `annotations`:** `normalizeTools()` descartaba `annotations`/`title`, y una vez conectado el servidor cualquier herramienta habilitada corría sin revisar argumentos ni detectar cambios (*rug-pull*) tras reconexión. La spec `2026-07-28` indica que las `annotations` (`readOnlyHint`, `destructiveHint`, etc.) **no son confiables** por sí solas.
  4. **Bridge propio vs `@modelcontextprotocol/client` v2:** OGS solo usa 4 métodos JSON-RPC (`server/discover` o `initialize`+`notifications/initialized`, `tools/list`, `tools/call`) y nuestro bridge ya resuelve defensas críticas que el SDK v2 no provee (SSRF IPv6 128-bit + IANA IPv4 + DNS pinning en socket + TLS `servername` + bloqueo `3xx` + tope `2 MiB` + corte SSE por `id` + `safeChildEnv` + `configHash` anti-TOCTOU + kill de grupo de procesos).

## Decisión

1. **Mantener el bridge propio (`server/mcp-*.js`) con disparador explícito de migración:** no migrar a `@modelcontextprotocol/client` v2 hoy. Reevaluar la migración (solo en `server/`, nunca en el bundle del navegador) únicamente si OGS requiere capacidades bidireccionales complejas: **Sampling** (llamadas inversas servidor→LLM), **Elicitation** (formularios interactivos del servidor) o **Resources / Subscriptions** (notificaciones push de recursos remotos tipo `fs.watch`).
2. **Negociación declarativa dual-era (`server/mcp-protocol.js` + `server/mcp-net.js`):**
   - Errores tipados `McpHttpError` (preservando `status`, `code: 'auth_required'` y `resourceMetadataUrl` de `WWW-Authenticate: Bearer resource_metadata="..."` RFC 9728) y `McpRpcError` (`code`, `data.supported`).
   - Perfiles declarativos `MODERN_VERSIONS = ['2026-07-28']` y `LEGACY_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26']`. Añadir `2027-*` en el futuro es 1 string.
   - Regla fail-closed: solo cae a `initialize` legacy ante incompatibilidad explícita de método/versión (`-32022` con versión legacy listada, `-32601`/`-32600`/`-32602`/`-32020`, HTTP `400`/`404`). Nunca hace fallback ante `401`/`403`, SSRF, red o timeout.
3. **Seam OAuth 2.1 listo hoy, diagnóstico completo en próxima sesión:**
   - `createHttpSession` expone el seam `authProvider` (`getHeaders()` + `onUnauthorized(err)` con 1 reintento controlado) y propaga `code: 'auth_required'` + `resourceMetadataUrl`.
   - En `stdio`, conforme a `2026-07-28`, las credenciales siguen viajando solo por variables de entorno (`envKeys` + `safeChildEnv`).
   - Ruta documentada para la próxima sesión de OAuth 2.1: crear `server/mcp-oauth.js` enchufado a `authProvider` (refactorizando `pinnedHttpPost → pinnedHttpRequest`) con RFC 9728 + RFC 8414/OIDC + verificación estricta PKCE `S256` (fail-closed) + `resource` RFC 8707 + prioridad `(1) client_id manual → (2) CIMD cuando exista dominio HTTPS oficial → (3) fallback DCR RFC 7591` + listener efímero `127.0.0.1:0` (RFC 8252, `state` en RAM) + namespace opt-in `mcp:<id>` en keyring.
4. **Confirmación por llamada + anti-rug-pull (`src/engine/mcp/toolGate.ts`):**
   - Preservar `annotations` y `title` sanitizados en `normalizeTools` / `McpToolInfo` como señales informativas en UI; **nunca** auto-aprobar basándose únicamente en `readOnlyHint: true`.
   - Aprobación de sesión en RAM ligada a `SHA-256(name + description + inputSchema + annotations)` (si el servidor muta la descripción o el schema al reconectar, la aprobación se invalida sola).
   - `McpConsentCard` muestra argumentos JSON sanitizados, badges informativos y acciones `Cancel` / `Allow once` / `Allow this session` / `Always allow` (bloqueado en `destructiveHint: true`).
   - `mcp_tool.invoke` permanece **fuera** del Command Registry (`allCommands()`), reutiliza `pauseTurnGuards`/`resumeTurnGuards` y se cancela sin replay en `settleInterruptedCommandCards()` tras un `F5`.

## Alternativas

- **Migrar hoy a `@modelcontextprotocol/client` v2:** descartado por churn reciente `v1 → v2` y porque obligaría a duplicar igualmente todo el endurecimiento de red/SSRF y aislamiento `stdio`.
- **Implementar OAuth 2.1 + CIMD completo en esta misma rama:** descartado por falta de dominio HTTPS oficial para CIMD y riesgo de abrir múltiples vectores SSRF/token sin una sesión dedicada de diseño y pruebas.
- **Auto-aprobar herramientas con `readOnlyHint: true`:** descartado explícitamente porque la spec `2026-07-28` clasifica las anotaciones como no confiables salvo en servidores confiables.
- **Exponer `mcp.call` en el Command Registry:** descartado para impedir que el LLM puenteé `mcpLookup` inmutable y evitar replay accidental tras recargar la página.

## Consecuencias

- **Positivas:** OGS nace compatible con servidores MCP `2026-07-28` y `2025-*` sin spaghetti de versiones; protege contra rug-pull y llamadas destructivas sin fatiga de confirmación; mantiene todos los módulos por debajo de 30 KB y deja el seam exacto para OAuth 2.1.
- **Pendientes asumidos:** los servidores MCP remotos que exijan login interactivo OAuth 2.1 (sin Bearer manual) quedarán cubiertos en la sesión dedicada de diagnóstico e implementación de `server/mcp-oauth.js`.
