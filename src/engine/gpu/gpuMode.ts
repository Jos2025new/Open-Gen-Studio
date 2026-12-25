/* Lightweight GPU acceleration preference state shared between store settings and the compositor without circular imports. */

export type GpuModePreference = 'auto' | 'gpu' | 'cpu';

let activeGpuMode: GpuModePreference = 'auto';

export function getGpuMode(): GpuModePreference {
  return activeGpuMode;
}

export function setGpuMode(mode: GpuModePreference | undefined): void {
  activeGpuMode = mode === 'gpu' || mode === 'cpu' ? mode : 'auto';
}
