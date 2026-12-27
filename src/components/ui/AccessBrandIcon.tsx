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

/** Official Model Context Protocol geometric mark (local inline SVG, zero network). */
export function McpMark({ size = 14 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 13.5 11 6a3.5 3.5 0 0 1 5 5l-5.5 5.5" />
      <path d="M7.5 17.5 15 10a3.5 3.5 0 0 1 5 5l-4.5 4.5" />
      <path d="M12.5 19.5 15 17" />
    </svg>
  );
}

const MCP_MONOGRAM_COLORS = ['#38bdf8', '#10b981', '#a78bfa', '#f59e0b', '#fb7185', '#2dd4bf'];

function mcpMonogram(name: string): { letters: string; color: string } {
  const clean = name.trim().replace(/[^a-zA-Z0-9\s-]/g, '');
  const parts = clean.split(/[\s-]+/).filter(Boolean);
  let letters = '';
  if (parts.length >= 2) {
    letters = (parts[0][0] + parts[1][0]).toUpperCase();
  } else if (clean.length >= 2) {
    const numMatch = clean.match(/^([a-zA-Z]).*?(\d)$/);
    letters = numMatch ? (numMatch[1] + numMatch[2]).toUpperCase() : clean.slice(0, 2).toUpperCase();
  } else {
    letters = (clean[0] || 'M').toUpperCase();
  }
  let hash = 0;
  for (let i = 0; i < clean.length; i++) hash = (hash * 31 + clean.charCodeAt(i)) | 0;
  const color = MCP_MONOGRAM_COLORS[Math.abs(hash) % MCP_MONOGRAM_COLORS.length];
  return { letters, color };
}

/** Built-in local brand badge for known MCP servers + crisp monogram fallback (zero external fetches). */
export function McpServerIcon({ name, target = '' }: { name: string; target?: string }) {
  const hay = `${name} ${target}`.toLowerCase();
  if (hay.includes('context7')) {
    return (
      <span className="acc-brand acc-mcp-badge" style={{ color: '#10b981' }} aria-hidden="true">
        <span className="acc-mcp-mono">C7</span>
      </span>
    );
  }
  if (hay.includes('github')) {
    return (
      <span className="acc-brand acc-mcp-badge" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor">
          <path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.89 1.53 2.34 1.09 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02a9.56 9.56 0 0 1 5 0c1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.69-4.57 4.93.36.31.68.92.68 1.85v2.75c0 .27.18.58.69.48A10 10 0 0 0 12 2z" />
        </svg>
      </span>
    );
  }
  if (hay.includes('supabase')) {
    return (
      <span className="acc-brand acc-mcp-badge" style={{ color: '#3ecf8e' }} aria-hidden="true">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" />
        </svg>
      </span>
    );
  }
  if (hay.includes('postgres') || hay.includes('sqlite') || hay.includes('mysql') || hay.includes('database')) {
    return (
      <span className="acc-brand acc-mcp-badge" style={{ color: '#60a5fa' }} aria-hidden="true">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9">
          <ellipse cx="12" cy="6" rx="7" ry="3" />
          <path d="M5 6v12c0 1.66 3.13 3 7 3s7-1.34 7-3V6" />
          <path d="M5 12c0 1.66 3.13 3 7 3s7-1.34 7-3" />
        </svg>
      </span>
    );
  }
  if (hay.includes('filesystem') || hay.includes('files')) {
    return (
      <span className="acc-brand acc-mcp-badge" style={{ color: '#fbbf24' }} aria-hidden="true">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
        </svg>
      </span>
    );
  }
  if (hay.includes('playwright') || hay.includes('puppeteer') || hay.includes('browser') || hay.includes('chrome') || hay.includes('fetch')) {
    return (
      <span className="acc-brand acc-mcp-badge" style={{ color: '#38bdf8' }} aria-hidden="true">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9">
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
        </svg>
      </span>
    );
  }
  const { letters, color } = mcpMonogram(name);
  return (
    <span className="acc-brand acc-mcp-badge" style={{ color }} aria-hidden="true">
      <span className="acc-mcp-mono">{letters}</span>
    </span>
  );
}
