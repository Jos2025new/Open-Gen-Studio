import { create } from 'zustand';

/** Knife tool options (kept out of the saved UI state, like nodeEditMode.ts): «Cut the document» makes a straight vertical or horizontal line split the page into two documents. */
export const useKnifeMode = create<{ document: boolean }>(() => ({ document: false }));
export const setKnifeDocument = (document: boolean) => useKnifeMode.setState({ document });
