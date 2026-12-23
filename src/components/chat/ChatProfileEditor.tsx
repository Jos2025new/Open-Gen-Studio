import { useMemo, useRef, useState } from 'react';
import { ChevronLeft, Cpu, Pencil, Plus, Trash2, Type, Upload } from '../ui/icons';
import {
  CHAT_THEME_PRESETS,
  DEFAULT_FUNCTIONS,
  PROFILE_COLOR_PRESETS,
  assignSessionProfile,
  createChatProfile,
  updateChatProfile,
  type AvatarRingStyle,
  type ChatProfile,
  type ChatProfileAvatar,
  type ChatProfileFunctions,
  type ChatThemeId,
  type OfflineCustomRule,
} from '../../store/chatProfiles';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { useStore } from '../../store/store';
import { SKILLS, WORKFLOWS } from '../../engine/skills';
import { isKit } from '../../engine/libraryTypes';
import { LLM_LABELS } from '../../engine/providers/llm';
import { loadLlmCatalog } from '../../engine/catalog';
import { uploadFiles } from '../../engine/assetActions';
import { uid } from '../../lib/id';
import type { AgentStyle, LlmProviderId } from '../../engine/types';
import { ChatAvatar } from './ChatAvatar';

const FUNCTION_META: ReadonlyArray<{ key: keyof ChatProfileFunctions; label: string; desc: string }> = [
  { key: 'image', label: 'Images', desc: 'Generate & edit images' },
  { key: 'video', label: 'Video', desc: 'Animate & generate clips' },
  { key: 'audio', label: 'Audio', desc: 'Music & speech models' },
  { key: 'model3d', label: '3D', desc: '3D model generation' },
  { key: 'nodes', label: 'Node Canvas', desc: 'Build & run node flows' },
  { key: 'designer', label: 'Designer', desc: 'Layered layouts & pages' },
  { key: 'offlineReplies', label: 'Offline replies', desc: 'Bilingual Q&A & custom local rules' },
];

