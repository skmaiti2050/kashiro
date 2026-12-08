import type { LanguageEngine } from '../languageEngine';
import { byPosition } from '../sessionTypes';
import type { Candidate } from '../types';

/** The dictionary-free Hindi engine (#1). Rule files are added to `check` task by task. */
export function createHindiEngine(): LanguageEngine {
  return {
    capabilities: {
      id: 'hi',
      proofreads: true,
      variants: [],
      hasCase: false,
      script: 'Devanagari',
      language: 'hi',
      trust: { zeroClick: true, safeKinds: 'layoutOnly', ticks: 'none' },
    },
    check: async () => {
      const found: Candidate[] = [];
      return { found: found.sort(byPosition), uncheckedParagraphs: [] };
    },
    addWords: async () => {},
  };
}
