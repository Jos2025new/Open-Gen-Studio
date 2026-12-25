import type { ReactNode } from 'react';
import { ArrowDownUp, Check, ListFilter } from './icons';
import type { AccessKind } from '../../engine/accessTypes';
import { contextLabel, filterLlm, type LlmCapability, type LlmModel, type LlmSort } from '../../engine/providers/llm';
import type { LlmProviderId } from '../../engine/types';
import { formatUsd } from '../../lib/format';
import { useStore } from '../../store/store';
import { AccessBadge, accessKindForLlm, isFreeLlmModel } from './AccessBadge';
import { FilterMenu } from './FilterMenu';
import { VisionTag } from './VisionTag';
import { ResultsMenu } from './ResultsMenu';

const CAPS: Array<{ id: LlmCapability; label: string; tip: string }> = [
  { id: 'vision', label: 'Vision', tip: 'Sees images: attachments, the Designer page, results it looks at' },
  { id: 'reasoning', label: 'Reasoning', tip: 'Thinks before answering' },
  { id: 'videoInput', label: 'Video input', tip: 'Takes video as input' },
  { id: 'audioInput', label: 'Audio input', tip: 'Takes audio as input' },
];
const SORTS: Array<{ id: LlmSort; label: string }> = [
  { id: 'recommended', label: 'Recommended' },
  { id: 'price', label: 'Price: low → high' },
  { id: 'context', label: 'Context: largest' },
  { id: 'name', label: 'Name A–Z' },
];

/** Applies capability, search, maker, sort, and optional free-only filtering to LLM models. */
export function filterLlmWithFree(
  models: LlmModel[],
  opts: { caps?: LlmCapability[]; q?: string; sort?: LlmSort; maker?: string; freeOnly?: boolean } = {},
): LlmModel[] {
  const subset = opts.freeOnly ? models.filter((m) => isFreeLlmModel(m)) : models;
  return filterLlm(subset, opts);
}

/** Capability checkboxes, an optional Free toggle chip, an optional "All makers" menu and the order for agent model lists. Models without tool calling stay listed (marked, after the rest). */
export function LlmFilterBar({
  caps,
  onCaps,
  sort,
  onSort,
  makers,
  maker = '',
  onMaker,
  freeOnly = false,
  onFreeOnly,
}: {
  caps: LlmCapability[];
  onCaps: (c: LlmCapability[]) => void;
  sort: LlmSort;
  onSort: (s: LlmSort) => void;
  makers?: Array<[string, number]>;
  maker?: string;
  onMaker?: (m: string) => void;
  freeOnly?: boolean;
  onFreeOnly?: (next: boolean) => void;
}) {
  return (
    <div className="ml-filters llm-filters">
      <ResultsMenu label="Filter by" icon={ListFilter} active={caps.length > 0 || Boolean(maker)} width={260}>
        <div className="results-controls">
          {CAPS.map((c) => {
            const on = caps.includes(c.id);
            return (
              <button key={c.id} type="button" className={`ml-filter ${on ? 'is-active' : ''}`} data-tip={c.tip} aria-pressed={on} onClick={() => onCaps(on ? caps.filter((x) => x !== c.id) : [...caps, c.id])}>
                {on ? <Check size={11} /> : null}
                {c.label}
              </button>
            );
          })}
          {makers && onMaker && makers.length > 1 ? (
            <FilterMenu
              label={maker || 'All makers'}
              value={maker}
              active={Boolean(maker)}
              onChange={onMaker}
              options={[['', 'All makers'], ...makers.map(([name, n]): [string, ReactNode] => [name, <span key={name} className="ml-filter-opt">{name} <span className="faint num">{n}</span></span>])]}
            />
          ) : null}
        </div>
      </ResultsMenu>
      {onFreeOnly ? (
        <button
          type="button"
          className={`ml-filter ${freeOnly ? 'is-active' : ''}`}
          data-tip="Show only free models (:free or $0/$0)"
          aria-pressed={freeOnly}
          onClick={() => onFreeOnly(!freeOnly)}
        >
          {freeOnly ? <Check size={11} /> : null}
          Free
        </button>
      ) : null}
      <FilterMenu label={`Order by · ${SORTS.find((s) => s.id === sort)?.label ?? 'Recommended'}`} icon={<ArrowDownUp size={12} />} value={sort} onChange={onSort} options={SORTS.map((s): [LlmSort, string] => [s.id, s.label])} />
    </div>
  );
}

/** One agent model: name, access badge, vision, context, price on the first line; the provider's description below. */
export function LlmRowBody({
  m,
  provider,
  accessKind,
}: {
  m: LlmModel;
  provider?: LlmProviderId | 'offline';
  accessKind?: AccessKind;
}) {
  const storeProvider = useStore((s) => s.settings.agent.provider);
  const effectiveProvider = provider ?? storeProvider;
  const kind: AccessKind =
    accessKind ??
    (effectiveProvider === 'offline'
      ? isFreeLlmModel(m)
        ? 'free'
        : 'api'
      : accessKindForLlm(effectiveProvider, m));
  return (
    <span className="ml-main">
      <span className="llm-line">
        <span className="ml-name">{m.name}</span>
        <AccessBadge kind={kind} />
        {m.tools ? null : <span className="vision-tag" data-tip="No tool calling: the agent cannot use this model for its tools">no tools</span>}
        <VisionTag vision={m.vision} />
        {m.reasoning ? <span className="vision-tag" data-tip="Reasoning">R</span> : null}
        {m.contextLength ? <span className="llm-ctx num" data-tip="Context window (tokens)">{contextLabel(m.contextLength)}</span> : null}
        {m.inputPrice != null ? <span className="ml-price num" data-tip="USD per million input / output tokens">{`${formatUsd(m.inputPrice)}/${formatUsd(m.outputPrice ?? 0)}`}</span> : null}
      </span>
      <span className="ml-sub" title={m.description ?? m.id}>{m.description ?? m.id}</span>
    </span>
  );
}
