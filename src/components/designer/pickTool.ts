import type { Layer } from '../../engine/types';
import { toolBlockReason, type DesignTool } from '../../engine/design/rules';
import { setUi, toast } from '../../store/store';

/** Switch Designer tool only if the active layer allows it; otherwise show the block reason and return false. */
export function pickTool(tool: DesignTool, active: Layer | null | undefined): boolean {
  const reason = toolBlockReason(tool, active ?? null);
  if (reason) {
    toast(reason, 'info');
    return false;
  }
  setUi({ tool });
  return true;
}
