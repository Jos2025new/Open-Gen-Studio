# 107: Paridad de comandos del agente (`projects.*`, `documents.*`, `sessions.new`) y aceleración GPU opcional Desktop/Designer (2026-12-24)

Cierre y fusión en `main` de dos ramas independientes auditadas con Neon externo y verificadas en Chromium real (`dev:sandbox`, `127.0.0.1:5183`):

1. **`task/agent-commands-parity` (`d11d3a87` → `f34615e6`)** — paridad de comandos para Projects, Documents y creación de sesiones en segundo plano.
2. **`task/desktop-gpu-accel` (`1b3be703` → `88832266`)** — preferencia GPU opcional (`Auto | GPU | CPU`), shader WebGL2 float32 con 9 blend modes + FX, y configuración Tauri v2 Windows/Linux.

---

## 1. Paridad de comandos y capacidades del agente (`task/agent-commands-parity`)

- **`projects.*` (9 comandos)** en `src/store/projects.commands.ts`: `list`, `items`, `create`, `update`, `delete` (aprobación), `assign_sessions`, `assign_assets`, `assign_library`, `assign_documents`.
- **`documents.*` (4 comandos)** en `src/store/documents.commands.ts`: `list`, `read`, `update`, `delete` (aprobación).
- **`sessions.new` habilitado para el agente** (`src/store/store.ts`, `src/store/commands.ts`, `src/engine/agent/commandCalls.ts`, `src/engine/agent/commandTools.ts`):
  - Soporta `space` (`chat | node | designer | omni`), `projectId` y `switch`.
  - Cuando lo invoca el agente, siempre crea la sesión en segundo plano (`switchTo = false`) y rechaza `switch: true` para no sacar al usuario de su sesión actual.
  - `newSession` actualiza `projects[projectId].updatedAt` al vincular una sesión.
- **Hallazgos de auditoría Neon externa corregidos antes del merge:**
  - **P0:** aislado `EXTERNAL_HIDDEN` en `src/engine/externalCommands.ts` para conservar el contrato de `tests/external-commands.test.ts`; bloqueado `switch: true` desde el agente; `documents.read` lee el texto completo desde `blobDb` (`readFullDocumentText`); `documents.update` persiste mediante `saveTextDocumentContent` (bytes UTF-8 + `blobDb`) y rechaza edición de texto en binarios (`.pdf`, `.docx`, `.svg`).
  - **P1/P2:** lookups con `Object.hasOwn` (bloquea `"toString"`/`"constructor"`), rechazo de sesiones `hidden` en `projects.assign_sessions`, deduplicación de `projects.new_session` (DRY con `sessions.new`), `find_commands` sobre `documents.*` sin falsos `[not now:]`, y retirada de atajos no 1:1 en `COMMAND_SHORTCUTS`.

---

## 2. Aceleración GPU opcional y Desktop Tauri v2 (`task/desktop-gpu-accel`)

- **Preferencia GPU opcional estilo Blender (`auto | gpu | cpu`):**
  - `Settings.gpuMode` (`src/store/storeTypes.ts`), micro-módulo sin ciclos `src/engine/gpu/gpuMode.ts`, sincronizado en `onRehydrateStorage` y `useStore.subscribe` (`src/store/store.ts`).
  - Selector **`Auto | GPU | CPU`** en **Settings → Data → Graphics** (`src/components/shell/settings/DataTab.tsx`) con tooltip del backend detectado.
  - Comandos `designer.compositor.info` (reporta `gpu_mode`) y `designer.compositor.set_mode` (`src/engine/design/compositor.commands.ts`).
  - `resolveCompositorPreference` (`src/engine/gpu/createCompositor.ts`) pasa `powerPreference: 'high-performance'` en `gpu`, evita WebGL2 en `cpu`, y siempre mantiene fallback seguro a `cpu-float`.
- **Descarga real a GPU WebGL2 float32 (`src/engine/gpu/webglNormal.ts`, `src/engine/design/precisionComposition.ts`):**
  - Extendido el shader ping-pong `RGBA32F` a **9 modos de fusión** (`normal`, `multiply`, `screen`, `overlay`, `darken`, `lighten`, `difference`, `exclusion`, `hard-light`) + **FX de exposición (`exposureEv`) y saturación (`saturation`)**, saltando tiles vacíos.
