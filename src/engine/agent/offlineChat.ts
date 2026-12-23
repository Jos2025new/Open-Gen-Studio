import { detectLang, type Lang } from '../../lib/lang';
import type { ChatProfile, ChatProfileFunctions } from '../../store/chatProfiles';

export interface OfflineChatInput {
  text: string;
  profile: ChatProfile;
  modelLabel: string;
  turnIndex?: number;
}

const ES_HINT_RE = /\b(hola|buenas|buenos|gracias|ayuda|como|cómo|que|qué|quien|quién|puedes|hacer|crear|imagen|imagenes|imágenes|vídeo|diseño|diseñador|capas|nodos|perfil|perfiles|proyecto|proyectos|modelo|modelos|precio|precios|costo|costos|presupuesto|ejemplos|chao|adios|adiós|genial|perfecto|listo|conectar|biblioteca|marca|estilos|sin ia|modo local|funciona|sirve|tarifas)\b/i;
const EN_HINT_RE = /\b(hello|hi|hey|thanks|thank you|help|how|what|who|can you|make|create|image|video|design|designer|layers|nodes|profile|profiles|project|projects|model|models|price|cost|budget|ideas|examples|bye|goodbye|awesome|great|connect|library|brand|styles|offline|local mode|works)\b/i;

function detectChatLang(text: string): Lang {
  const base = detectLang(text);
  if (/[¿¡ñÑ]/.test(text)) return 'es';
  const esHits = (text.match(new RegExp(ES_HINT_RE.source, 'gi')) ?? []).length;
  const enHits = (text.match(new RegExp(EN_HINT_RE.source, 'gi')) ?? []).length;
  if (esHits > enHits) return 'es';
  if (enHits > esHits) return 'en';
  return base;
}

