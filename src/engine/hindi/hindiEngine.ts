import type { LanguageEngine } from '../languageEngine';
import { byPosition } from '../sessionTypes';
import type { Candidate } from '../types';
import { findDandaSlips } from './dandaSpacing';
import { findDoubledWords } from './doubledWords';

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
    check: async (paras, _opts, shared) => {
      const found: Candidate[] = [];
      for (const p of paras) {
        const locked = shared.locked.get(p.id);
        found.push(...findDandaSlips(p, locked), ...findDoubledWords(p, locked));
      }
      return { found: found.sort(byPosition), uncheckedParagraphs: [] };
    },
    addWords: async () => {},
  };
}
