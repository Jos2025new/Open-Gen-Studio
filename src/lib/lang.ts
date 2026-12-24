export type Lang = 'es' | 'en';

const ES_HINTS = [
  ' el ', ' la ', ' los ', ' las ', ' una ', ' un ', ' de ', ' del ', ' con ', ' para ', ' que ', ' por ',
  ' imagen', ' imágenes', ' video', ' crea', ' haz', ' quiero', ' genera', ' foto', ' fondo', ' estilo',
  ' cartel', ' póster', ' también', ' y ', ' en ', ' sobre ', ' más ', ' muy ',
];

const ES_CHAT_RE = /\b(hola|buenas|buenos|gracias|ayuda|como|cómo|que|qué|quien|quién|puedes|hacer|crear|imagen|imagenes|imágenes|vídeo|diseño|diseñador|capas|nodos|perfil|perfiles|proyecto|proyectos|modelo|modelos|precio|precios|costo|costos|presupuesto|ejemplos|chao|adios|adiós|genial|perfecto|listo|conectar|biblioteca|marca|estilos|sin ia|modo local|funciona|sirve|tarifas)\b/i;
const EN_CHAT_RE = /\b(hello|hi|hey|thanks|thank you|help|how|what|who|can you|make|create|image|video|design|designer|layers|nodes|profile|profiles|project|projects|model|models|price|cost|budget|ideas|examples|bye|goodbye|awesome|great|connect|library|brand|styles|offline|local mode|works)\b/i;

/** Cheap language guess used by the offline planner (Spanish vs English). */
export function detectLang(text: string): Lang {
  const t = ` ${text.toLowerCase()} `;
  if (/[ñáéíóúü¿¡]/.test(t)) return 'es';
  const esHits = (text.match(new RegExp(ES_CHAT_RE.source, 'gi')) ?? []).length;
  const enHits = (text.match(new RegExp(EN_CHAT_RE.source, 'gi')) ?? []).length;
  if (esHits > enHits) return 'es';
  if (enHits > esHits) return 'en';
  let score = 0;
  for (const h of ES_HINTS) if (t.includes(h)) score++;
  return score >= 2 ? 'es' : 'en';
}