- **Desktop Tauri v2 (Windows + Linux):**
  - `src-tauri/src/main.rs`: soporte de `OGS_GPU_MODE` (`auto | gpu | cpu`). En Windows (WebView2) preserva `WRY_DEFAULTS` (`--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection`) y añade `--ignore-gpu-blocklist --enable-gpu-rasterization` en `gpu` o `--disable-gpu --disable-gpu-compositing` en `cpu`. En Linux (WebKitGTK) fija `WEBKIT_DISABLE_DMABUF_RENDERER=1` solo en `cpu`.
  - `src-tauri/tauri.conf.json`: dependencias `.deb` explícitas (`libgtk-3-0`, `libwebkit2gtk-4.1-0`, `libegl1`, `libgl1`).
- **Hallazgos de auditoría Neon externa corregidos antes del merge:**
  - **P0:** sincronización de `gpuMode` en `onRehydrateStorage` + `useStore.subscribe` (evita desync UI vs motor al recargar o hacer rollback).
  - **P1/P2:** guard `if (sa <= 0.0) { color = d; return; }` y `precision highp sampler2D;` en GLSL, liberación de contextos WebGL2 (`WEBGL_lose_context`) en `probeCompositorCapabilities`, retirada de `--enable-unsafe-webgpu` y preservación de `WRY_DEFAULTS` en Windows, y `libgtk-3-0` en `deb.depends`.

---

## 3. Datos duros medidos (hardware real y QA)

### Benchmark GPU real (Chromium + ANGLE sobre gráfica integrada)
- **Entorno:** Chromium `chromium-1243` con `--use-gl=angle --enable-webgl --ignore-gpu-blocklist` contra `dev:sandbox` (`http://127.0.0.1:5183/`).
- **Renderer real usado:** `ANGLE (Intel, Mesa Intel(R) Graphics (ADL GT2), OpenGL ES 3.2)` (`backend: webgl2`, `RGBA32F`).
- **Paridad numérica GPU vs CPU Float32** (64×64, `opacity: 0.75`, `exposureEv: 0.35`, `saturation: 1.25`, incluyendo píxel adversarial emisivo `(0.9, 0.5, 0.2, a=0.0)`):
  - `normal`: `2.384e-7` · `multiply`: `2.384e-7` · `screen`: `2.384e-7` · `overlay`: `2.384e-7`
  - `darken`: `1.788e-7` · `lighten`: `2.384e-7` · `difference`: `2.980e-7` · `exclusion`: `2.384e-7` · `hard-light`: `4.768e-7`
- **Rendimiento (6 capas 1024×1024 = 16 tiles 256×256, blend modes `normal`/`multiply`/`screen`/`overlay`/`hard-light`/`difference` + exposure/saturation en capas impares, tras 1 warmup):**
  - **GPU WebGL2 (Intel ADL GT2):** **`424.7 ms`**
  - **CPU Float32:** **`907.2 ms`** (**`2.14×` más rápido en la integrada**).

### Verificación integral
- **Rama A + Rama B fusionadas en `main`:** `npm run map`, `npm run check` **22/22 PASS**, `cargo check --offline` en `src-tauri` limpio sin warnings.
- **QA visual + adversarial (`dev:sandbox`, desktop `1280×820` + móvil `390×844`):**
  - Helium (`browser` subagent) sobre Rama B: **PASS** (Settings → Data → Graphics sin solapamientos ni overflow móvil, persistencia de `CPU` tras reload, `Ctrl+K` `Set graphics acceleration mode`, **0 errores de consola**).
  - Chromium E2E sobre Rama A: **PASS** (`Ctrl+K` muestra comandos `projects`/`documents`, agente crea proyecto + sesión `node` de fondo sin mover `activeSessionId`, intento de `switch: true` bloqueado, `mobileOverflow: false`, **0 errores de consola**).
