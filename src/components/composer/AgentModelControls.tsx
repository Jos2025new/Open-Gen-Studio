import { useEffect, useState } from 'react';
import { ModelBrandIcon } from '../ui/ModelBrandIcon';
import { recipientOf } from '../../engine/agent/recipient';
import { useRecipientThread } from '../../engine/agent/useThread';
import { VisionTag } from '../ui/VisionTag';
import { LlmFilterBar, LlmRowBody, filterLlmWithFree } from '../ui/LlmFilters';
import {
  activeConnection,
  CREDENTIAL_ORIGIN_LABELS,
  formatConnectionProvenance,
  isConnectionFreeOnly,
  resolveProviderConnections,
  type ProviderConnection,
} from '../../engine/providerConnections';
import { fetchHostAccounts, getCachedHostAccounts, listHostAccountModels } from '../../engine/providers/hostAccount';
import { listLlmModels, LLM_LABELS, llmMaker, llmMakers, type LlmCapability, type LlmModel, type LlmSort } from '../../engine/providers/llm';
import { ArrowLeft, Check, ChevronDown, ChevronRight, ChevronUp, Info, RotateCcw, Search } from '../ui/icons';
import { WAVE2_ACCOUNT_SLOTS, type HostAccountSlot } from '../../engine/accessTypes';
import { loadLlmCatalog, modelSummary, pickComposerModel, preferredModel, resetAgentModel, resetComposerModel } from '../../engine/catalog';
import { activateConnection, pickConnectionModel } from '../../engine/llmCatalog';
import { MEDIA_KINDS, type MediaKind, type ModelSummary } from '../../engine/types';
import { setComposer, setSettings, useStore } from '../../store/store';
import { Chip } from '../ui/primitives';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { ModelList } from './ModelList';
import { setSessionModelAsDefault } from '../../engine/agent/sessionModel';

type PickerId = 'director' | MediaKind;
const label: Record<PickerId, string> = { director: 'Director', image: 'Image', video: 'Video', audio: 'Audio', model3d: '3D' };

function modelName(ref: string | null | undefined): string {
  if (!ref) return 'No connected model';
  return modelSummary(ref)?.name ?? ref.split('::')[1] ?? ref;
}

const mediaModel = (m: ModelSummary) => !m.tags.length;

function SummaryRow({ id, name, modelId, state, onClick, setAsDefault }: { id: PickerId; name: string; modelId: string; state: 'auto' | 'manual' | 'default'; onClick: () => void; setAsDefault?: () => void }) {
  return (
    <div className="agent-model-row">
      <button type="button" className="agent-model-role" onClick={onClick}>{label[id]}</button>
      <button type="button" className="agent-model-name" title={name} onClick={onClick}><ModelBrandIcon id={modelId} name={name} local={modelId.startsWith('local::') || name === 'Local planner'} className="model-brand-small" /><span className="agent-model-label">{name}</span></button>
      {setAsDefault ? <button type="button" className="link-btn" onClick={setAsDefault}>Set as default</button> : <span className={`agent-model-state is-${state}`}>{state === 'manual' ? 'set' : state === 'default' ? 'default' : 'auto'}</span>}
      <button type="button" aria-label={`Choose ${label[id]} model`} onClick={onClick}><ChevronRight size={13} /></button>
    </div>
  );
}

/** Group label of a Director model: its maker (id prefix first, then name); routers and unknown names go to "Other". */
export function directorFamily(id: string, name: string): string {
  return llmMaker(id, name);
}

function connectionChipLabel(conn: ProviderConnection, all: readonly ProviderConnection[]): string {
  if (conn.provider === 'host_account') return conn.label.split(' ')[0];
  const siblings = all.filter((c) => c.provider === conn.provider);
  if (siblings.length > 1) return `${conn.label} · ${CREDENTIAL_ORIGIN_LABELS[conn.credentialOrigin]}`;
  return conn.label;
}

