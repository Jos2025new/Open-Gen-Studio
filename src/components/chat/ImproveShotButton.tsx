import { useEffect, useState } from 'react';
import { Sparkles } from '../ui/icons';
import { improveEstimate, improvePlan, improveSessionId, improveShot } from '../../engine/improveShot';
import type { Estimate, Generation } from '../../engine/types';
import { Popover, usePopover } from '../ui/Popover';
import { IconButton } from '../ui/primitives';
import { SpendConfirm } from '../ui/SpendConfirm';

/** «Mejorar esta toma» en un borrador de video: mismo prompt y semilla en 1080p, o el reescalador; coste confirmado con cancelación. */
export function ImproveShotButton({ g }: { g: Generation }) {
  const plan = improvePlan(g);
  const pop = usePopover();
  const [estimate, setEstimate] = useState<Estimate>({ usd: null, approximate: true });
  useEffect(() => {
    if (!pop.open || !plan) return;
    let alive = true;
    void improveEstimate(g, plan).then((e) => alive && setEstimate(e), () => alive && setEstimate({ usd: null, approximate: true, note: 'Price unavailable' }));
    return () => { alive = false; };
  }, [pop.open, g.id, plan?.mode]);
  if (!plan) return null;
  return (
    <>
      <IconButton ref={pop.ref} icon={Sparkles} label="Improve this shot" size="sm" active={pop.open} onClick={pop.toggle} />
      <Popover open={pop.open} anchor={pop.ref} onClose={pop.close} width={300} label="Improve this shot">
        <SpendConfirm
          title="Improve this shot"
          lines={[plan.mode === 'rerender' ? `Same prompt and seed at ${plan.resolution}.` : 'This model does not reach 1080p: the clip runs through the video upscaler.']}
          estimate={estimate}
          confirmLabel="Improve"
          onConfirm={(pass) => { pop.close(); return pass ? improveShot(g.id, pass) : improveShot(g.id); }}
          onCancel={pop.close}
          sessionId={improveSessionId(g, plan)}
          resolveSessionId={() => improveSessionId(g, plan, true)}
        />
      </Popover>
    </>
  );
}
