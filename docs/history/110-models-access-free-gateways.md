# 110 — Models & Access: cuotas gratuitas, NVIDIA NIM y gateways locales (2026-12-25)

## Resumen
Primera oleada del sistema **Models & Access** para usar Open Gen Studio con cuotas gratuitas de agentes LLM y gateways locales compatibles con OpenAI, dejando listo el contrato para la Oleada 2 de suscripciones del equipo (`Antigravity`, `Codex / ChatGPT`, `Claude Code`).

## Cambios clave
- **Contrato compartido (`src/engine/accessTypes.ts`, `src/engine/types.ts`, `src/store/storeTypes.ts`):** `AccessKind` (`subscription | free | api | local`), `AccountStatus`, `WAVE2_ACCOUNT_SLOTS`, `LocalGatewayConfig`, `LOCAL_GATEWAY_PRESETS`, `KeyProviderId`, y `LlmProviderId` extendido con `nvidia` y `local_gateway`.
- **OpenRouter `:free` + OAuth PKCE + cuota diaria (`src/engine/providers/openrouterFree.ts`, `src/engine/providers/llm.ts`, `src/engine/catalog.ts`, `src/main.tsx`):**
  - Soporte a `openrouter/free` y modelos `:free` para el **agente LLM** (el cobro de imagen/vídeo de OpenRouter no cambia).
  - Parser de `GET /api/v1/key` alineado al formato documentado `free_model_daily_requests: { used, limit, remaining }` sin fabricar límites.
  - Protección de modo `openrouterFreeOnly`: el selector (`AgentTab`), `repickAgentModel()` y activar el toggle reemplazan modelos de pago; en envío se añade `allow_fallbacks: false` para `:free`, validación pre-flight y rechazo de respuesta SSE si el modelo devuelto es de pago.
  - Flujo OAuth PKCE (`S256`) que guarda la clave en `server/keys.js`, recarga catálogos al completar y limpia `?code=` con aviso accionable si falla.
- **NVIDIA NIM hospedado (`src/engine/providers/nvidia.ts`, `server/keys.js`, `server/provider-proxy.js`, `src/lib/providerFetch.ts`):**
  - Host `integrate.api.nvidia.com` en `KEYED_HOSTS` con enlace guiado a `build.nvidia.com`. Los precios USD por token no vienen en el catálogo de NIM, por lo que el motor de presupuesto trata su coste como no tarificado en catálogo.
- **Gateways locales compatibles con OpenAI (`server/local-gateway.js`, `server/local-store.js`, `src/engine/providers/localGateway.ts`):**
  - Proxy separado `POST /x/store/local-gateway` estrictamente **loopback-only** (`127.0.0.1`, `localhost`, `[::1]`), sin credenciales en URL, rutas acotadas (`/models`, `/chat/completions`) y rechazo de redirecciones `3xx` (`502`).
  - Presets para **OmniRoute**, **FreeLLMAPI**, **Ollama**, **LM Studio** y servicios compatibles, con invalidación de modelo/catálogo al cambiar entre gateways. Tokens locales opcionales se guardan en ajustes locales (excepción documentada en `docs/seguridad.md`).
- **UI `Models & Access` + Bienvenida (`SettingsPanel.tsx`, `ProvidersTab.tsx`, `LocalGatewaysSection.tsx`, `WelcomeModal.tsx`, `AccessBadge.tsx`, `LlmFilters.tsx`, `AgentTab.tsx`):**
  - Pestaña renombrada a **Models & Access** (preservando `'providers'`), 4 secciones (`Accounts & agents`, `Free & API providers`, `Local gateways`, `Notifications`), asistente *"How do you want to use AI?"*, filtro `Free` y badges en selector.

## Verificación (sobre el commit final)
- `npm run map && npm run check`: **22/22 PASS**.
- Suite completa Vitest (`npx vitest run --maxWorkers=2`): ejecutada sobre el commit definitivo (ver resultado de cierre).
- Verificación visual/adversarial en `dev:sandbox` (`1280×800` y `390×844`) y doble auditoría (Neon + externa).