function DirectorList({
  hostAccounts,
  done,
}: {
  hostAccounts: readonly HostAccountSlot[];
  done: () => void;
}) {
  const settings = useStore((s) => s.settings);
  const { agent } = settings;
  const connections = resolveProviderConnections(settings, hostAccounts);
  const currentActiveConn = activeConnection(settings, hostAccounts);
  const [browsingConnId, setBrowsingConnId] = useState<string | null>(null);
  const [gwModels, setGwModels] = useState<Record<string, LlmModel[]>>({});
  const selectedConn = (browsingConnId ? connections.find((c) => c.id === browsingConnId) : undefined)
    ?? currentActiveConn
    ?? (agent.provider === 'offline' ? undefined : undefined);

  const browsingProvider = selectedConn?.provider ?? agent.provider;
  const catalogLlm = useStore((s) => s.catalog.llm);
  const models: LlmModel[] | undefined = (() => {
    if (browsingProvider === 'offline') return undefined;
    if (selectedConn?.provider === 'host_account' && selectedConn.hostAccountId) {
      const prefix = `host:${selectedConn.hostAccountId}`;
      const fromCatalog = (catalogLlm.host_account ?? []).filter((m) => m.id === prefix || m.id.startsWith(`${prefix}/`));
      return fromCatalog.length ? fromCatalog : listHostAccountModels(selectedConn.hostAccountId);
    }
    if (selectedConn?.provider === 'local_gateway' && selectedConn.gatewayId) {
      if (gwModels[selectedConn.gatewayId]?.length) return gwModels[selectedConn.gatewayId];
      if (settings.activeLocalGatewayId === selectedConn.gatewayId) return catalogLlm.local_gateway;
      return undefined;
    }
    return catalogLlm[browsingProvider];
  })();

  const [q, setQ] = useState('');
  const [openFamilies, setOpenFamilies] = useState<string[]>([]);
  const [caps, setCaps] = useState<LlmCapability[]>([]);
  const [sort, setSort] = useState<LlmSort>('recommended');
  const [maker, setMaker] = useState('');
  const [freeOnly, setFreeOnly] = useState(false);

  const lockedFree = browsingProvider === 'openrouter' && isConnectionFreeOnly(settings, selectedConn);
  const effectiveFreeOnly = lockedFree || freeOnly;

  const selectConnectionChip = (conn: ProviderConnection) => {
    setBrowsingConnId(conn.id);
    setQ('');
    setMaker('');
    if (conn.provider === 'local_gateway' && conn.gatewayId) {
      if (settings.activeLocalGatewayId !== conn.gatewayId || !catalogLlm.local_gateway?.length) {
        const gw = settings.localGateways?.find((g) => g.id === conn.gatewayId);
        if (gw) {
          void listLlmModels('local_gateway', { gateway: gw }).then((ms) => {
            setGwModels((prev) => ({ ...prev, [gw.id]: ms }));
          });
        }
      }
      return;
    }
    if (conn.provider !== 'host_account' && !catalogLlm[conn.provider]?.length) {
      void loadLlmCatalog(conn.provider);
    }
  };

  const connectionSwitcher = connections.length > 0 ? (
    <div className="ml-sub-bar" role="group" aria-label="Connected providers">
      {connections.map((conn) => {
        const active = selectedConn ? selectedConn.id === conn.id : currentActiveConn?.id === conn.id;
        return (
          <Chip
            key={conn.id}
            active={active}
            data-conn-id={conn.id}
            data-origin={conn.credentialOrigin}
            title={`${conn.label} · ${CREDENTIAL_ORIGIN_LABELS[conn.credentialOrigin]}`}
            onClick={() => selectConnectionChip(conn)}
          >
            {connectionChipLabel(conn, connections)}
          </Chip>
        );
      })}
    </div>
  ) : null;

  if (browsingProvider === 'offline') {
    return (
      <>
        {connectionSwitcher}
        <div className="ml-empty">The local planner is active. Pick a connected provider above or connect one in Settings.</div>
      </>
    );
  }

  const needle = q.trim().toLowerCase();
  const visibleBase = effectiveFreeOnly ? filterLlmWithFree(models ?? [], { freeOnly: true }) : (models ?? []);
  const makers = llmMakers(visibleBase);
  // The maker filter applies before grouping, so a family never lists models of another maker.
  const list = filterLlmWithFree(models ?? [], { caps, q: needle, sort, maker: makers.some(([n]) => n === maker) ? maker : '', freeOnly: effectiveFreeOnly });
  // Host subscription models and custom sorts show flat for 1-click selection without collapsing into "Other".
  const flat = sort !== 'recommended' || browsingProvider === 'host_account';
  const viewingActive = !selectedConn || selectedConn.id === currentActiveConn?.id;

  const pick = (id: string) => {
    if (selectedConn) {
      pickConnectionModel(selectedConn, id);
    } else {
      setSettings((s) => ({ agent: { ...s.agent, model: id, modelPinned: true } }));
    }
    done();
  };

  const pickAuto = () => {
    if (selectedConn) {
      activateConnection(selectedConn, { loadCatalog: selectedConn.id !== currentActiveConn?.id || !models?.length });
    } else {
      void resetAgentModel();
    }
    done();
  };

  const families = new Map<string, typeof list>();
  for (const m of list) {
    const family = directorFamily(m.id, m.name);
    families.set(family, [...(families.get(family) ?? []), m]);
  }
  const autoSub = viewingActive
    ? `${agent.tier === 'top' ? 'Top tier' : 'Normal tier'} · ${agent.model || 'No model resolved'}`
    : `${selectedConn?.label ?? LLM_LABELS[browsingProvider]} · ${CREDENTIAL_ORIGIN_LABELS[selectedConn?.credentialOrigin ?? 'keyring']}`;

  return (
    <>
      {connectionSwitcher}
      <div className="ml-search"><Search size={14} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Director models" aria-label="Search Director models" /></div>
      <LlmFilterBar caps={caps} onCaps={setCaps} sort={sort} onSort={setSort} makers={makers} maker={maker} onMaker={setMaker} freeOnly={effectiveFreeOnly} onFreeOnly={(v) => { if (!lockedFree) setFreeOnly(v); }} />
      <div className="ml-scroll agent-director-list">
        <button type="button" className={`ml-row ${viewingActive && !agent.modelPinned ? 'is-selected' : ''}`} onClick={pickAuto}>
          <span className="ml-main"><span className="ml-name">Auto</span><span className="ml-sub">{autoSub} <VisionTag vision={viewingActive ? models?.find((m) => m.id === agent.model)?.vision : undefined} /></span></span>
          {viewingActive && !agent.modelPinned ? <Check size={14} className="ml-check" /> : null}
        </button>
        {flat ? list.map((m) => (
          <button key={m.id} type="button" className={`ml-row ${viewingActive && agent.modelPinned && m.id === agent.model ? 'is-selected' : ''}`} onClick={() => pick(m.id)}>
            <LlmRowBody m={m} />
            {viewingActive && agent.modelPinned && m.id === agent.model ? <Check size={14} className="ml-check" /> : null}
          </button>
        )) : [...families.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([family, entries]) => {
          const selected = viewingActive && entries.some((m) => agent.modelPinned && m.id === agent.model);
          const open = Boolean(needle) || caps.length > 0 || Boolean(maker) || selected || openFamilies.includes(family);
          return (
            <div key={family} className="ml-group is-family">
              <button type="button" className={`ml-family ${open ? 'is-open' : ''}`} onClick={() => setOpenFamilies((xs) => xs.includes(family) ? xs.filter((x) => x !== family) : [...xs, family])} aria-expanded={open}>
                <ChevronDown size={13} /><span>{family}</span><span className="faint num">{entries.length}</span>
              </button>
              {open ? entries.map((m) => (
                <button key={m.id} type="button" className={`ml-row ${viewingActive && agent.modelPinned && m.id === agent.model ? 'is-selected' : ''}`} onClick={() => pick(m.id)}>
                  <LlmRowBody m={m} />
                  {viewingActive && agent.modelPinned && m.id === agent.model ? <Check size={14} className="ml-check" /> : null}
                </button>
              )) : null}
            </div>
          );
        })}
        {!list.length ? <div className="ml-empty">{models?.length ? 'No model matches these filters.' : 'The Director catalog is not loaded. It will remain on the current automatic model.'}</div> : null}
      </div>
    </>
  );
}

