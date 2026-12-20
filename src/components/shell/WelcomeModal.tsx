import { useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Lock, MessageSquare, Minus, Network, PenTool, Plug, Plus, Sparkles, X } from '../ui/icons';
import { TEXT_SCALES, currentTextScale, readTheme, setBase, stepTextScale, subscribePrefs, type BaseChoice } from '../../lib/theme';
import { setUi } from '../../store/store';
import { IconButton } from '../ui/primitives';
import './WelcomeModal.css';

export const WELCOME_SEEN_KEY = 'ogs:welcome-seen';
const OPEN_EVENT = 'ogs:open-welcome';

export function openWelcomeGuide(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(OPEN_EVENT));
}

function shouldShowOnBoot(): boolean {
  if (typeof window === 'undefined') return false;
  if (import.meta.env.MODE === 'test') return false;
  try {
    return localStorage.getItem(WELCOME_SEEN_KEY) !== '1';
  } catch {
    return false;
  }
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

export function WelcomeModal() {
  const [open, setOpen] = useState<boolean>(shouldShowOnBoot);
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const base = useSyncExternalStore(subscribePrefs, () => readTheme().base);
  const scale = useSyncExternalStore(subscribePrefs, currentTextScale);

  useEffect(() => {
    const onOpen = () => { setStep(0); setOpen(true); };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        markSeen();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const dismiss = () => {
    markSeen();
    setOpen(false);
  };

  const openProviders = () => {
    markSeen();
    setOpen(false);
    try { localStorage.setItem('ogs:settings-tab', JSON.stringify('providers')); } catch { /* ignore */ }
    setUi({ settingsOpen: true });
  };

  return createPortal(
    <div
      className="welcome-backdrop"
      role="presentation"
      onPointerDown={(e) => { if (e.target === e.currentTarget) dismiss(); }}
    >
      <div className="welcome-dialog" role="dialog" aria-modal="true" aria-label="Welcome to Open Gen Studio">
        <div className="welcome-head">
          <div className="welcome-brand">
            <span className="welcome-badge" aria-hidden><Sparkles size={16} /></span>
            <div>
              <h2>Open Gen Studio</h2>
              <p className="welcome-sub">Local AI creative studio · Desktop &amp; Mobile</p>
            </div>
          </div>
          <IconButton icon={X} label="Close welcome guide" size="sm" onClick={dismiss} />
        </div>

        <div className="welcome-body">
          {step === 0 && (
            <div className="welcome-step">
              <h3>Make it comfortable</h3>
              <p className="welcome-copy">Choose your look and text scale. You can change these anytime in Settings or with <kbd>Ctrl</kbd> + <kbd>+</kbd>/<kbd>−</kbd>.</p>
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
                <span className="welcome-label">Text size</span>
                <span className="welcome-scale">
                  <IconButton icon={Minus} label="Smaller text" size="sm" disabled={scale === TEXT_SCALES[0]} onClick={() => stepTextScale(-1)} />
                  <output className="num">{`${scale * 100} %`}</output>
                  <IconButton icon={Plus} label="Larger text" size="sm" disabled={scale === TEXT_SCALES[TEXT_SCALES.length - 1]} onClick={() => stepTextScale(1)} />
                </span>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="welcome-step">
              <h3>Three spaces, one session</h3>
              <p className="welcome-copy">Move seamlessly between chat, visual workflows and page design without losing context.</p>
              <div className="welcome-cards">
                <div className="welcome-card">
                  <MessageSquare size={18} aria-hidden />
                  <strong>Automated Studio</strong>
                  <span>Describe campaigns, reels, storyboards or edits; the agent plans every step with exact cost before running.</span>
                </div>
                <div className="welcome-card">
                  <Network size={18} aria-hidden />
                  <strong>Node Canvas</strong>
                  <span>Connect image, video, audio &amp; 3D models into visual pipelines, branch ideas and re-run single steps.</span>
                </div>
                <div className="welcome-card">
                  <PenTool size={18} aria-hidden />
                  <strong>Designer</strong>
                  <span>Finish work directly with multipage raster &amp; vector layers, Rich Text, FX, Outline and PDF/X-4.</span>
                </div>
              </div>
              <div className="welcome-trust">
                <Lock size={16} aria-hidden />
                <span><strong>Local-first &amp; safe:</strong> API keys stay on your computer and paid plans always wait for your approval.</span>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="welcome-step">
              <h3>Ready to create</h3>
              <p className="welcome-copy">Connect a key from OpenRouter, fal.ai, NanoGPT or Atlas Cloud — or jump right in using the built-in free demo models.</p>
              <div className="welcome-actions-grid">
                <button type="button" className="welcome-cta is-primary" onClick={openProviders}>
                  <Plug size={16} aria-hidden />
                  <span>
                    <strong>Connect a provider</strong>
                    <small>Open Settings → Providers to add your API key</small>
                  </span>
                </button>
                <button type="button" className="welcome-cta" onClick={dismiss}>
                  <Sparkles size={16} aria-hidden />
                  <span>
                    <strong>Start free with demo models</strong>
                    <small>Explore Studio, Nodes and Designer with no key needed</small>
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="welcome-foot">
          <div className="welcome-dots" aria-label={`Step ${step + 1} of 3`}>
            {[0, 1, 2].map((i) => (
              <button
                key={i}
                type="button"
                className={`welcome-dot${step === i ? ' is-on' : ''}`}
                aria-label={`Step ${i + 1}`}
                aria-current={step === i ? 'step' : undefined}
                onClick={() => setStep(i as 0 | 1 | 2)}
              />
            ))}
          </div>
          <div className="welcome-nav">
            {step === 0 ? (
              <button type="button" className="welcome-btn" onClick={dismiss}>Skip</button>
            ) : (
              <button type="button" className="welcome-btn" onClick={() => setStep((step - 1) as 0 | 1 | 2)}>
                <ArrowLeft size={14} aria-hidden /> Back
              </button>
            )}
            {step < 2 ? (
              <button type="button" className="welcome-btn is-primary" onClick={() => setStep((step + 1) as 0 | 1 | 2)}>
                Next <ArrowRight size={14} aria-hidden />
              </button>
            ) : (
              <button type="button" className="welcome-btn is-primary" onClick={dismiss}>Get started</button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
