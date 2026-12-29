import { create } from 'zustand';
import {
  createDefaultFontProject,
  DEFAULT_FONT_PARAMS,
  type FontParams,
  type FontProject,
  type GlyphDef,
} from '../../engine/design/fonts/glyphModel';

interface TypeStudioState {
  project: FontProject;
  specimen: string;
  customChars: string[];
  setProject: (next: FontProject | ((prev: FontProject) => FontProject)) => void;
  patchParams: <K extends keyof FontParams>(k: K, v: FontParams[K]) => void;
  resetAxes: () => void;
  setSpecimen: (text: string) => void;
  setCustomChars: (chars: string[]) => void;
  updateGlyph: (next: GlyphDef) => void;
  resetGlyph: (ch: string) => void;
  resetAll: () => void;
}

/** Shared parametric font studio state between the docked Type & Fonts panel and the full Glyph Studio modal. */
export const useTypeStudioStore = create<TypeStudioState>((set) => ({
  project: createDefaultFontProject('Parametric Sans'),
  specimen: 'Open Gen Studio 0123',
  customChars: [],
  setProject: (next) =>
    set((s) => ({ project: typeof next === 'function' ? next(s.project) : next })),
  patchParams: (k, v) =>
    set((s) => ({ project: { ...s.project, params: { ...s.project.params, [k]: v } } })),
  resetAxes: () =>
    set((s) => ({ project: { ...s.project, params: { ...DEFAULT_FONT_PARAMS } } })),
  setSpecimen: (specimen) => set({ specimen }),
  setCustomChars: (customChars) => set({ customChars }),
  updateGlyph: (next) =>
    set((s) => ({
      project: { ...s.project, glyphs: { ...s.project.glyphs, [next.char]: next } },
      customChars: s.customChars.includes(next.char) ? s.customChars : [...s.customChars, next.char],
    })),
  resetGlyph: (ch) =>
    set((s) => {
      const fresh = createDefaultFontProject(s.project.familyName).glyphs[ch];
      if (!fresh) return s;
      return {
        project: { ...s.project, glyphs: { ...s.project.glyphs, [ch]: fresh } },
        customChars: s.customChars.filter((c) => c !== ch),
      };
    }),
  resetAll: () =>
    set({
      project: createDefaultFontProject('Parametric Sans'),
      specimen: 'Open Gen Studio 0123',
      customChars: [],
    }),
}));
