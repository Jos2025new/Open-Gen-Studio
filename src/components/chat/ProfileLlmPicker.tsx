import { useEffect, useMemo, useState } from 'react';
import { Check, Search } from '../ui/icons';
import { LlmFilterBar, LlmRowBody } from '../ui/LlmFilters';
import { filterLlm, llmMakers, type LlmCapability, type LlmModel, type LlmSort } from '../../engine/providers/llm';

const PAGE = 40;

/** Custom profile model: same search, filters and row as Settings and the composer Director list, paginated so large catalogs stay instant. */
export function ProfileLlmPicker({
  models,
  value,
  onChange,
}: {
  models: LlmModel[];
  value: string;
  onChange: (id: string) => void;
}) {
  const [q, setQ] = useState('');
  const [caps, setCaps] = useState<LlmCapability[]>([]);
  const [sort, setSort] = useState<LlmSort>('recommended');
  const [maker, setMaker] = useState('');
  const [shown, setShown] = useState(PAGE);
  const needle = q.trim().toLowerCase();
  const makers = useMemo(() => llmMakers(models), [models]);
  const list = useMemo(
    () => filterLlm(models, { caps, q: needle, sort, maker: makers.some(([n]) => n === maker) ? maker : '' }),
    [models, caps, needle, sort, maker, makers],
  );

  useEffect(() => {
    setShown(PAGE);
  }, [caps, needle, sort, maker, models]);

  if (!models.length) {
    return <input type="text" aria-label="Model ID" value={value} onChange={(e) => onChange(e.target.value)} placeholder="e.g. openai/gpt-4o-mini" />;
  }

  const visible = list.slice(0, shown);
  const selectedOutside = value && !visible.some((m) => m.id === value) ? models.find((m) => m.id === value) : undefined;
  const remaining = list.length - visible.length;

  return (
    <div className="cp-llm-pick">
      <div className="ml-search"><Search size={14} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search models" aria-label="Search profile models" /></div>
      <LlmFilterBar caps={caps} onCaps={setCaps} sort={sort} onSort={setSort} makers={makers} maker={maker} onMaker={setMaker} />
      <div className="ml-scroll cp-llm-list">
        {selectedOutside ? (
          <button key={`sel:${selectedOutside.id}`} type="button" aria-pressed="true" className="ml-row is-selected" onClick={() => onChange(selectedOutside.id)}>
            <LlmRowBody m={selectedOutside} />
            <Check size={14} className="ml-check" />
          </button>
        ) : null}
        {visible.map((m) => (
          <button key={m.id} type="button" aria-pressed={m.id === value} className={`ml-row ${m.id === value ? 'is-selected' : ''}`} onClick={() => onChange(m.id)}>
            <LlmRowBody m={m} />
            {m.id === value ? <Check size={14} className="ml-check" /> : null}
          </button>
        ))}
        {remaining > 0 ? (
          <button type="button" className="ml-row cp-llm-more" onClick={() => setShown((n) => n + PAGE)}>
            Show {Math.min(PAGE, remaining)} more ({remaining} left)
          </button>
        ) : null}
        {!list.length ? <div className="ml-empty">No model matches these filters.</div> : null}
      </div>
    </div>
  );
}
