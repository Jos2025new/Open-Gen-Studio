# 101 — Studio Chat Redesign, Perfiles Globales, Motor Offline y Session Spaces (2026-12-21/24)

Rama de trabajo: `task/chat-profiles` (worktree aislado `ogs-chat-profiles/` desde `main` @ `166c6a4a`).

## Qué se construyó

1. **Rediseño de Studio Chat (estilo WhatsApp iOS 26)**
   - Identidad fusionada en la TopBar (`ChatHeader` + `ChatAvatar`: icono de modelo activo, imagen subida, iniciales o símbolo; aro exterior opcional `None | Solid | Multicolor`; truncado limpio con elipsis dentro de la píldora en hover).
   - Burbujas messenger, timestamps cortos `HH:MM`, temas de chat (`doodle`, `subtle-grid`, `warm`, `minimal`), búsqueda en conversación, mensajes destacados (`Starred`), notas de sesión y exportación `.md`.
   - Pantallas deslizantes `Profile info` y `Edit profile` (`ChatInfoView`, `ChatProfileEditor`), con cobertura a pantalla completa en móvil (`<= 767px`, `position: fixed; inset: 0; z-index: 95`) y `.lightbox` en `z-index: 110` para abrir medios por encima.

2. **Perfiles Globales de Chat (`src/store/chatProfileModel.ts`, `src/store/chatProfiles.ts`)**
   - Perfil built-in `Default` (sigue el modelo del composer) + creación, edición, duplicación y borrado con confirmación inline y limpieza de referencias en sesiones, proyectos y `settings.defaultProfileId`.
   - Configuración por perfil: nombre, descripción, instrucciones de sistema, color, tema, fuente de modelo (`composer | custom | offline`, con `ProfileLlmPicker` paginado en bloques de 40 modelos), modo del agente, funciones (`image`, `video`, `audio`, `model3d`, `nodes`, `designer`, `offlineReplies`), presets de Studio (`Skill`, `Workflow`, `Brand Kit`, `Visual Style`), reglas offline bilingües y respuestas rápidas.
   - Invocación global `@Perfil` en modo LLM y offline (`findInvokedProfile`), más transformación de `@Perfil` en mensajes enviados en enlace clicable (`.cp-mention-link` vía `splitProfileMentions`) que abre `Profile info` del agente e ignora correos electrónicos (`user@Default.com`, `john.doe@Default.com`, `a+b@Default.com`).

3. **Motor de Chat Offline Bilingüe (`src/engine/agent/offlineChat.ts`, `src/engine/agent/offline.ts`)**
   - Respuestas deterministas bilingües (ES/EN) con variaciones naturales, ayuda contextual del estudio, reglas personalizadas por perfil y guardas de límites de palabra (`\b`) en `isConversational` para evitar falsos positivos en peticiones creativas.

4. **Session Spaces y `Settings → Sessions`**
   - Selector de espacios por sesión (`SpaceTabsButton` / `SpaceTabsContent`, máx. 1 espacio por tipo: `Chat | Nodes | Designer | Omni`), sin badge numérico intrusivo, confirmación inline antes de cerrar + `Undo` sobre la sesión original.
   - En móvil (`<= 767px`), `Spaces` se movió dentro de `···` (`TopBarHub`) para despejar la barra superior.
   - Nueva pestaña `Settings → Sessions` (`SessionsTab.tsx`) para definir el espacio inicial (`defaultSpace`) y el perfil global por defecto (`defaultProfileId`) de `+ New session`.

5. **Menú desplegable unificado (`SelectMenu`) y consistencia de bottom sheets**
   - Componente reutilizable DRY `src/components/ui/SelectMenu.tsx` sobre `Popover` + `MenuItem` (`role="listbox"` / `role="option"`, `edge="slide"`, navegación por teclado `ArrowDown`/`ArrowUp`/`Home`/`End` y wrap sin scroll horizontal).
   - Reemplazados todos los `<select>` nativos en `SessionsTab`, `OpsTab`, `ChatInfoView` y `ChatProfileEditor`; `.popover` elevado a `z-index: 130` sobre `.settings-modal-backdrop` (`120`).
   - Unificada la superficie móvil de `Options` (`.agent-options-pop.is-mobile-sheet`) con `Models` y el resto de bottom sheets.

## Auditorías y verificación de cierre

- **Auditoría externa de código, KISS y DRY (Neon):**
  - P0 reparados: sincronización de `viewedProfile` al crear/duplicar perfil (`ChatInfoView`), `z-index` de `.lightbox` sobre `.cp-overlay` en móvil (`shell.css`), reseteo de `confirmDelete` al cambiar de perfil.
  - P1 reparados: `edge="slide"`, navegación por teclado y `overflow-wrap: anywhere` en `SelectMenu`, exclusión de `.` y `+` en emails en `splitProfileMentions`, etiquetas no-`<label>` alrededor de `SelectMenu` en `ChatProfileEditor`, eliminación de `select.wide-chip` huérfano, y truncado del nombre largo en la píldora de TopBar.
- **Verificación visual y tests adversariales en vivo (Helium en `dev:sandbox`, desktop `1100×800` y móvil `390×844`):**
  - Inspeccionadas las capturas reales: truncado de nombre largo XSS dentro de la píldora de TopBar, `SelectMenu` sobre Settings sin scroll horizontal, `@Default` clicable con exclusión de emails, duplicar/borrar perfil sincronizado, `Spaces` desde `···` en móvil, `Profile info` a pantalla completa y `Options`/`Models` unificados. Cero `console.error` / `pageerror`.
- **Verificación automatizada:**
  - `npm run map && npm run check`: **22/22 PASS** (incluyendo `tsc`, `sizes <= 30 KB`, `css-units`, `dead-exports`, `docs`, `map`).
  - `vitest` completo: **922/922** archivos activos en verde (`6,567` tests PASS; `designer-commands.test.ts` y `documents.test.ts` re-verificados **21/21 PASS** en aislamiento tras jitter de concurrencia).

## Commits principales en `task/chat-profiles`

- `6340d136` — checkpoint inicial de perfiles, info/editor, chat offline y spaces.
- `f869c7a9` — endurecimiento de perfiles, `@menciones` LLM, planner offline y paginación en `ProfileLlmPicker`.
- `1af1baae` — `Settings → Sessions` y confirmación al cerrar spaces.
- `5da79086` — cierre de primera auditoría KISS/Neon (`newSession` opts, guardas offline, a11y, CSS).
- `8bb2b9d0` — enlaces `@Perfil` clicables, `SelectMenu` DRY, eliminación del badge numérico en `Spaces`.
- `6efb1d5f` — superficie unificada de bottom sheets móviles, esquinas limpias en tarjetas de `Spaces`, `Profile info` full-screen y `Spaces` en `···` en móvil.
- `f469f5ea` — `.popover` `z-index: 130` sobre el modal de `Settings`.
- `3bbabbe1` — cierre de auditoría externa Neon P0/P1 y truncado en píldora de TopBar.
- `98923407` — foco diferido de opciones en `SelectMenu` al hacerse visible el `Popover`.
