import { z } from 'zod';
import { defineCommand } from './commands/types';
import { trimAudioAssetToWav } from '../lib/audioTrim';
import { useStore } from '../store/store';

export const commands = [
  defineCommand({
    id: 'studio.audio.trim_wav',
    title: 'Trim audio to WAV',
    description:
      'Trims a local audio asset to [startSec, endSec] with optional volume (%) and fade (s), saving a new local WAV asset ($0) without overwriting the original.',
    args: z
      .object({
        assetId: z.string().min(1),
        startSec: z.number().min(0),
        endSec: z.number().positive(),
        volumePct: z.number().min(0).max(200).optional(),
        fadeSec: z.number().min(0).optional(),
      })
      .strict(),
    effect: 'write',
    available: (_ctx, args) => {
      if (!args?.assetId) return true;
      const asset = useStore.getState().assets[args.assetId];
      if (!asset || asset.kind !== 'audio') return `No audio asset "${args.assetId}".`;
      if (typeof args.startSec === 'number' && typeof args.endSec === 'number' && args.endSec <= args.startSec) {
        return 'endSec must be greater than startSec.';
      }
      return true;
    },
    run: (_ctx, args) => trimAudioAssetToWav(args),
  }),
];
