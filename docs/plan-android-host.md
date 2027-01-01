# Plan Multiplataforma OGS (`.exe`, `.AppImage`, `.apk`)

> Estado al 2027-01-01 · Rama: `task/android-foundation` (sobre `main` `b916edce`).

## 1. Arquitectura Acordada

- **Frontera TS/WASM vs. Rust:** UI, estado y motor creativo permanecen en TypeScript + React + Zustand + WASM (`src/`). La capa de host/SO vive en Rust (`src-tauri/`) bajo compilación dual `#[cfg(desktop)]` / `#[cfg(mobile)]`.
- **Loopback HTTP en Rust (`127.0.0.1:0` + token por arranque):** conserva `fetch()`, streaming SSE, `AbortSignal` y transferencia binaria nativa sin emular streams sobre IPC JSON.
- **4 primitivas mínimas en Android (Fase 1):** `GET /x/capabilities`, `/x/store/keys`, `POST /x/store/proxy` (SSE + SSRF guard) y `GET/HEAD /x/media` (relay binario sin CORS).
- **Cero *drift* Node ↔ Rust:** política única en `shared/host-policy.json` (`policyHash` SHA-256) + contrato único en `tests/contract/loopback.json` ejecutado tanto en Vitest (Node) como en `cargo test` (Rust).
- **Cero duplicación permanente de `store-sqlite`:** Android v1 usa IndexedDB + `navigator.storage.persist()` + backup ZIP. Solo se portará SQLite a Rust si reemplaza a Node en Desktop + Android en el mismo hito.

## 2. Test Points de Auditoría (TP1–TP4)

- **TP1 (`GET /x/capabilities`):** host (`node` | `rust`), flags granulares, `hostReadyMs`, `policyHash`.
- **TP2 (`GET /x/diag`):** `uptimeMs`, `rssBytes`, contadores (`proxyOk`/`proxyErr`/`mediaOk`/`mediaErr`) y ring buffer circular `recentEvents` (últimos 20 errores, sin secretos).
- **TP3 (`window.__OGS_DIAG__()` + botón *Copy diagnostics* en Settings → Data):** snapshot JSON en 1 clic (`TP1 + TP2 + TP3`, cuota IndexedDB, `firstRenderMs`, `wasmLoaded`, UA) para auditar Android real sin USB.
- **TP4 (`?trace=<etiqueta>` / `Ctrl+Alt+P`):** trazas de render/FX bajo demanda (ADR 0012).

## 3. Fases y Estado

| Fase | Estado | Entregables / Alcance |
|---|---|---|
| **Fase 1A** | Completa | `shared/host-policy.json`, `server/host-diag.mjs`, `hostFetch`, `capabilities`, `diagnostics`, botón *Copy diagnostics*, `tests/contract/loopback.json`. |
| **Fase 1B** | Completa | `src-tauri/src/lib.rs` dual Desktop/Mobile, `host_loopback.rs` + `cargo test`, configs separadas (`tauri.desktop.conf.json` / `tauri.android.conf.json`), `network_security_config.xml`. |
| **Fase 1C** | Completa | CI `build-desktop` + `build-android` (`aarch64` firmado + icono oficial), fix `fflate` + `smokeTestRuntime()` en `tauri-prepare.mjs`. Binarios verificados: `.AppImage` (146 MB), `.exe` (44 MB), `.apk` (23 MB). |
| **Fase 1.5** | Próxima sesión | Pulido UX móvil real: `safe-area-inset-*`, tamaños táctiles, teclado virtual, ocultar opciones desktop-only vía `capabilities.flags` (`hostAccounts`, `mcpStdio`, atajos `Ctrl`), calibración en móvil real con *Copy diagnostics*. |
| **Fase 2** | Condicional | Migrar `store-sqlite` / `color-io` a Rust solo si el uso real lo exige, reemplazando Node en Desktop + Android a la vez. |
| **Fase 3** | Opcional | Absorber `mcp-bridge` y `host-accounts` en Rust y retirar el sidecar Node 22 en Desktop (~20–30 MB por instalador). |

## 4. Auditorías y Verificación de Cierre (Fase 1)

- **Ronda de 3 auditorías (Neon Escéptico + Helium KISS/DRY + Helium Adversarial):** fixes aplicados en `421c7879` (middleware único CORS/token con preflight `OPTIONS /x/media`, CSPRNG + comparación en tiempo constante, inyección congelada solo en `tauri.localhost`, límite real de bytes en streaming `/x/media`, `keys.json` `0o600` no destructivo + validación ASCII + `last4` `<12`, `<base-config cleartextTrafficPermitted="false"/>`, `capabilities.ts`/`hostFetch.ts`, `android-patch-manifest.mjs` contra comentarios XML, firma determinista/keystore secrets en CI).
- **Revisión independiente agnóstica (Claude Sonnet 5.5 Medium):** veredicto **`APROBADO CON OBSERVACIONES`** (cero bloqueantes; futuras mejoras no bloqueantes: Android Keystore y restringir `network_security_config.xml` solo a `127.0.0.1`).
- **Checks y pruebas:** `npm run check` **22/22 PASS** · Vitest full **983/983 activos (7 117 PASS)** · `cargo test` **2/2 PASS (0 warnings)** · `tauri-prepare.mjs` `smoke=PASS`.
- **Binarios verificados:** `.AppImage` (**146 MB**, arranque real verificado) · `.exe` (**44 MB**, `smoke=PASS`) · `.apk` ARM64 firmado (**23 MB**, verificado en móvil Android real).
