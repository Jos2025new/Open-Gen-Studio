import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Check, DesignerIcon, Image as ImageIcon, Lock, MessageSquare, Minus, Network, Plug, Plus, SquarePlus, X } from '../ui/icons';
import { ACCENT_CHOICES, TEXT_SCALES, currentTextScale, readTheme, setAccent, setBase, stepTextScale, subscribePrefs, type AccentChoice, type BaseChoice } from '../../lib/theme';
import { setSettings, setUi } from '../../store/store';
import { setStudioHub } from '../../lib/studioHub';
import { AccessBadge } from '../ui/AccessBadge';
import { IconButton } from '../ui/primitives';
import { useDialogFocus } from '../ui/useDialogFocus';
import { SPACES, newCanvas, newDesign, openSpace } from './navModel';
import './WelcomeModal.css';

export const WELCOME_SEEN_KEY = 'ogs:welcome-seen';
const WELCOME_ALWAYS_KEY = 'ogs:welcome-always';
const OPEN_EVENT = 'ogs:open-welcome';

type WelcomeTab = 'setup' | 'overview' | 'start';
const TABS: Array<{ id: WelcomeTab; label: string }> = [
  { id: 'setup', label: 'Quick setup' },
  { id: 'overview', label: 'How it works' },
  { id: 'start', label: 'Start creating' },
];

export function openWelcomeGuide(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(OPEN_EVENT));
}

function readAlwaysShow(): boolean {
  try { return localStorage.getItem(WELCOME_ALWAYS_KEY) !== '0'; } catch { return true; }
}

function isFirstBoot(): boolean {
  try { return localStorage.getItem(WELCOME_SEEN_KEY) !== '1'; } catch { return true; }
}

function shouldShowOnBoot(): boolean {
  if (typeof window === 'undefined') return false;
  if (import.meta.env.MODE === 'test') return false;
  return readAlwaysShow() || isFirstBoot();
}

function markSeen(): void {
  try { localStorage.setItem(WELCOME_SEEN_KEY, '1'); } catch { /* ignore */ }
}

const QUICK_BASES: Array<{ value: BaseChoice; label: string }> = [
  { value: 'sistema', label: 'System' },
  { value: 'atlas', label: 'Atlas' },
  { value: 'claro', label: 'Light' },
  { value: 'blanco', label: 'White' },
];

const ACCENT_LABELS: Record<AccentChoice, string> = {
  lima: 'Default (lime)',
  azul: 'Blue',
  violeta: 'Violet',
  rosa: 'Pink',
  agua: 'Aqua',
  aurora: 'Aurora',
};

