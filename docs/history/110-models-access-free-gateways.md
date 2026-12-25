# 110 — Models & Access: cuotas gratuitas, NVIDIA NIM y gateways locales (2026-12-25)

## Resumen
Primera oleada del sistema **Models & Access** para usar Open Gen Studio sin pagar una API o con acceso guiado a cuotas gratuitas y routers locales, dejando listo el contrato para la Oleada 2 de suscripciones del equipo (`Antigravity`, `Codex / ChatGPT`, `Claude Code`).

## Cambios clave
- **Contrato compartido (`src/engine/accessTypes.ts`, `src/engine/types.ts`, `src/store/storeTypes.ts`):** `AccessKind` (`subscription | free | api | local`), `AccountStatus`, `WAVE2_ACCOUNT_SLOTS`, `LocalGatewayConfig`, `LOCAL_GATEWAY_PRESETS`, `KeyProviderId`, y `LlmProviderId` extendido con `nvidia` y `local_gateway`.
- **OpenRouter `:free` + OAuth PKCE + Anti-Fallback (`src/engine/providers/openrouterFree.ts`, `src/engine/providers/llm.ts`, `src/main.tsx`):**
  - Soporte a `openrouter/free` y modelos `:free` con consulta de cuota diaria (`GET /api/v1/key`).
  - Bloqueo duro (`assertNoPaidFallback` pre-flight y por chunk SSE + `allow_fallbacks: false`) para impedir que un modelo gratuito caiga silenciosamente a pago.
  - Flujo OAuth PKCE (`S256`) que guarda la clave directamente en `server/keys.js` (nunca en `state.json`).
- **NVIDIA NIM hospedado (`src/engine/providers/nvidia.ts`, `server/keys.js`, `server/provider-proxy.js`, `src/lib/providerFetch.ts`):**
  - Host `integrate.api.nvidia.com` añadido a la lista cerrada `KEYED_HOSTS` con enlace guiado a `build.nvidia.com`.
- **Gateways locales compatibles con OpenAI (`server/local-gateway.js`, `server/local-store.js`, `src/engine/providers/localGateway.ts`):**
  - Proxy separado `POST /x/store/local-gateway` estrictamente **loopback-only** (`127.0.0.1`, `localhost`, `[::1]`), sin credenciales en URL, rutas acotadas (`/models`, `/chat/completions`) y rechazo de redirecciones `3xx` (`502`).
  - Presets para **OmniRoute**, **FreeLLMAPI**, **Ollama**, **LM Studio** y servicios compatibles, con *Test connection* y descubrimiento `/v1/models`.
- **UI `Models & Access` + Bienvenida (`SettingsPanel.tsx`, `ProvidersTab.tsx`, `LocalGatewaysSection.tsx`, `WelcomeModal.tsx`, `AccessBadge.tsx`, `LlmFilters.tsx`, `AgentTab.tsx`):**
  - Pestaña renombrada a **Models & Access** (preservando clave `'providers'`), 4 secciones (`Accounts & agents`, `Free & API providers`, `Local gateways`, `Notifications`), filtro `Free` y badges en selector, y asistente corto *"How do you want to use AI?"* en `WelcomeModal`.

## Verificación
- **Checks:** `npm run map && npm run check` → **22/22 PASS** (todos los módulos <= 30 KB, `css-units`, `paid-send`, `dead-exports`, `tsc`).
- **Tests:** suite completa Vitest **953/953 archivos PASS** (`6,838` tests pasando, `0` fallos), incluyendo `openrouterFree.test.ts`, `nvidiaProvider.test.ts`, `localGateway.test.ts` (adversariales anti-SSRF/redirect) y `modelsAccessUi.test.tsx`.
- **Auditoría Neon (KISS + seguridad) + Verificación visual (`dev:sandbox` 1280×800 y 390×844):** corregidos `X-OGS-Local-Auth` en `LocalGatewaysSection`, `.catch()` en OAuth boot, DRY de `isFreeLlmModel`, ancho de `.set-nav` y `flex-wrap` del selector de Engine en `AgentTab`.