export function ChatProfileEditor({
  sessionId,
  profile,
  onCancel,
  onSaved,
}: {
  sessionId: string;
  /** Undefined means creating a new profile. */
  profile?: ChatProfile;
  onCancel: () => void;
  onSaved: (savedId: string) => void;
}) {
  const isNew = !profile;
  const library = useStore((s) => s.library);
  const assets = useStore((s) => s.assets);
  const llmCatalog = useStore((s) => s.catalog.llm);
  const settings = useStore((s) => s.settings);

  const [name, setName] = useState(profile?.name ?? '');
  const [description, setDescription] = useState(profile?.description ?? '');
  const [instructions, setInstructions] = useState(profile?.instructions ?? '');
  const [color, setColor] = useState(profile?.color ?? '#10b981');
  const [ringStyle, setRingStyle] = useState<AvatarRingStyle>(profile?.ringStyle ?? 'solid');
  const [avatar, setAvatar] = useState<ChatProfileAvatar>(profile?.avatar ?? { kind: 'model', value: '' });
  const avatarPop = usePopover();
  const [chatTheme, setChatTheme] = useState<ChatThemeId>(profile?.chatTheme ?? 'doodle');
  const [modelMode, setModelMode] = useState<'composer' | 'custom' | 'offline'>(profile?.modelMode ?? 'composer');
  const [customProvider, setCustomProvider] = useState<LlmProviderId>(
    (profile?.model?.provider && profile.model.provider !== 'offline' ? profile.model.provider : settings.agent.provider !== 'offline' ? settings.agent.provider : 'openrouter') as LlmProviderId,
  );
  const [customModel, setCustomModel] = useState(profile?.model?.model ?? settings.agent.model ?? '');
  const [agentStyle, setAgentStyle] = useState<AgentStyle | 'composer'>(profile?.agentStyle ?? 'composer');
  const [functions, setFunctions] = useState<ChatProfileFunctions>(profile ? { ...DEFAULT_FUNCTIONS, ...profile.functions } : { ...DEFAULT_FUNCTIONS });
  const [skillId, setSkillId] = useState<string>(profile?.defaults?.skillId ?? '');
  const [workflowId, setWorkflowId] = useState<string>(profile?.defaults?.workflowId ?? '');
  const [kitId, setKitId] = useState<string>(profile?.defaults?.kitId ?? '');
  const [styleId, setStyleId] = useState<string>(profile?.defaults?.styleId ?? '');
  const [quickRepliesText, setQuickRepliesText] = useState((profile?.quickReplies ?? []).join('\n'));
  const [rules, setRules] = useState<Array<OfflineCustomRule & { triggersText: string }>>(
    profile?.offlineRules ? profile.offlineRules.map((r) => ({ ...r, triggersText: r.triggers.join(', ') })) : [],
  );
  const fileRef = useRef<HTMLInputElement>(null);

  const kits = useMemo(() => library.filter((s) => isKit(s) && !s.userHidden), [library]);
  const styles = useMemo(() => library.filter((s) => s.kind === 'style' && !s.userHidden), [library]);
  const imageAssets = useMemo(
    () => Object.values(assets).filter((a) => a.kind === 'image').sort((a, b) => b.createdAt - a.createdAt).slice(0, 12),
    [assets],
  );
  const providerModels = llmCatalog[customProvider] ?? [];

  const handleUploadAvatar = async (files: FileList | null) => {
    if (!files?.length) return;
    const ids = await uploadFiles(Array.from(files));
    const added = ids.find((id) => useStore.getState().assets[id]?.kind === 'image');
    if (added) {
      useStore.setState((st) => (st.assets[added] ? { assets: { ...st.assets, [added]: { ...st.assets[added], kept: true } } } : {}));
      setAvatar({ kind: 'asset', value: added });
    }
  };

  const addRule = () => {
    setRules((cur) => [...cur, { id: uid('rule'), triggers: ['/info'], triggersText: '/info', repliesEs: [''], repliesEn: [''] }]);
  };

  const updateRule = (id: string, patch: Partial<OfflineCustomRule & { triggersText: string }>) => {
    setRules((cur) => cur.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const removeRule = (id: string) => {
    setRules((cur) => cur.filter((r) => r.id !== id));
  };

  const handleSave = () => {
    const cleanRules = rules
      .map((r) => ({
        id: r.id,
        triggers: r.triggersText.split(',').map((t) => t.trim()).filter(Boolean),
        repliesEs: r.repliesEs.map((x) => x.trim()).filter(Boolean),
        repliesEn: r.repliesEn.map((x) => x.trim()).filter(Boolean),
      }))
      .filter((r) => r.triggers.length > 0 && (r.repliesEs.length > 0 || r.repliesEn.length > 0));

    const quickReplies = quickRepliesText.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 8);
    const defaults = {
      ...(skillId ? { skillId } : { skillId: undefined }),
      ...(workflowId ? { workflowId } : { workflowId: undefined }),
      ...(kitId ? { kitId } : { kitId: undefined }),
      ...(styleId ? { styleId } : { styleId: undefined }),
    };
    const hasDefaults = Object.values(defaults).some(Boolean);

    const payload = {
      name: name.trim() || (profile?.builtIn ? 'Default' : 'New profile'),
      description: description.trim() || undefined,
      instructions: instructions.trim() || undefined,
      color,
      ringStyle,
      avatar,
      chatTheme,
      modelMode,
      model: modelMode === 'custom' ? { provider: customProvider, model: customModel.trim() } : undefined,
      agentStyle,
      functions,
      defaults: hasDefaults ? defaults : undefined,
      offlineRules: cleanRules.length ? cleanRules : undefined,
      quickReplies: quickReplies.length ? quickReplies : undefined,
    };

    if (isNew) {
      const created = createChatProfile(payload);
      assignSessionProfile(sessionId, created.id);
      onSaved(created.id);
    } else {
      updateChatProfile(profile.id, payload);
      onSaved(profile.id);
    }
  };

  return (
    <div className="cp-sheet" role="region" aria-label={isNew ? 'Create chat profile' : `Edit ${profile.name}`}>
      <div className="cp-sheet-bar">
        <button type="button" className="cp-bar-btn" onClick={onCancel} aria-label="Back">
          <ChevronLeft size={16} />
          <span>Back</span>
        </button>
        <span className="cp-bar-title">{isNew ? 'New profile' : 'Edit profile'}</span>
        <button type="button" className="cp-bar-btn is-primary" onClick={handleSave}>
          Save
        </button>
      </div>

      <div className="cp-sheet-scroll">
        <div className="cp-editor-preview">
          <div className="cp-avatar-edit-wrap">
            <button
              ref={avatarPop.ref}
              type="button"
              className="cp-avatar-trigger"
              onClick={avatarPop.toggle}
              aria-label="Change profile picture"
              title="Change profile picture"
            >
              <ChatAvatar
                profile={{
                  name: name || 'New',
                  color,
                  ringStyle,
                  avatar,
                  modelMode,
                  model: modelMode === 'custom' ? { provider: customProvider, model: customModel } : undefined,
                }}
                size="xl"
              />
              <span className="cp-avatar-pencil" aria-hidden="true">
                <Pencil size={13} />
              </span>
            </button>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { void handleUploadAvatar(e.target.files); e.target.value = ''; avatarPop.close(); }} />
          </div>

          <Popover open={avatarPop.open} anchor={avatarPop.ref} onClose={avatarPop.close} width={260} label="Profile picture">
            <PopoverHeader title="Profile picture" sub="Use the active model icon, an image, or initials." />
            <div className="pick-list">
              <button type="button" className={`pick-row ${avatar.kind === 'model' ? 'is-active' : ''}`} onClick={() => { setAvatar({ kind: 'model', value: '' }); avatarPop.close(); }}>
                <Cpu size={14} />
                <span className="pick-text">
                  <span className="pick-name">Active model icon</span>
                  <span className="pick-desc">Matches the model running this chat</span>
                </span>
              </button>
              <button type="button" className={`pick-row ${avatar.kind === 'asset' ? 'is-active' : ''}`} onClick={() => fileRef.current?.click()}>
                <Upload size={14} />
                <span className="pick-text">
                  <span className="pick-name">Upload image</span>
                  <span className="pick-desc">Pick a photo or icon from disk</span>
                </span>
              </button>
              <button type="button" className={`pick-row ${avatar.kind === 'initials' ? 'is-active' : ''}`} onClick={() => { setAvatar({ kind: 'initials', value: '' }); avatarPop.close(); }}>
                <Type size={14} />
                <span className="pick-text">
                  <span className="pick-name">Initials</span>
                  <span className="pick-desc">Generated from the profile name</span>
                </span>
              </button>
            </div>
            {imageAssets.length ? (
              <div className="cp-pop-section">
                <span className="cp-pop-label">Recent images</span>
                <div className="cp-asset-pick">
                  {imageAssets.slice(0, 8).map((a) => (
                    <button key={a.id} type="button" className={`cp-asset-dot ${avatar.kind === 'asset' && avatar.value === a.id ? 'is-on' : ''}`} onClick={() => { setAvatar({ kind: 'asset', value: a.id }); avatarPop.close(); }} title="Use image">
                      <ChatAvatar profile={{ name: '', color, ringStyle: 'none', avatar: { kind: 'asset', value: a.id } }} size="xs" ring={false} />
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="cp-pop-section">
              <label className="cp-pop-emoji-field">
                <span>Custom symbol / emoji</span>
                <input
                  type="text"
                  maxLength={12}
                  value={avatar.kind === 'emoji' ? avatar.value : ''}
                  placeholder="Optional"
                  onChange={(e) => {
                    const v = e.target.value.trim();
                    setAvatar(v ? { kind: 'emoji', value: v } : { kind: 'emoji', value: '' });
                  }}
                />
              </label>
            </div>
          </Popover>
        </div>

        <section className="cp-card cp-form-card">
          <label className="cp-field">
            <span>Name</span>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Art Director, Offline Helper…" maxLength={60} />
          </label>
          <label className="cp-field">
            <span>Description</span>
            <input type="text" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short role shown under the profile name" maxLength={240} />
          </label>
          <div className="cp-field">
            <span>Outer ring</span>
            <div className="cp-chip-row">
              {([
                ['none', 'None'],
                ['solid', 'Solid'],
                ['multicolor', 'Multicolor'],
              ] as const).map(([id, label]) => (
                <button key={id} type="button" className={`cp-choice-chip ${ringStyle === id ? 'is-on' : ''}`} onClick={() => setRingStyle(id)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="cp-field">
            <span>Accent color</span>
            <div className="cp-color-row">
              {PROFILE_COLOR_PRESETS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`cp-color-swatch ${color.toLowerCase() === c.value ? 'is-on' : ''}`}
                  style={{ background: c.value }}
                  onClick={() => setColor(c.value)}
                  aria-label={c.label}
                  title={c.label}
                />
              ))}
              <input type="color" className="cp-color-input" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Custom color" />
            </div>
          </div>
          <div className="cp-field">
            <span>Chat theme</span>
            <div className="cp-chip-row">
              {CHAT_THEME_PRESETS.map((t) => (
                <button key={t.id} type="button" className={`cp-choice-chip ${chatTheme === t.id ? 'is-on' : ''}`} onClick={() => setChatTheme(t.id)} title={t.desc}>
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="cp-card cp-form-card">
          <div className="cp-section-head">Model &amp; behavior</div>
          <div className="cp-field">
            <span>Model source</span>
            <div className="cp-chip-row">
              <button type="button" className={`cp-choice-chip ${modelMode === 'composer' ? 'is-on' : ''}`} onClick={() => setModelMode('composer')}>Follow composer</button>
              <button type="button" className={`cp-choice-chip ${modelMode === 'custom' ? 'is-on' : ''}`} onClick={() => setModelMode('custom')}>Custom model</button>
              <button type="button" className={`cp-choice-chip ${modelMode === 'offline' ? 'is-on' : ''}`} onClick={() => setModelMode('offline')}>Offline / Local</button>
            </div>
          </div>

          {modelMode === 'custom' ? (
            <div className="cp-two-col">
              <label className="cp-field">
                <span>Provider</span>
                <select value={customProvider} onChange={(e) => { const next = e.target.value as LlmProviderId; setCustomProvider(next); setCustomModel(''); void loadLlmCatalog(next); }}>
                  {(['openrouter', 'nanogpt', 'atlas'] as const).map((p) => (
                    <option key={p} value={p}>{LLM_LABELS[p]}</option>
                  ))}
                </select>
              </label>
              <label className="cp-field">
                <span>Model</span>
                {providerModels.length ? (
                  <select value={customModel} onChange={(e) => setCustomModel(e.target.value)}>
                    <option value="">Select model…</option>
                    {providerModels.map((m) => (
                      <option key={m.id} value={m.id}>{m.name}</option>
                    ))}
                  </select>
                ) : (
                  <input type="text" value={customModel} onChange={(e) => setCustomModel(e.target.value)} placeholder="e.g. openai/gpt-4o-mini" />
                )}
              </label>
            </div>
          ) : null}

          <div className="cp-field">
            <span>Agent mode</span>
            <div className="cp-chip-row">
              {(['composer', 'auto', 'guided', 'direct'] as const).map((m) => (
                <button key={m} type="button" className={`cp-choice-chip ${agentStyle === m ? 'is-on' : ''}`} onClick={() => setAgentStyle(m)}>
                  {m === 'composer' ? 'Composer' : m[0].toUpperCase() + m.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <label className="cp-field">
            <span>Instructions (system persona)</span>
            <textarea
              rows={3}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Optional tone, creative rules, or domain focus for this profile…"
            />
          </label>
        </section>

        <section className="cp-card cp-form-card">
          <div className="cp-section-head">Functions &amp; capabilities</div>
          <div className="cp-toggle-list">
            {FUNCTION_META.map((f) => (
              <label key={f.key} className="cp-toggle-row">
                <span className="cp-toggle-text">
                  <strong>{f.label}</strong>
                  <span className="faint">{f.desc}</span>
                </span>
                <input
                  type="checkbox"
                  checked={functions[f.key]}
                  onChange={(e) => setFunctions((cur) => ({ ...cur, [f.key]: e.target.checked }))}
                />
              </label>
            ))}
          </div>
        </section>

        <section className="cp-card cp-form-card">
          <div className="cp-section-head">Studio presets (optional)</div>
          <div className="cp-two-col">
            <label className="cp-field">
              <span>Skill</span>
              <select value={skillId} onChange={(e) => setSkillId(e.target.value)}>
                <option value="">None (composer)</option>
                {SKILLS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className="cp-field">
              <span>Workflow</span>
              <select value={workflowId} onChange={(e) => setWorkflowId(e.target.value)}>
                <option value="">None (composer)</option>
                {WORKFLOWS.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </label>
            <label className="cp-field">
              <span>Brand Kit</span>
              <select value={kitId} onChange={(e) => setKitId(e.target.value)}>
                <option value="">None (composer)</option>
                {kits.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
              </select>
            </label>
            <label className="cp-field">
              <span>Visual Style</span>
              <select value={styleId} onChange={(e) => setStyleId(e.target.value)}>
                <option value="">None (composer)</option>
                {styles.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          </div>
        </section>

        <section className="cp-card cp-form-card">
          <div className="cp-section-head">
            <span>Offline rules &amp; quick replies</span>
            <button type="button" className="cp-inline-add" onClick={addRule}>
              <Plus size={13} /> Add rule
            </button>
          </div>
          <label className="cp-field">
            <span>Quick reply chips (one per line)</span>
            <textarea
              rows={3}
              value={quickRepliesText}
              onChange={(e) => setQuickRepliesText(e.target.value)}
              placeholder={'¿Qué puedes hacer?\nDame ideas\nHow does Designer work?'}
            />
          </label>
          {rules.map((r, idx) => (
            <div key={r.id} className="cp-rule-box">
              <div className="cp-rule-head">
                <span className="faint">Rule #{idx + 1}</span>
                <button type="button" className="cp-rule-del" onClick={() => removeRule(r.id)} aria-label="Remove rule">
                  <Trash2 size={13} />
                </button>
              </div>
              <input
                type="text"
                value={r.triggersText}
                onChange={(e) => updateRule(r.id, { triggersText: e.target.value })}
                placeholder="Triggers (comma-separated, e.g. /brief, horario, pricing)"
              />
              <textarea
                rows={2}
                value={r.repliesEs.join('\n')}
                onChange={(e) => updateRule(r.id, { repliesEs: e.target.value.split('\n') })}
                placeholder="Respuestas en Español (una variación por línea)"
              />
              <textarea
                rows={2}
                value={r.repliesEn.join('\n')}
                onChange={(e) => updateRule(r.id, { repliesEn: e.target.value.split('\n') })}
                placeholder="English replies (one variation per line)"
              />
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
