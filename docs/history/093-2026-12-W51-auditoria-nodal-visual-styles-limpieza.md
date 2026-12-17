# 093 · Auditoría nodal (`065`→`091`), rescate de `visual-styles`, merge `b4-export` y limpieza de disco (2026-12-16)

Evidencia de la sesión del 2026-12-16 (no estado actual). Base inicial: `main` `6c70deb1` (`091`). Cierre en `main`: `de9945b5` (publicado en `origin/main` con confirmación del usuario).

## 1. Auditoría práctica (`065`→`091`) y spikes nodales

- Se revisó el avance desde [065 (SQLite)](065-2026-11-W46-persistencia-sqlite.md) y «Todo es un nodo» ([ADR 0030](../decisions/0030-nucleo-de-comandos.md), [ADR 0031](../decisions/0031-nucleo-de-nodos.md), [plan único](../propuesta-todo-es-un-nodo-plan.md), [contratos de puertos](../propuesta-contratos-puertos.md) y [diseno-subnet](../nucleo-nodos/diseno-subnet.md)) hasta `091` (~1.220 commits).
- **Spikes de línea base (`spike/note-baseline`, descartado tras guardar su diff de referencia):**
  - **Spike 1 (`dbbf2289`, nodo pasivo `note`):** obligó a tocar **10 archivos existentes** (excluyendo `docs/map.md`): `src/engine/flow/{commands,graph,graph-layout,actions,graphView,run}.ts`, `src/components/node/{nodeUi,nodes,CanvasNavigation}.tsx` y `tests/nodecore-core.test.ts`.
  - **Spike 2 (`6860b60e` + `e31fbf21`, nodo pasivo `tag`):** demostró `0` archivos existentes tocados en el 2.º nodo pasivo, pero la revisión externa de Claude Opus 5.5 advirtió que las flags cerradas `capabilities` y el mapa cerrado `UI_ICON` solo trasladan el `switch` y se salen del punto 1 de [ADR 0031](../decisions/0031-nucleo-de-nodos.md). El diff `6860b60e` quedó guardado solo como referencia en la rama `task/plan-nodal` (`0d61bdaf`, worktree `ogs-plan-nodal/`).
- **Ramas experimentales abortadas por decisión del usuario:**
  - Se implementaron y auditaron `task/puertos-p2` (Parte 2 de contratos de puertos, `2fda1f85`) y `task/nodecore-open` (desacoplo abierto de `nodecore` con `text_join`/`text_template`, `0128351a`).
  - Al evaluar el aporte práctico frente al riesgo de sobrearquitectura y la falta de prueba visual en sandbox y batería adversarial de usuario final, el usuario decidió **abortar y eliminar ambas ramas** y conservar únicamente el plan documentado en `task/plan-nodal` (`0d61bdaf`) para retomarlo más adelante.

## 2. Rescate de `visual-styles` y merge de `b4-export`

| Cambio | Commit | Resumen |
|---|---|---|
| Rescate `task/visual-styles` → `task/visual-styles-rescue` | `c480f3d8` (merge `e893c5de`) | Rebase limpio de la feature del 2026-11-26 ([estilos-visuales](../features/estilos-visuales.md)) sobre `6c70deb1`. `StyleChip` (`StyleTabButton` / `StyleStripContent`) se conectó en `src/components/composer/ComposerChrome.tsx` sin revivir el antiguo `ComposerStrip.tsx`; `checkDirect` se movió a `src/engine/directActions.ts`; `directModel.ts` conservó `videoCameraMove`; `GalleryPanel.tsx` e `InlineControls.tsx` preservaron los cambios de `main` (`084`–`091`). `merge-tree`: 0 conflictos. |
| Merge `task/b4-export` | `538434da` (merge `70df61e4`) | Integración de [092](092-2026-12-W50-b4-export-pdfx4-multipage.md) (PDF/X-4 multipágina `D76`, `ExportPanel` B4 y limpieza de IDs `D71–D80`). Solo conflictuó `docs/map.md`, regenerado con `node scripts/map.mjs --write`. |
| Sync hash de esquemas | `de9945b5` | Actualización de `BEFORE_HASHES.commands` en `tests/media-schema-parity.test.ts` tras combinar `library.style.*` (`visual-styles`) y las opciones multipágina de `pdfx4.commands.ts` (`b4-export`). |

## 3. Verificación y límites de evidencia

- **`node scripts/check-all.mjs` sobre `main` (`70df61e4`):** **22/22 PASS**.
- **`vitest run` completo sobre `main` (`70df61e4`):** **899 / 900 archivos PASS** (**6.406 / 6.407 tests PASS**, 5 skipped, 5 expected fail; 487 s). El único fallo fue `tests/media-schema-parity.test.ts` (hash combinado), corregido en `de9945b5` y verificado **3/3 PASS** (**900/900** archivos activos en verde).
- **Publicación:** `git push origin main` (`6c70deb1..de9945b5`) autorizado explícitamente por el usuario.
- **Límite de evidencia:** en esta sesión no se realizó prueba visual manual en `npm run dev:sandbox` ni pruebas con proveedores de pago reales sobre `visual-styles` o `b4-export`.

## 4. Limpieza de disco (worktrees y ramas)

- Con confirmación explícita del usuario se eliminaron los worktrees y ramas ya fusionados, los `detached HEAD` antiguos, `ogs-library-masonry`, `ogs-llms`, los spikes superados de Pages (`dm-lienzo`, `dm-paginas`), `ogs-styles` viejo, `ogs-styles-rescue`, `ogs-b4-export` (ya en `main`) y las ramas abortadas `ogs-puertos-p2` / `ogs-nodecore-open`.
- **Resultado:** de **49 worktrees / 53 ramas** a **3 worktrees / 3 ramas** (`ogs-merge` en `main`, `Open_Gen_Studio` en `task/agent-forcing`, `ogs-plan-nodal` en `task/plan-nodal`).
- **Espacio libre en disco:** pasó de **14 GB** (91%) a **17 GB** (89%; ~2,8 GB recuperados).
