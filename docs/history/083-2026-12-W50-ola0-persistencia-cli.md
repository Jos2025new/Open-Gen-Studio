# 083 · Ola 0: persistencia `store-v2` delta, limpieza `.tmp.*` CLI y auditoría GPT 6.2 Sol + Neon (2026-12-07/08)

Rama: `task/ola0` (sobre `main` `bc5ae443`, tras fusionar `task/ux-f1` fast-forward). Commits principales: `879c0a19`, `800882c0`, `a0069812`. Autorización explícita del usuario para tocar persistencia protegida (`docs/persistencia-protegida.md`).

## Qué se resolvió

1. **HTTP 400 `/x/store/v2/commit` (`Save error` / `Disk copy pending`) en carpetas con `state.json` o `store-v2/HEAD.json`:**
   - **Causa:** tras SQLite Fase 3, `src/lib/disk.ts` (`setCommit`) envía cuerpos `delta` sin `globals` ni `order`. Las carpetas que siguen en formato 1 (`state.json`, incluido un sandbox fresco cuando `idb.ts` sincroniza estado local previo) o formato 2 (`store-v2/HEAD.json`) enrutan `/v2/commit` a `server/store-v2.js`, que rechazaba `delta` con `400`.
   - **Arreglo:** `server/store-v2.js` resuelve commits `delta` (`resolveDeltaBody` + `applyOrderStrict`) conservando `state.json`/`store-v2/HEAD.json` sin migrar a SQLite, manteniendo intactos `baseAt` (409), `possible-loss`, `keep` con hashes, `migrate()` (`backups/format1-*.json`), ventana deslizante de `spendLog`, `Object.create(null)` + filtro `SMALL_SKIP`, idempotencia `commitId`/`retryOf` (`HEAD.json`), `looksLost` contra sesiones legadas de `state.json` en la primera migración (`P4`) y `Object.hasOwn(sessions, id)` (`P5`).
   - **Complemento en `server/sqlite/`:** `delta-client.mjs` envía ventana completa de `spendLog` (`P1`) y orden completo de colecciones/sesiones (`P2`) mientras haya un commit sin confirmar; `store-b-helpers.js` (`validateOrderMoves`) exige `SAFE_ID` solo en `sessions` y acepta strings no vacíos (incluidos `libraryIds` `#0`/`id#2`) en `generations`/`assets`/`library`.

2. **Carreras `.tmp.*` en CLI (`tests/external-cli-uploads.test.ts:93` y `tests/external-cli-artifacts.test.ts:183`):**
   - **Causa:** `cleanupTemp()` en `server/external-cli-artifacts.mjs` llamaba a `out.destroy()` + `rmSync(tempPath)` antes de que `fs.open` en vuelo de `createWriteStream` cerrara el descriptor, dejando `.tmp.<uuid>` en disco al rechazar `413`.
   - **Arreglo:** `cleanupTemp()` es ahora `async` y espera `'close'` antes de `rmSync`; `out.on('error', ...)` se registra desde la creación; `activeUploads` + `Promise.race([iter.next(), abortPromise])` cancelan e interrumpen de inmediato subidas abiertas ante `close()` (`S1`) o errores de `WriteStream` (`S2`), con limpieza de listeners en backpressure.

3. **Hallazgos post-merge de `task/ux-f1` (`D1`, `D2`):**
   - `src/engine/color/developEngine.ts`: `initRasterDevelopOnce` valida `liveLayer.rev === initialRev` tras `await` antes de pisar el buffer; `autoDevelopLayer` relee `liveDoc`/`liveLayer` y valida `sourceHash`/`sourceFormat` tras `await loadDecodedRawSource`, construye `undoDoc` sobre el documento vivo y aplica sincrónicamente en un solo paso de Undo.
   - `src/components/designer/CanvasSize.tsx`: limpia `bgEdit` en `open()` y en `[doc.id, doc.background, doc.backgroundToken]`, y recalcula `ratio` al sincronizar `w`/`h` en `open()` y en modo `inline`.

## Auditoría independiente y deuda anotada

- **Ronda 1 (revisor adversarial de persistencia):** 4 bloqueantes corregidos (`spendLog` deslizante, deduplicación/ambos anchors, `Object.create(null)`/`SMALL_SKIP`, errores/listeners de `WriteStream`) → `APROBADO`.
- **Ronda 2 (Neon externo, 3 aspectos):** 4 errores confirmados y reparados (`commitId`/`retryOf`, `libraryIds` en `validateOrderMoves`, `autoDevelopLayer`, `CanvasSize.tsx`) → `APROBADO`.
- **Ronda 3 (GPT 6.2 Sol + corroboración 9/9 por Neon externo, 0 falsos positivos):** **8/9** reparados en `a0069812` (`P1, P2, P4, P5, S1, S2, D1, D2`).
- **Anotado fuera de parche quirúrgico (`P3`, preexistente de ADR 0014):** `store-v2.js` sobrescribe `globals.json` y `sessions/<id>.json` con nombres fijos antes de publicar `HEAD.json`. No se rediseña formato 2 porque el almacén SQLite ya garantiza atomicidad transaccional completa una vez aprobada la migración de `data/`.

## Verificación

- `node scripts/check-all.mjs`: **22/22 PASS** (incluidos `tsc`, `protected`, `sizes`, `map`).
- Suites dirigidas: **16/16 suites (`164/164` tests PASS)** — `tests/store-v2-delta.test.ts` (reproducción previa al fix + `P1`, `P2`, `P4`, `P5`, `commitId`/`retryOf`, `libraryIds`), `store-sqlite*`, `save-guard*`, `disk-*`, `external-cli-uploads`, `external-cli-artifacts`, `canvas-size-card`, `f1-photo-mode`, `adversarial-ux-f1-develop`.
- Estrés CLI: **3×** pasadas consecutivas de `external-cli-uploads` + `external-cli-artifacts` (**24/24 PASS**, `0` `.tmp.*` huérfanos).
- Registro en [persistencia-protegida.md](../persistencia-protegida.md).
