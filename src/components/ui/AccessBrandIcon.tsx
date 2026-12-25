import geminiLogo from '../../assets/brands/gemini-color.svg?url';
import openaiLogo from '../../assets/brands/openai.svg?url';

export type AccessBrandId = 'openrouter' | 'antigravity' | 'codex' | 'claude' | 'nvidia' | 'local';

/** Crisp brand icon badge for Models & Access cards (no external network requests). */
export function AccessBrandIcon({ id }: { id: AccessBrandId }) {
  if (id === 'antigravity') {
    return (
      <span className="acc-brand is-antigravity" aria-hidden="true">
        <img src={geminiLogo} alt="" draggable={false} />
      </span>
    );
  }
  if (id === 'codex') {
    return (
      <span className="acc-brand is-codex" aria-hidden="true">
        <img src={openaiLogo} alt="" draggable={false} />
      </span>
    );
  }
  if (id === 'openrouter') {
    return (
      <span className="acc-brand is-openrouter" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 12h6l4-6h6" />
          <path d="M17 3l3 3-3 3" />
          <path d="M10 12l4 6h6" />
          <path d="M17 15l3 3-3 3" />
        </svg>
      </span>
    );
  }
  if (id === 'claude') {
    return (
      <span className="acc-brand is-claude" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4" />
        </svg>
      </span>
    );
  }
  if (id === 'nvidia') {
    return (
      <span className="acc-brand is-nvidia" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z" />
          <circle cx="12" cy="12" r="2.5" />
        </svg>
      </span>
    );
  }
  return (
    <span className="acc-brand is-local" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="4" width="18" height="12" rx="2" />
        <path d="M2 20h20" />
      </svg>
    </span>
  );
}