export function WelcomeModal() {
  const [open, setOpen] = useState<boolean>(shouldShowOnBoot);
  const [tab, setTab] = useState<WelcomeTab>(() => (isFirstBoot() ? 'setup' : 'start'));
  const [alwaysShow, setAlwaysShow] = useState<boolean>(readAlwaysShow);
  const dialogRef = useRef<HTMLDivElement>(null);
  const base = useSyncExternalStore(subscribePrefs, () => readTheme().base);
  const accent = useSyncExternalStore(subscribePrefs, () => readTheme().accent);
  const scale = useSyncExternalStore(subscribePrefs, currentTextScale);

  useDialogFocus(open, dialogRef);

  useEffect(() => {
    const onOpen = () => { setTab('setup'); setOpen(true); };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('.popover, .cmd-palette, .settings-modal')) return;
      e.preventDefault();
      markSeen();
      setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const dismiss = () => {
    markSeen();
    setOpen(false);
  };

  const toggleAlways = (checked: boolean) => {
    setAlwaysShow(checked);
    try {
      localStorage.setItem(WELCOME_ALWAYS_KEY, checked ? '1' : '0');
    } catch { /* ignore */ }
  };

  const goChat = () => {
    dismiss();
    setStudioHub(false);
    openSpace(SPACES[0]);
  };

  const goNodes = () => {
    dismiss();
    setStudioHub(false);
    newCanvas();
  };

  const goDesigner = () => {
    dismiss();
    setStudioHub(false);
    newDesign();
  };

  const goCreate = () => {
    dismiss();
    setStudioHub(false);
    setUi({ workspace: 'chat', home: false, space: 'create', omni: false, panel: null });
  };

  const openProviders = () => {
    dismiss();
    try { localStorage.setItem('ogs:settings-tab', JSON.stringify('providers')); } catch { /* ignore */ }
    setUi({ settingsOpen: true });
  };

  const startFree = () => {
    setSettings({ openrouterFreeOnly: true });
    openProviders();
  };

  const tabIndex = TABS.findIndex((t) => t.id === tab);

  return createPortal(
    <div
      className="welcome-backdrop"
      role="presentation"
      onPointerDown={(e) => { if (e.target === e.currentTarget) dismiss(); }}
    >
      <div ref={dialogRef} tabIndex={-1} className="welcome-dialog" role="dialog" aria-modal="true" aria-label="Welcome to Open Gen Studio">
        <div className="welcome-head">
          <div className="welcome-brand">
            <span className="welcome-badge" aria-hidden><SquarePlus size={16} /></span>
            <div>
              <h2>Open Gen Studio <span className="welcome-ver">v0.6</span></h2>
              <p className="welcome-sub">Local-first AI creative studio · Chat, Nodes &amp; Designer</p>
            </div>
          </div>
          <IconButton icon={X} label="Close welcome guide" size="sm" onClick={dismiss} />
        </div>

        <nav className="welcome-tabs" role="tablist" aria-label="Welcome sections">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`welcome-tab${tab === t.id ? ' is-on' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>

        <div className="welcome-body" role="tabpanel">
          {tab === 'setup' && (
            <div className="welcome-step">
              <div className="welcome-ai-paths">
                <h3>How do you want to use AI?</h3>
                <div className="welcome-ai-grid">
                  <button type="button" className="welcome-ai-card" onClick={startFree}>
                    <span className="welcome-ai-badges"><AccessBadge kind="free" /></span>
                    <strong>Start free</strong>
                    <span>OpenRouter <code>:free</code> / NVIDIA NIM free credits</span>
                  </button>
                  <button type="button" className="welcome-ai-card" onClick={openProviders}>
                    <span className="welcome-ai-badges"><AccessBadge kind="local" /></span>
                    <strong>Local or free router</strong>
                    <span>FreeLLMAPI, OmniRoute, Ollama, LM Studio</span>
                  </button>
                  <button type="button" className="welcome-ai-card" onClick={openProviders}>
                    <span className="welcome-ai-badges">
                      <AccessBadge kind="subscription" />
                      <AccessBadge kind="api" />
                    </span>
                    <strong>Accounts on this computer / API</strong>
                    <span>Existing API keys or upcoming host accounts</span>
                  </button>
                </div>
              </div>

              <h3>Make it comfortable</h3>
              <p className="welcome-copy">Pick your theme and text size. Adjust anytime in Settings or with <kbd>Ctrl</kbd> + <kbd>+</kbd>/<kbd>−</kbd>.</p>
              <div className="welcome-field">
                <span className="welcome-label">Theme</span>
                <div className="welcome-themes" role="radiogroup" aria-label="Theme">
                  {QUICK_BASES.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={base === opt.value}
                      className={`welcome-chip${base === opt.value ? ' is-on' : ''}`}
                      onClick={() => setBase(opt.value)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="welcome-field">
                <span className="welcome-label">Highlight colour</span>
                <div className="accent-swatches welcome-swatches" role="group" aria-label="Highlight colour">
                  {ACCENT_CHOICES.map((choice) => (
                    <button
                      key={choice}
                      type="button"
                      data-accent={choice}
                      aria-pressed={accent === choice}
                      aria-label={ACCENT_LABELS[choice]}
                      title={ACCENT_LABELS[choice]}
                      className={`accent-swatch ${accent === choice ? 'is-on' : ''}`}
                      onClick={() => setAccent(choice)}
                    >
                      {accent === choice ? <Check size={12} strokeWidth={3} /> : null}
                    </button>
                  ))}
                </div>
              </div>
              <div className="welcome-field">
                <span className="welcome-label">Text size</span>
                <span className="welcome-scale">
                  <IconButton icon={Minus} label="Smaller text" size="sm" disabled={scale === TEXT_SCALES[0]} onClick={() => stepTextScale(-1)} />
                  <output className="num">{`${scale * 100} %`}</output>
                  <IconButton icon={Plus} label="Larger text" size="sm" disabled={scale === TEXT_SCALES[TEXT_SCALES.length - 1]} onClick={() => stepTextScale(1)} />
                </span>
              </div>
            </div>
          )}

          {tab === 'overview' && (
            <div className="welcome-step">
              <h3>Everything in one session</h3>
              <ul className="welcome-bullets">
                <li>
                  <MessageSquare size={16} aria-hidden />
                  <span><strong>Automated Studio (Chat):</strong> describe campaigns, reels, storyboards or edits — the agent builds a plan with exact cost before running.</span>
                </li>
                <li>
                  <Network size={16} aria-hidden />
                  <span><strong>Visual Node Canvas:</strong> connect image, video, audio &amp; 3D models into repeatable pipelines, branch variations and re-run single steps.</span>
                </li>
                <li>
                  <DesignerIcon size={16} aria-hidden />
                  <span><strong>Multipage Designer:</strong> retouch photos, paint, edit vectors and Rich Text, apply non-destructive FX and export interactive PDF or PDF/X-4.</span>
                </li>
              </ul>
              <div className="welcome-trust">
                <Lock size={15} aria-hidden />
                <span><strong>Local-first &amp; BYOK:</strong> your files and API keys stay on your computer, and paid steps always wait for your approval.</span>
              </div>
            </div>
          )}

          {tab === 'start' && (
            <div className="welcome-step">
              <h3>Where would you like to start?</h3>
              <div className="welcome-launch-grid">
                <button type="button" className="welcome-launch" onClick={goChat}>
                  <MessageSquare size={18} aria-hidden />
                  <strong>Create in Chat</strong>
                  <span>Plan &amp; generate with the AI agent</span>
                </button>
                <button type="button" className="welcome-launch" onClick={goNodes}>
                  <Network size={18} aria-hidden />
                  <strong>Open Node Canvas</strong>
                  <span>Wire multi-model visual workflows</span>
                </button>
                <button type="button" className="welcome-launch" onClick={goDesigner}>
                  <DesignerIcon size={18} aria-hidden />
                  <strong>Design or Edit Photos</strong>
                  <span>Layers, vectors, Rich Text &amp; FX</span>
                </button>
                <button type="button" className="welcome-launch" onClick={goCreate}>
                  <ImageIcon size={18} aria-hidden />
                  <strong>Quick Generate</strong>
                  <span>Image, video, audio &amp; 3D tools</span>
                </button>
              </div>
              <button type="button" className="welcome-key-bar" onClick={openProviders}>
                <Plug size={15} aria-hidden />
                <span><strong>Models &amp; Access:</strong> Connect free tiers, API keys, or local gateways</span>
                <ArrowRight size={14} aria-hidden />
              </button>
            </div>
          )}
        </div>

        <div className="welcome-foot">
          <label className="welcome-always">
            <input type="checkbox" checked={alwaysShow} onChange={(e) => toggleAlways(e.target.checked)} />
            <span>Show on startup</span>
          </label>
          <div className="welcome-nav">
            {tabIndex < TABS.length - 1 ? (
              <button type="button" className="welcome-skip" onClick={dismiss}>Skip</button>
            ) : null}
            {tabIndex > 0 ? (
              <button type="button" className="welcome-btn" onClick={() => setTab(TABS[tabIndex - 1].id)}>
                <ArrowLeft size={14} aria-hidden /> Back
              </button>
            ) : null}
            {tabIndex < TABS.length - 1 ? (
              <button type="button" className="welcome-btn is-primary" onClick={() => setTab(TABS[tabIndex + 1].id)}>
                Next <ArrowRight size={14} aria-hidden />
              </button>
            ) : (
              <button type="button" className="welcome-btn is-primary" onClick={dismiss}>Done</button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
