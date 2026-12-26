# Seguridad local: qué es riesgo y qué no

Open Gen Studio corre en tu ordenador. El servidor de desarrollo (`npm run dev`, `npm run preview`, `npm run dev:sandbox`) guarda una copia de tus datos en `data/` mediante las rutas `/x/store/*` ([local-store.js](../server/local-store.js)).

Esta página dice qué está protegido y qué no, con la prueba de cada punto. **Agentes:** antes de avisar de un riesgo a un usuario, comprobadlo aquí. No repitáis como riesgo lo que esta página demuestra que está cerrado; si encontráis uno nuevo, comprobadlo con un test y añadidlo.

## Riesgos reales

| Riesgo | Detalle | Qué hacer |
| --- | --- | --- |
| **Claves de proveedor** (cerrado parcialmente, 2026-11-13) | Las claves ya no están en `state.json` ni en la página: viven en el llavero del sistema (`secret-tool`, la clave por stdin) y las llamadas a los proveedores pasan por `POST /x/store/proxy`, que añade la clave en el servidor ([keys.js](../server/keys.js), [provider-proxy.js](../server/provider-proxy.js), [test](../tests/provider-proxy.test.ts)). Quedan dos huecos: sin `secret-tool` (o si falla) las claves se guardan en `data/keys.json` con permisos 600 y la app lo avisa en Ajustes → Providers; y las copias anteriores (`state.json.bak-keys-*`, `backups/`, `data.bak-*`, instantáneas de `store-v2`) conservan las claves antiguas en texto plano. | Comprueba las claves y borra a mano esas copias cuando verifiques que todo funciona. No subas `data/`. |

## Lo que no es un riesgo (comprobado)

| Afirmación habitual | Por qué no ocurre | Prueba |
| --- | --- | --- |
| «Otra web que visites puede borrar o cambiar tus datos con un POST a `localhost`» | Toda escritura (`PUT`, `POST`, `DELETE`, incluido `/wipe`) exige la cabecera `X-OGS: 1`, y el `Origin`, si existe, debe ser el del propio servidor. Una web ajena no puede enviar esa cabecera sin una petición previa (preflight), y el servidor no la autoriza. | [store-server.test.ts](../tests/store-server.test.ts) («writes only from the app») |
| «Otra web puede leer `state.json`» | El servidor no envía `Access-Control-Allow-Origin`, así que el navegador no entrega la respuesta a otra web. | Comprobado con Vite 8.3.1 (2026-10-08): sin cabecera CORS. |
| «DNS rebinding: un dominio que apunta a 127.0.0.1» | Vite 8 rechaza nombres de servidor desconocidos (`Blocked request. This host…`) antes de llegar a `/x/store`. | Comprobado con Vite 8.3.1 (2026-10-08): 403. |
| «Con `vite --host`, cualquiera en tu red lee tus claves» | Era cierto hasta el 2026-10-08. Ahora `/x/store` solo responde a peticiones del propio ordenador (127.0.0.1 o ::1); desde otra dirección responde 403 «only from this computer». | [store-server.test.ts](../tests/store-server.test.ts) («only from this computer») y servidor real en 0.0.0.0: loopback 200, IP de red 403. |
| «Un navegador automatizado puede escribir en tus datos» | Las escrituras con `X-OGS-Automated: 1` se rechazan fuera del sandbox. | [automated-write.test.ts](../tests/automated-write.test.ts) |

## Claves y proxy de proveedores (2026-11-13)

