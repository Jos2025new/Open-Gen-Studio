# 099: Desktop Tauri v2, Settings modal, Sidebar redimensionable, Welcome launcher y SEO GitHub

**Fecha:** 2026-12-19 / 2026-12-20  
**Ramas:** `task/github-v060`, `task/tauri-desktop`, `task/settings-welcome`

## Qué se implementó

### 1. Publicación `v0.6.0` y SEO en GitHub
- Bump de versión a `0.6.0` (`package.json`, `package-lock.json`), tag `v0.6.0` y GitHub Release publicado.
- Plantillas de issues en `.github/ISSUE_TEMPLATE/` (`bug_report.yml`, `feature_request.yml`, `config.yml`).
- Metadatos del repositorio actualizados en GitHub (`description` enfocada en los 3 motores y 12 topics SEO).
- `README.md` principal en inglés (con enlace a `README.es.md` en español), posicionando al mismo nivel **Agentic Studio (`Studio`/`Chat`)**, **Node Canvas (`Node`/`Omnicanvas`)** y **Multipage `Designer`**, sin nombrar competidores. Contrato `store-local-only` actualizado en `scripts/map-contracts.mjs` para cubrir ambos READMEs.

### 2. Empaquetado de escritorio con Tauri v2 (Windows y Linux)
- **`server/standalone.mjs`:** servidor HTTP autónomo sin Vite sobre `127.0.0.1` (puerto dinámico `0`) montando `mediaRelay`, proxies `/x/*`, `localColorIo`, `localStore` y `brandExport`, con cierre limpio al cerrarse `stdin`.
- **`scripts/tauri-prepare.mjs`:** genera iconos PNG/ICO desde `public/favicon.svg`, copia el sidecar `ogs-node` (Node 22) y empaqueta `dist/` + `server/` + `sharp` filtrado por plataforma/libc (evitando binarios `linuxmusl` en glibc).
- **`src-tauri/`:** app Tauri v2 (`com.opengstudio.desktop`) que lanza el sidecar sin ventana de consola en Windows (`CREATE_NO_WINDOW`) y abre la ventana principal en `http://127.0.0.1:<puerto>`.
- **`.github/workflows/release-desktop.yml`:** compila Windows (`.exe` NSIS **41 MB**, `.msi` **55 MB**) y Linux (`.AppImage` **152 MB**, `.deb`) en GitHub Actions (modo artifact de prueba en `workflow_dispatch` sin tag, o adjunto al Release en tags `v*`).
- **Medición real en Linux (AppImage):** ~215 MB RSS total (`WebKitWebProcess` 162.7 MB, `open-gen-studio` 43.1 MB, `ogs-node` 5.2 MB, `WebKitNetworkProcess` 3.9 MB), usando GPU integrada (`/dev/dri/renderD128`, `/dmabuf:`, `libEGL_mesa.so`).

### 3. Settings centrado, Sidebar redimensionable, `Ctrl +`/`-`/`0` y Welcome launcher
- **`SettingsDialog.tsx` + `Settings.css`:** Settings pasa de `<Popover width={520}>` anclado al Sidebar a un diálogo modal centrado y redimensionable (resolviendo el cierre espontáneo al cambiar de pestaña o escalar texto y el aplastamiento de `.accent-swatch` / recorte de filas a 150–200 % de escala).
- **`Sidebar.tsx` + `shell.css` + `sidebar-nav.css`:** ancho expandido por defecto aumentado +8 % (`16.25rem` / `260 px`, `--sidebar-wide-w`) con tirador lateral derecho (`216–420 px`, persistido en `localStorage`, doble clic resetea).
- **`App.tsx` + `theme.ts`:** atajos `Ctrl` + `+` / `-` / `0` para escalar el tamaño de texto de accesibilidad (con toast y sin interferir con el zoom del lienzo en Designer).
- **`WelcomeModal.tsx` + `WelcomeModal.css`:** guía/launcher de inicio con 3 pestañas (`Quick setup` con tema, `Highlight colour` y tamaño de texto; `How it works`; `Start creating` con enrutamiento 2×2 a Chat, Node Canvas, Designer y Quick Generate + barra para conectar API key), `Show on startup` activo por defecto, botón `Skip` discreto y bordes traslúcidos suavizados.

### 4. Auditoría de Claude Sonnet 5.5 (Medium) y verificación
- Veredicto de Sonnet: **`APROBAR CON AJUSTES`** (0 P0, 2 P1, 1 P2).
- **Resuelto (`f9edfd49`):** `useDialogFocus.ts` (focus al abrir, focus trap `Tab`/`Shift+Tab`, restauración al cerrar), coordinación de `Escape` con `.popover`/`.cmd-palette` y limpieza `dragCleanupRef` de listeners `pointer*` al desmontar.
- **Pruebas:** `check-all.mjs` **22/22 PASS**, `vitest run` completo **909/909 PASS** (`6,471` tests, 0 fallos), verificación visual en `dev:sandbox` Desktop (`1280×820`) y Móvil (`390×844`, `0 px` overflow horizontal).
