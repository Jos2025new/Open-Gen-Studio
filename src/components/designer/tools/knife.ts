import { Knife, KnifeSettings } from '../Knife';
import type { ToolDescriptor } from './types';

export const knife = {
  overlay: Knife,
  settings: KnifeSettings,
} satisfies ToolDescriptor;