- Para proveedores remotos en la nube (`openrouter`, `fal`, `nanogpt`, `atlas`, `nvidia`), la página guarda solo un marcador (`ogs:****1234`: últimos 4 caracteres); la clave real nunca vuelve a ella. `GET /x/store/keys` solo dice si existe y cómo se guarda.
- `POST /x/store/proxy` (solo loopback, con `X-OGS`, como toda escritura) recibe el destino en `X-OGS-Target` y solo contacta los hosts de una lista cerrada (`api.fal.ai`, `queue.fal.run`, `openrouter.ai`, `nano-gpt.com`, `api.atlascloud.ai`, `integrate.api.nvidia.com`; https, puerto por defecto, sin credenciales en la URL). Quita la cabecera de autenticación de la página, añade la clave por host y devuelve el estado y el texto de error del proveedor; el cuerpo se transmite sin cargarlo en memoria (subidas y SSE). No sigue redirecciones: las devuelve y las sigue el navegador, sin clave.
- `POST /x/store/local-gateway` ([local-gateway.js](../server/local-gateway.js), [test](../tests/localGateway.test.ts)) es una ruta separada para gateways locales compatibles con OpenAI (OmniRoute, FreeLLMAPI, Ollama, LM Studio). Exige `X-OGS`, solo permite destinos loopback exactos (`127.0.0.1`, `localhost`, `[::1]`) sin credenciales en la URL y rutas terminadas en `/models` o `/chat/completions`, y rechaza redirecciones `3xx` con `502` (nunca actúa como proxy abierto ni sigue saltos hacia LAN/Internet). **Excepción explícita de almacenamiento:** el token local opcional de un gateway loopback (`settings.localGateways[].apiKey`) se guarda en los ajustes locales (no en el llavero del SO) y se reenvía solo a direcciones loopback; no pegues ahí claves API de proveedores en la nube.
- `POST /x/store/accounts/probe`, `POST /x/store/accounts/test` y `POST /x/store/accounts/chat` ([host-accounts.js](../server/host-accounts.js), [test](../tests/hostAccounts.test.ts), [tools test](../tests/hostAccountsTools.test.ts)) conectan cuentas locales del equipo mediante binarios oficiales en lista cerrada (`agy`, `codex`, `claude`) con `shell: false`, `env` filtrado por lista blanca, `cwd` temporal vacío y sin leer jamás archivos de credenciales. Las herramientas propias de OGS (`ToolSpec[]`) se exponen mediante bloques `ogs-tool-call` validados contra la lista blanca de la petición y convertidos a `delta.tool_calls` (OGS sigue siendo el único ejecutor de sus herramientas), mientras que las herramientas nativas del CLI quedan contenidas (`--sandbox read-only` en Codex, `--tools "" --strict-mcp-config` en Claude, denegación de permisos en ACP). Todas las rutas son exclusivamente `POST` detrás de loopback + `X-OGS: 1` + `Origin` (ningún `GET` externo puede lanzar procesos), con buffers acotados, concurrencia máxima de 2 chats y limpieza de árbol de procesos (`-pid` `SIGTERM`→`SIGKILL` en POSIX; `taskkill /T /F` en Windows).
- `POST /x/store/keys/env/probe` y `POST /x/store/keys/env/import` ([keys.js](../server/keys.js), [test](../tests/envKeys.test.ts)) permiten detectar e importar claves de una lista cerrada de variables de entorno (`OPENROUTER_API_KEY`, `NVIDIA_API_KEY`/`NVIDIA_NIM_API_KEY`, `FAL_KEY`/`FAL_API_KEY`, `NANOGPT_API_KEY`, `ATLAS_API_KEY`/`ATLASCLOUD_API_KEY`) directamente en el llavero del servidor sin revelar jamás el valor real al navegador (solo devuelve nombre de variable, últimos 4 caracteres y marcador `ogs:****1234`).
- `POST /x/store/mcp/*` ([mcp-discover.js](../server/mcp-discover.js), [mcp-bridge.js](../server/mcp-bridge.js), [test](../tests/mcpBridge.test.ts)) integra servidores MCP (Streamable HTTP y stdio local) bajo consentimiento explícito: el descubrimiento local lee archivos de configuración de forma pasiva sin ejecutar comandos ni devolver secretos (`env`, `headers`, query strings ni argumentos CLI sensibles redactados), calcula un `configHash` SHA-256 verificado al conectar para impedir sustitución TOCTOU en disco; las URLs manuales rechazan query strings y `http://` remoto, resuelven DNS una sola vez fijando el socket a la IP validada contra DNS rebinding, bloquean todos los rangos IANA reservados/multicast/benchmarking/CGNAT/IPv4-mapped IPv6, redirecciones `3xx` y respuestas > 2 MiB; los servidores `stdio` solo arrancan desde configs descubiertos tras confirmación inline (`shell: false`, `env` por lista blanca, limpieza de árbol de procesos en `Stop`), los tokens `Bearer` de URL viven solo en memoria del bridge y el usuario controla herramientas individuales por servidor (si el modelo activo declara `tools: false`, no se envían herramientas MCP).
- Al arrancar, una migración única copia `state.json` y `store-v2/globals.json` a `*.bak-keys-<fecha>` (600), mueve las claves al llavero (la lee de vuelta antes de quitarla del archivo) y deja el marcador. Si no puede guardarla en ningún sitio, el archivo la conserva.
- El llavero distingue datos reales y sandbox (atributo `store` = hash de la carpeta de datos).
- No cubierto: una extensión con acceso a la página sigue pudiendo usar el proxy mientras la página esté abierta (no ve claves de proveedores en la nube, pero puede pedir llamadas y sí podría leer tokens opcionales de gateways loopback guardados en ajustes); el navegador guarda el marcador (no la clave de nube) en IndexedDB.

## Límites que conviene saber

- **Con `--host`, la app se puede abrir desde otro dispositivo, pero sin tus datos:** no guarda ni carga nada. Es intencionado.
- **El relay `/x/media` no está limitado al propio ordenador.** Solo descarga medios de los dominios de proveedores de una lista fija (`src/lib/mediaHosts.ts`: Atlas, BytePlus y Alibaba por dominio; el depósito de NanoGPT en Cloudflare R2 solo por su host exacto, no cualquier R2) y los sirve aislados. No sigue redirecciones a ciegas: las sigue él mismo (máximo 20, como los navegadores, con 30 s para toda la cadena) y cada salto debe ser `https`, de la lista y en el puerto por defecto (`mediaUrlAllowed`, también para la primera URL: ningún otro puerto de un host permitido); si no, responde 403 `host not allowed: <host>` y el cliente nombra ese host. Más de 20 saltos es un bucle y se dice así (508 `too many redirects`), no como host rechazado. No da acceso a `data/`.
- **No hay contraseña ni usuarios.** La app está pensada para una sola persona en su ordenador. Publicarla como servicio necesitaría autenticación, que no existe.

## Importar EPS con Ghostscript local (2026-10-13)

`POST /x/store/eps` (solo desde este ordenador, con cabecera de app) convierte el EPS con el `gs` del sistema: `-dSAFER`, 30 s como máximo, entrada de 25 MB como máximo, carpeta temporal propia que se borra también si falla. El nombre que envía el navegador no se usa. Ghostscript no va en la app ni en el repositorio (es AGPL). Sin `gs` la app dice cómo instalarlo; con vista previa TIFF lo dice sin mostrarla.

## Licencias de importación (2026-10-13)

heic2any 0.0.4: MIT, pero su bundle (1,4 MB, carga diferida) incluye libheif, que es LGPL. No es AGPL ni GPL; si el repositorio se publica, hay que mantener el aviso de LGPL de libheif.


## Importar SVG (2026-10-13)

El SVG se sanea antes de leerlo (sin script, foreignObject, on*, javascript: ni referencias externas; ver [inkscape-importacion.md](inkscape-importacion.md)) y nunca se inserta en la página. @resvg/resvg-wasm 2.6.2: MPL-2.0, carga diferida, sin red.
