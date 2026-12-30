import { LLM_LABELS } from '../providers/llm';
import type { LlmProviderId } from '../types';

/** Formats a short notice + collapsible "Mostrar más" detail when Web search is incompatible with the active model/engine. */
export function webSearchUnavailableNotice(opts: {
  provider: LlmProviderId | 'offline';
  model?: string;
  modelName?: string;
  reason: 'offline' | 'no-tools';
}): { text: string; detail: string } {
  const providerLabel = opts.provider === 'offline' ? 'Local offline' : LLM_LABELS[opts.provider];
  if (opts.reason === 'offline') {
    return {
      text: 'Conecta un proveedor o suscripción para usar búsqueda web.',
      detail: `Proveedor activo: ${providerLabel}. El planificador local no ejecuta herramientas ni búsqueda web (research_web).`,
    };
  }
  const modelLabel = opts.modelName && opts.model && opts.modelName !== opts.model
    ? `${opts.modelName} (${opts.model})`
    : (opts.modelName || opts.model || 'Desconocido');
  return {
    text: 'La búsqueda web no está disponible con este modelo.',
    detail: `Proveedor activo: ${providerLabel} · Modelo: ${modelLabel}. Motivo: este modelo no admite llamadas a herramientas (tools: false), necesarias para ejecutar research_web.`,
  };
}