function hashText(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function pickVariant(options: readonly string[], text: string, turnIndex: number): string {
  if (!options.length) return '';
  const idx = (hashText(text.trim().toLowerCase()) + turnIndex) % options.length;
  return options[idx];
}

function formatFunctions(fn: ChatProfileFunctions, lang: Lang): string {
  const labels: Array<[keyof ChatProfileFunctions, string, string]> = [
    ['image', 'imágenes', 'images'],
    ['video', 'video', 'video'],
    ['audio', 'audio', 'audio'],
    ['model3d', '3D', '3D'],
    ['nodes', 'flujos de nodos', 'node flows'],
    ['designer', 'Designer (capas y páginas)', 'Designer (layers & pages)'],
    ['offlineReplies', 'respuestas locales', 'offline replies'],
  ];
  const active = labels.filter(([k]) => fn[k]).map(([, es, en]) => (lang === 'es' ? es : en));
  return active.length ? active.join(', ') : lang === 'es' ? 'chat básico' : 'basic chat';
}

function interpolate(template: string, vars: { name: string; desc: string; model: string; funcs: string }): string {
  return template
    .replace(/\{name\}/g, () => vars.name)
    .replace(/\{desc\}/g, () => vars.desc)
    .replace(/\{model\}/g, () => vars.model)
    .replace(/\{funcs\}/g, () => vars.funcs);
}

interface IntentSpec {
  id: string;
  match: RegExp;
  es: readonly string[];
  en: readonly string[];
}

const INTENTS: readonly IntentSpec[] = [
  {
    id: 'greeting',
    match: /^(hola|holi|buenas(\s+tardes|\s+noches|\s+d[ií]as)?|buenos\s+d[ií]as|hey|hi|hello|good\s+(morning|afternoon|evening)|qu[eé]\s+tal|c[oó]mo\s+est[aá]s|how\s+are\s+you|saludos|yo|sup)[\s!?.¡¿,]*$/i,
    es: [
      '¡Hola! Soy **{name}** en modo local. Cuéntame qué quieres crear o pregúntame sobre Studio, Designer, Nodos o perfiles.',
      '¡Buenas! Aquí **{name}** listo para ayudarte sin necesidad de IA externa. ¿Preparamos una imagen, un diseño, o tienes alguna duda?',
      '¡Hola! Todo listo por aquí con el perfil **{name}** ({model}). Dime tu idea o pregúntame cómo usar cualquier herramienta de la app.',
      '¡Qué tal! Estás hablando con **{name}**. Puedo orientarte en modo offline o armar planes de creación paso a paso.',
    ],
    en: [
      'Hi there! I am **{name}** running in local mode. Tell me what you want to create, or ask me anything about Studio, Designer, Nodes, or profiles.',
      'Hello! **{name}** here and ready to help without an external LLM. Want to plan a visual piece or ask how something works?',
      'Hey! You are chatting with **{name}** ({model}). Describe a creative idea or ask about any workspace in Open Gen Studio.',
      'Good to see you! **{name}** is active in offline mode — ask me about the app or describe an image, video, or design to plan it.',
    ],
  },
  {
    id: 'identity',
    match: /(qui[eé]n\s+eres|qu[eé]\s+eres|qu[eé]\s+perfil|cu[aá]l\s+es\s+tu\s+nombre|h[aá]blame\s+de\s+ti|who\s+are\s+you|what\s+are\s+you|which\s+profile|your\s+name|about\s+yourself|qu[eé]\s+modelo\s+(usas|tienes)|what\s+model)/i,
    es: [
      'Soy el perfil **{name}** ({desc}). Ahora mismo opero con **{model}** y tengo activas estas funciones: {funcs}.',
      'Estás usando el perfil **{name}**. {desc} · Modelo actual: **{model}**. Puedes editar mi avatar, color, instrucciones y reglas offline tocando mi nombre arriba.',
      'Me llamo **{name}** ({model}). Mis funciones activas son: {funcs}. Si quieres cambiarme o crear otro perfil, abre la vista de Info arriba.',
    ],
    en: [
      'I am the **{name}** profile ({desc}). Right now I am using **{model}** with these functions enabled: {funcs}.',
      'You are talking to **{name}**. {desc} · Active engine: **{model}**. Tap my header above anytime to edit my avatar, color, instructions, or offline rules.',
      'My profile is **{name}** ({model}). Enabled capabilities: {funcs}. You can customize me or switch profiles from the header info panel.',
    ],
  },
  {
    id: 'capabilities',
    match: /(qu[eé]\s+puedes\s+hacer|para\s+qu[eé]\s+sirves|c[oó]mo\s+(me\s+)?ayudas|ayuda|help|what\s+can\s+you\s+do|capabilities|funciones|capacidades|c[oó]mo\s+empiezo|how\s+do\s+i\s+start|what\s+do\s+you\s+do)/i,
    es: [
      'Con **{name}** puedo trabajar con: **{funcs}**. En modo local también respondo dudas sobre la app y preparo planes ejecutables cuando describes lo que quieres crear.',
      'Estas son mis funciones activas: **{funcs}**. Prueba decirme algo como *"Crea un póster minimalista 4:5"* o pregúntame por Designer, Nodos, Biblioteca o perfiles.',
      'Puedo ayudarte de dos formas: respondiendo preguntas rápidas offline (en español o inglés) y preparando planes de **{funcs}** listos para revisar antes de generar.',
    ],
    en: [
      'With **{name}** I support: **{funcs}**. In offline mode I can answer questions about the studio and build ready-to-run plans whenever you describe what you want to make.',
      'My active capabilities are **{funcs}**. Try asking for a creative piece like *"Create a minimalist 4:5 poster"* or ask me about Designer, Nodes, Library, or profiles.',
      'I can help in two ways: answering studio questions offline (in English or Spanish) and drafting executable plans for **{funcs}** before you spend anything.',
    ],
  },
  {
    id: 'profiles',
    match: /(perfil|perfiles|subagente|subagentes|profile|profiles|subagent|cambiar\s+de\s+asistente|crear\s+un\s+perfil|switch\s+profile)/i,
    es: [
      'Los **perfiles** son globales: puedes crear tantos como quieras con nombre, avatar, color, tema, instrucciones, modelo propio (o seguir el del composer) y reglas offline. Toca el encabezado del chat arriba para abrir Info y editar o crear uno.',
      'Puedes asignar un perfil a cada chat o como predeterminado de un **Proyecto**, e incluso invocar cualquier perfil como subagente en otro chat escribiendo `@NombreDelPerfil` al inicio del mensaje.',
      'Por defecto el chat usa **Default** (que hereda el modelo del composer). Desde el botón de perfil o la vista de Info puedes crear especialistas —por ejemplo, uno para Diseño, otro para Video o uno 100% Offline.',
    ],
    en: [
      '**Profiles** are global across Open Gen Studio: give each one a name, avatar, accent color, theme, custom instructions, model (or follow the composer), and offline rules. Tap the chat header above to open Info & Edit.',
      'You can assign profiles per chat or as a **Project** default, and invoke any global profile as a subagent in another session by starting your message with `@ProfileName`.',
      'Every chat starts on **Default**, which follows the composer model. Open the chat header info screen to create specialized profiles — like a Designer lead, Video director, or an Offline-only assistant.',
    ],
  },
  {
    id: 'offlineConnect',
    match: /(offline|sin\s+internet|sin\s+ia|modo\s+local|conectar\s+(un\s+)?(modelo|ia|proveedor)|api\s*key|clave\s+api|openrouter|nanogpt|atlas|fal\.ai|how\s+to\s+connect|no\s+llm|local\s+mode)/i,
    es: [
      'En **modo offline/local** funciono sin gastar tokens ni requerir API keys: respondo preguntas frecuentes, ejecuto reglas personalizadas del perfil y preparo planes determinísticos. Si quieres un agente LLM completo, conecta **OpenRouter, NanoGPT o Atlas Cloud** en **Settings**.',
      'No necesitas IA conectada para organizar chats, usar respuestas semi-automatizadas o armar planes básicos. Cuando conectes una clave en **Settings → Providers**, el perfil **Default** usará automáticamente el modelo del composer (o puedes forzar modo offline en un perfil específico).',
      'Puedes elegir en cada perfil si sigue el **modelo del composer**, fija un **modelo específico** o se queda en **solo Offline**. Las claves de OpenRouter, NanoGPT, Atlas y fal se configuran en Settings.',
    ],
    en: [
      'In **offline/local mode** I work with zero API keys or token cost: answering questions, running custom profile rules, and drafting deterministic plans. For a full LLM director, connect **OpenRouter, NanoGPT, or Atlas Cloud** in **Settings**.',
      'You can use semi-automated replies, profiles, and basic planning completely offline. Once you add a provider key in **Settings**, the **Default** profile automatically follows the composer model — or you can lock any profile to Offline-only.',
      'Each profile lets you pick **Follow composer**, a **Custom model**, or **Offline / Local only**. Provider keys (OpenRouter, NanoGPT, Atlas, fal) live in Settings.',
    ],
  },
  {
    id: 'designer',
    match: /(designer|dise[ñn]ador|capas|layers|p[aá]ginas|pages|pdf|vector|vectores|tipograf[ií]a|mesa\s+de\s+trabajo)/i,
    es: [
      '**Designer** te permite componer piezas con capas raster, vectoriales, texto enriquecido, efectos y múltiples páginas (incluyendo presets y exportación a PDF/PNG/SVG). Puedes abrirlo en el panel derecho o a pantalla completa.',
      'En **Designer** puedes trabajar con varias páginas, importar imágenes desde el chat con un clic y ajustar capas, colores y tipografías sin destruir el original.',
      'Si quieres diseñar un póster, carrusel o documento con capas, cambia al espacio **Designer** (o abre la pestaña Designer en el panel derecho de Studio).',
    ],
    en: [
      '**Designer** gives you raster, vector, rich text, FX layers, and multi-page layouts with PDF/PNG/SVG export. Open it in the right Studio board or switch to Full Designer.',
      'You can send any generated image from Chat straight into **Designer** as a layer, add headlines or vector shapes, and manage multiple pages.',
      'For layered layouts, posters, or multi-page docs, open **Designer** from the Studio board tab or the main workspace switcher.',
    ],
  },
  {
    id: 'nodes',
    match: /(nodos|node\s*canvas|flujo\s+de\s+nodos|omnicanvas|workflow|workflows|pipeline|grafo)/i,
    es: [
      'El **Canvas de Nodos** conecta prompts, imágenes, operaciones y videos como tarjetas encadenadas para iterar sin repetir todo desde cero. También tienes **Omnicanvas** para ver la sesión completa en un solo grafo.',
      'Usa **Nodes** cuando necesites flujos repetibles o múltiples ramas (por ejemplo: generar base → quitar fondo → escalar → animar). Puedes abrirlo junto al chat en la pestaña **Nodes** del panel derecho.',
      'Los **Workflows** del composer te dan recetas probadas de varios pasos que funcionan tanto en Chat como en el Canvas de Nodos.',
    ],
    en: [
      'The **Node Canvas** links prompts, images, ops, and video steps as connected cards so you can iterate without re-running everything. **Omnicanvas** brings the whole session together.',
      'Use **Nodes** for branching or repeatable pipelines (e.g., generate → remove background → upscale → animate). You can view it side-by-side in the Studio board’s **Nodes** tab.',
      'Composer **Workflows** provide proven multi-step structures that work across both Chat and the Node Canvas.',
    ],
  },
  {
    id: 'library',
    match: /(biblioteca|library|brand\s*kit|kit\s+de\s+marca|estilo\s+visual|visual\s+style|moodboard|sujetos|subjects|personajes)/i,
    es: [
      'En **Library** guardas **Brand Kits** (logos, colores, fuentes), **Estilos Visuales** y **Subjects** (personajes, productos o lugares) que luego puedes citar con `@Nombre` o activar desde el perfil.',
      'La **Biblioteca** es compartida en toda la app: guarda tu marca o personaje una vez y reutilízalo en cualquier chat, flujo o diseño.',
      'Puedes vincular un **Brand Kit** o **Visual Style** por defecto dentro de un perfil de chat para que siempre trabaje con tu identidad visual.',
    ],
    en: [
      '**Library** stores your **Brand Kits** (logos, tokens, fonts), **Visual Styles**, and **Subjects** (characters, products, locations) that you can reference with `@Name` or attach to a profile.',
      'Everything in **Library** is shared across sessions — save a brand kit or character once and reuse it in Chat, Nodes, or Designer.',
      'Tip: you can set a default **Brand Kit** or **Visual Style** inside a Chat Profile so that assistant always stays on-brand.',
    ],
  },
  {
    id: 'projects',
    match: /(proyecto|proyectos|project|projects|documento|documentos|document|documents|carpeta|organizar)/i,
    es: [
      'Los **Proyectos** agrupan sesiones, assets y documentos (`.md`, `.txt`, `.docx`, `.pdf`, `.svg`) bajo una misma carpeta con color e ícono. Además, puedes asignar un perfil de chat predeterminado a cada proyecto.',
      'Desde la vista de **Info** de este chat puedes vincular la sesión a un Proyecto existente o revisar los medios y documentos compartidos aquí.',
      'Organiza tus entregas por cliente o campaña en **Projects**; cada proyecto puede tener su propio perfil predeterminado para arrancar con el tono y herramientas correctas.',
    ],
    en: [
      '**Projects** group your sessions, assets, and documents (`.md`, `.txt`, `.docx`, `.pdf`, `.svg`) with a color and icon — and each project can also have its own default Chat Profile.',
      'Open this chat’s **Info** view to assign the session to a Project or browse all media and documents generated in this thread.',
      'Use **Projects** to keep client or campaign work tidy; assigning a default profile to a project applies it automatically to sessions inside it.',
    ],
  },
  {
    id: 'imageTips',
    match: /(c[oó]mo\s+(creo|hago|genero)\s+una?\s+(imagen|foto)|mejorar\s+(mi\s+)?prompt|consejos?\s+de\s+prompt|how\s+to\s+(make|create|generate)\s+an?\s+image|prompt\s+tips)/i,
    es: [
      'Para mejores imágenes describe en orden: **sujeto + acción + entorno + encuadre/lente + iluminación + estilo/materiales**. Por ejemplo: *"Botella de perfume negro mate sobre piedra húmeda, plano macro 85mm, luz suave de ventana lateral"*.',
      'Tip rápido de prompt: indica formato (`1:1`, `4:5`, `9:16`, `16:9`) y cuántas variantes quieres (ej. *"2 variantes"*). Evita adjetivos vacíos y describe luz y materiales concretos.',
      'Solo escribe tu idea aquí (puedes adjuntar una referencia) y prepararé el plan con formato y opciones antes de generar.',
    ],
    en: [
      'For strong images, describe in order: **subject + action + setting + framing/lens + lighting + materials/style**. Example: *"Matte black perfume bottle on wet stone, 85mm macro shot, soft side window light"*.',
      'Quick prompt tip: mention the aspect ratio (`1:1`, `4:5`, `9:16`, `16:9`) and variant count (e.g. *"2 variations"*). Concrete lighting and textures beat buzzwords.',
      'Just describe the scene right here (optionally attach a reference image) and I will assemble the plan for your approval.',
    ],
  },
  {
    id: 'videoTips',
    match: /(c[oó]mo\s+(hago|creo|genero)\s+un\s+v[ií]deo|c[oó]mo\s+anim|how\s+to\s+(make|create)\s+a?\s*video|video\s+tips|keyframes)/i,
    es: [
      'La forma más controlada de hacer video es **imagen primero → animar después**: adjunta una imagen (o pídela primero) y describe un movimiento claro de cámara y duración (ej. *"5s, órbita lenta alrededor del producto"*).',
      'Para animaciones consistentes indica: qué se mueve, cómo se mueve la cámara (paneo, órbita, push-in) y la duración en segundos (`5s`, `10s`).',
      'Puedes pedir directamente *"Anima esta escena 5 segundos con cámara lenta"* y preparo el plan imagen → video paso a paso.',
    ],
    en: [
      'The most reliable video workflow is **image first → animate next**: attach a keyframe (or generate one first) and describe one clear camera move plus duration (e.g. *"5s slow orbit"*).',
      'For clean motion, specify what moves, the camera direction (pan, orbit, push-in), and duration (`5s`, `10s`).',
      'Try saying *"Animate this scene for 5 seconds with a slow push-in"* and I will draft an image-to-video plan.',
    ],
  },
  {
    id: 'budget',
    match: /(cu[aá]nto\s+cuesta|precio|precios|costo|costos|presupuesto|gasto|gastos|budget|pricing|price|cost|spend|spending|es\s+gratis|is\s+it\s+free)/i,
    es: [
      'El modo **offline/local** y las herramientas locales (Designer, Biblioteca, Proyectos, respuestas offline) no tienen costo. Cuando generas con proveedores externos, la app estima el costo y te pide aprobación antes de gastar.',
      'Puedes definir un **límite de presupuesto** en **Settings** y ver el gasto acumulado de este chat dentro de su vista de **Info → Session usage**.',
      'Nunca se cobra nada sin mostrar primero la tarjeta de plan o confirmación de costo; además puedes revisar el historial en el panel de **Spending**.',
    ],
    en: [
      '**Offline/local mode** and local tools (Designer, Library, Projects, offline replies) are completely free. External provider runs always show an estimate and ask for approval first.',
      'You can set a **spending budget** in **Settings** and inspect this chat’s token/USD usage right inside **Info → Session usage**.',
      'Open Gen Studio estimates paid plans before running them, and you can track all spending in the **Spending** panel.',
    ],
  },
  {
    id: 'ideas',
    match: /(dame\s+ideas|qu[eé]\s+puedo\s+crear|no\s+s[eé]\s+qu[eé]\s+hacer|insp[ií]rame|ejemplos|give\s+me\s+ideas|inspire\s+me|brainstorm|what\s+should\s+i\s+make|examples)/i,
    es: [
      'Aquí tienes 3 ideas rápidas para probar ahora mismo:\n- **Producto:** *"Foto editorial de una taza de cerámica artesanal sobre mesa de lino, luz de mañana 4:5"*\n- **Video:** *"Anima una toma cinematográfica de lluvia cayendo sobre neón en Tokio, 5s 16:9"*\n- **Diseño:** *"Póster minimalista de exposición de arquitectura con titular \'FORMA Y LUZ\'"*',
      '¿Qué tal alguna de estas?\n- **Retrato:** *"Retrato editorial de una escultora en su taller, luz natural suave"*\n- **3D / Concept:** *"Render 3D isométrico de un estudio creativo acogedor al atardecer"*\n- **Social:** *"Carrusel 4:5 para lanzamiento de café de especialidad"*',
      'Te propongo empezar por algo concreto:\n- Un **hero shot** de producto con 2 variantes de iluminación\n- Un **storyboard de 4 tomas** para un corto o reel\n- Una **portada en Designer** con imagen de fondo y titular editable',
    ],
    en: [
      'Here are 3 quick ideas you can run right now:\n- **Product:** *"Editorial photo of a handmade ceramic mug on linen, morning window light, 4:5"*\n- **Video:** *"Cinematic rain falling over neon reflections at night, 5s 16:9"*\n- **Design:** *"Minimalist architecture exhibition poster with headline \'FORM & LIGHT\'"*',
      'Try one of these starters:\n- **Portrait:** *"Editorial portrait of a sculptor in her sunlit studio, 35mm"*\n- **3D Concept:** *"Isometric 3D render of a cozy creative studio at golden hour"*\n- **Social:** *"4:5 product launch visual for specialty coffee"*',
      'A few creative directions to kick off:\n- A **product hero shot** with 2 lighting variations\n- A **4-shot storyboard** for a short reel\n- A **layered Designer poster** with generated art and editable typography',
    ],
  },
  {
    id: 'thanks',
    match: /^(muchas\s+)?(gracias|mil\s+gracias|thanks|thank\s+you|thx|ty|genial|perfecto|excelente|s[uú]per|ok|okay|vale|listo|entendido|cool|great|awesome|got\s+it|nice)[\s!?.¡¿,]*$/i,
    es: [
      '¡Con gusto! Aquí sigo si necesitas planear algo o ajustar el chat.',
      '¡De nada! Cuando quieras crear una imagen, video o diseño, solo escríbeme.',
      '¡Perfecto! Si quieres cambiar de perfil o añadir respuestas rápidas, toca el encabezado arriba.',
      '¡A la orden! Dime cuando quieras continuar.',
    ],
    en: [
      'You’re welcome! Let me know whenever you want to create or adjust something.',
      'Happy to help! Just describe what you want to make next whenever you’re ready.',
      'Sounds good! Tap the chat header anytime to tweak this profile or add custom offline replies.',
      'Anytime! Ready whenever you are.',
    ],
  },
  {
    id: 'farewell',
    match: /^(adi[oó]s|chao|chau|hasta\s+luego|nos\s+vemos|bye|goodbye|see\s+you|see\s+ya|hasta\s+pronto)[\s!?.¡¿,]*$/i,
    es: [
      '¡Hasta luego! Tu chat y perfiles quedan guardados aquí.',
      '¡Nos vemos! Cuando vuelvas, **{name}** seguirá listo donde lo dejamos.',
      '¡Chao! Éxitos con tu proyecto.',
    ],
    en: [
      'See you later! Your chat and profiles stay saved right here.',
      'Goodbye! **{name}** will be ready whenever you come back.',
      'Take care! Come back anytime to pick up where we left off.',
    ],
  },
];

const FALLBACK = {
  es: [
    'Estoy en modo local como **{name}** ({model}). Puedo responder preguntas sobre la app (perfiles, Designer, Nodos, Biblioteca, precios, prompts) o preparar un plan si describes la imagen, video o diseño que quieres crear.',
    'Ahora mismo trabajo en modo offline con **{name}**. Si tienes una duda sobre cómo usar Studio pregúntame con confianza, o descríbeme directamente qué quieres generar para armar el plan.',
    'Buena pregunta — en modo local (sin LLM externo) tengo respuestas integradas para ayudarte con Studio y un planificador creativo. Si quieres conversación abierta con IA, conecta un proveedor en **Settings**, o añade tus propias respuestas en **Info → Edit**.',
  ],
  en: [
    'I am running locally as **{name}** ({model}). I can answer questions about the studio (profiles, Designer, Nodes, Library, pricing, prompts) or draft a plan if you describe an image, video, or design to create.',
    'I am currently in offline mode as **{name}**. Ask me how any part of Open Gen Studio works, or describe what you want to generate and I will prepare an executable plan.',
    'Good question — in local mode (without an external LLM) I handle studio Q&A, custom profile rules, and creative planning. Connect a provider in **Settings** for open-ended AI chat, or add custom offline rules in **Info → Edit**.',
  ],
} as const;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchCustomRule(profile: ChatProfile, text: string, lang: Lang, turnIndex: number): string | null {
  const rules = profile.offlineRules;
  if (!rules?.length) return null;
  const low = text.trim().toLowerCase();
  for (const rule of rules) {
    const matched = rule.triggers.some((t) => {
      const needle = t.trim().toLowerCase();
      if (!needle) return false;
      const re = needle.startsWith('/')
        ? new RegExp(`(^|\\s)${escapeRe(needle)}(?=$|[\\s.,!?;:])`, 'i')
        : new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(needle)}(?=$|[^\\p{L}\\p{N}])`, 'iu');
      return re.test(low);
    });
    if (!matched) continue;
    const pool = lang === 'es'
      ? (rule.repliesEs.length ? rule.repliesEs : rule.repliesEn)
      : (rule.repliesEn.length ? rule.repliesEn : rule.repliesEs);
    const chosen = pickVariant(pool, text, turnIndex);
    if (chosen) return chosen;
  }
  return null;
}

/**
 * Bilingual (ES & EN) deterministic offline chat responder with custom profile rules
 * and natural variations across questions and replies.
 */
export function buildOfflineChatReply(input: OfflineChatInput): string {
  const { text, profile, modelLabel, turnIndex = 0 } = input;
  const lang = detectChatLang(text);
  if (profile.functions.offlineReplies === false) {
    return lang === 'es'
      ? 'Las respuestas offline están desactivadas en este perfil. Conecta un proveedor en Settings o actívalas en Profile info → Edit.'
      : 'Offline replies are disabled on this profile. Connect a provider in Settings or enable them in Profile info → Edit.';
  }
  const vars = {
    name: profile.name || 'Default',
    desc: profile.description || (lang === 'es' ? 'Asistente creativo de Studio' : 'Studio creative assistant'),
    model: modelLabel,
    funcs: formatFunctions(profile.functions, lang),
  };

  const custom = matchCustomRule(profile, text, lang, turnIndex);
  if (custom) return interpolate(custom, vars);

  const trimmed = text.trim();
  for (const intent of INTENTS) {
    if (intent.match.test(trimmed)) {
      const pool = lang === 'es' ? intent.es : intent.en;
      return interpolate(pickVariant(pool, trimmed, turnIndex), vars);
    }
  }

  return interpolate(pickVariant(FALLBACK[lang], trimmed, turnIndex), vars);
}
