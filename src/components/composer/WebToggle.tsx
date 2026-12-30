import { Globe } from '../ui/icons';
import { WEB_TOGGLE_HINT, setWebResearch } from '../../engine/webResearch';
import { useStore } from '../../store/store';

export function WebToggle() {
  const enabled = useStore((s) => Boolean(s.composer.webResearch));
  return (
    <button
      type="button"
      className={`media-capsule-btn web-toggle-btn${enabled ? ' is-active' : ''}`}
      aria-pressed={enabled}
      aria-label="Web search"
      aria-description={WEB_TOGGLE_HINT}
      data-tip={WEB_TOGGLE_HINT}
      onClick={() => setWebResearch(!enabled)}
    >
      <Globe size={15} aria-hidden />
    </button>
  );
}
