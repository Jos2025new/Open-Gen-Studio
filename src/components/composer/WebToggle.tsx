import { Globe, Info } from '../ui/icons';
import { WEB_TOGGLE_HINT, setWebResearch } from '../../engine/webResearch';
import { useStore } from '../../store/store';

export function WebToggle() {
  const enabled = useStore((s) => Boolean(s.composer.webResearch));
  return (
    <button
      type="button"
      className={`media-capsule-btn web-toggle-btn${enabled ? ' is-active' : ''}`}
      aria-pressed={enabled}
      aria-label="Web"
      data-tip={WEB_TOGGLE_HINT}
      onClick={() => setWebResearch(!enabled)}
    >
      <Globe size={14} aria-hidden />
      <span>Web</span>
    </button>
  );
}

export function WebResearchHint() {
  const enabled = useStore((s) => Boolean(s.composer.webResearch));
  if (!enabled) return null;
  return (
    <div className="web-research-hint" role="note">
      <Info size={12} aria-hidden />
      <span>{WEB_TOGGLE_HINT}</span>
    </div>
  );
}