export function AgentModelControls({ chatNodeId }: { chatNodeId?: string } = {}) {
  const pop = usePopover();
  const [picker, setPicker] = useState<PickerId | null>(null);
  const [showInfo, setShowInfo] = useState(false);
  const [hostAccounts, setHostAccounts] = useState<HostAccountSlot[]>(() => getCachedHostAccounts() ?? WAVE2_ACCOUNT_SLOTS);
  const composer = useStore((s) => s.composer);
  const settings = useStore((s) => s.settings);
  const { agent, ops } = settings;
  const activeSessionId = useStore((s) => s.activeSessionId);
  const sessionChoices = useRecipientThread(activeSessionId, chatNodeId, (a) => a.settings, undefined);
  const directorModels = useStore((s) => (agent.provider === 'offline' ? undefined : s.catalog.llm[agent.provider]));
  const directorStatus = useStore((s) => (agent.provider === 'offline' ? undefined : s.catalog.llmStatus[agent.provider]));
  useStore((s) => s.catalog.models);

  useEffect(() => {
    const cached = getCachedHostAccounts();
    if (cached) {
      setHostAccounts(cached);
      return;
    }
    if (!pop.open) return;
    let alive = true;
    void fetchHostAccounts({ preferCache: true }).then((res) => {
      if (alive && res.ok) setHostAccounts(res.accounts);
    });
    return () => { alive = false; };
  }, [pop.open]);

  // Saved route overrides remain visible as a category choice until the user replaces or releases it.
  const manual = {
    image: Boolean(composer.userPicked?.image || ops.edit),
    video: Boolean(composer.userPicked?.video || Object.keys(composer.videoRoutes ?? {}).length || ops.videoEdit),
    audio: Boolean(composer.userPicked?.audio),
    model3d: Boolean(composer.userPicked?.model3d),
  };
  const manualCount = Number(Boolean(agent.modelPinned)) + MEDIA_KINDS.filter(kind => manual[kind]).length;
  const hostSlotLabel = agent.model.startsWith('host:')
    ? WAVE2_ACCOUNT_SLOTS.find((s) => `host:${s.id}` === agent.model || agent.model.startsWith(`host:${s.id}/`))?.label
    : undefined;
  const baseDirectorLabel = agent.provider === 'offline'
    ? 'Local planner'
    : (directorModels?.find((m) => m.id === agent.model)?.name ?? hostSlotLabel ?? agent.model)
      || (directorStatus === 'loading' ? `Loading ${LLM_LABELS[agent.provider]}…` : LLM_LABELS[agent.provider]);
  const activeConn = activeConnection(settings, hostAccounts);
  const directorLabel = agent.provider !== 'offline' && activeConn
    ? formatConnectionProvenance(baseDirectorLabel, activeConn)
    : baseDirectorLabel;

  const rows = [
    { id: 'director' as const, modelId: agent.model, name: directorLabel, state: agent.modelPinned ? 'manual' as const : 'auto' as const },
    ...MEDIA_KINDS.map(kind => ({ id: kind, modelId: composer[kind].modelRef, name: modelName(composer[kind].modelRef), state: manual[kind] ? 'manual' as const : 'auto' as const })),
  ];
  const close = () => { setPicker(null); setShowInfo(false); pop.close(); };
  const releaseOverrides = (kind: MediaKind) => {
    if (kind === 'image') setSettings(s => ({ ops: { ...s.ops, edit: null } }));
    if (kind === 'video') {
      setComposer({ videoRoutes: undefined });
      setSettings(s => ({ ops: { ...s.ops, videoEdit: null } }));
    }
  };
  const choose = (ref: string | null) => {
    if (!picker || picker === 'director') return;
    releaseOverrides(picker);
    if (ref) void pickComposerModel(picker, ref, true, recipientOf(activeSessionId, undefined, chatNodeId).id);
    else void resetComposerModel(picker);
    setPicker(null);
  };
  const pickerConfig = picker && picker !== 'director'
    ? { kind: picker, value: composer.userPicked?.[picker] ? composer[picker].modelRef : null, auto: `Connected default (${modelName(preferredModel(picker))})` }
    : null;
  const resetAll = () => {
    void resetAgentModel();
    for (const kind of MEDIA_KINDS) {
      releaseOverrides(kind);
      if (manual[kind]) void resetComposerModel(kind);
    }
  };

  return (
    <>
      <Chip ref={pop.ref} className="models-chip" active={pop.open} aria-expanded={pop.open} aria-haspopup="dialog" onClick={pop.toggle} data-tip="Models used by the agent">
        {manualCount ? `Models · ${manualCount}` : 'Models'}
        {pop.open ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
      </Chip>
      <Popover open={pop.open} anchor={pop.ref} onClose={close} width={picker ? 400 : 340} label="Agent models" className="agent-model-pop">
        {picker ? (
          <>
            <button type="button" className="agent-model-back" onClick={() => setPicker(null)}><ArrowLeft size={14} /> Models</button>
            <PopoverHeader title={label[picker]} sub={picker === 'director' ? 'Choose the planner or leave it on Auto.' : 'Choose a model. Its compatible input variant is resolved automatically; Auto uses the connected default.'} />
            {picker === 'director' ? <DirectorList hostAccounts={hostAccounts} done={() => setPicker(null)} /> : pickerConfig ? (
              <ModelList kind={pickerConfig.kind} value={pickerConfig.value ?? null} filter={pickerConfig.kind === 'image' ? mediaModel : undefined} autoOption={pickerConfig.auto} familyTree automaticVariants onSelect={choose} />
            ) : null}
          </>
        ) : (
          <>
            <PopoverHeader
              title="Models"
              sub={showInfo ? 'Input variants resolve automatically.' : undefined}
              right={
                <button
                  type="button"
                  className="icon-btn icon-btn-sm"
                  aria-label="About models"
                  aria-expanded={showInfo}
                  data-tip="Input variants resolve automatically."
                  onClick={() => setShowInfo((v) => !v)}
                >
                  <Info size={14} />
                </button>
              }
            />
            <div className="agent-model-summary">
              {rows.map((r) => {
                const kind = r.id === 'image' || r.id === 'video' ? r.id : null;
                const choice = kind ? sessionChoices?.[kind] : undefined;
                const setAsDefault = kind && choice?.modelRef && choice.modelRef !== composer[kind].modelRef
                  ? () => { void setSessionModelAsDefault(activeSessionId, kind, recipientOf(activeSessionId, undefined, chatNodeId).id); }
                  : undefined;
                return <SummaryRow key={r.id} {...r} onClick={() => setPicker(r.id)} setAsDefault={setAsDefault} />;
              })}
            </div>
            {manualCount > 0 && <div className="agent-model-foot">
              <button type="button" className="link-btn" onClick={resetAll}><RotateCcw size={12} /> Reset all to Auto</button>
            </div>}
          </>
        )}
      </Popover>
    </>
  );
}
