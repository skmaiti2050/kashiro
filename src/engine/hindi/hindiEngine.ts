import type { LanguageEngine } from '../languageEngine';
import { byPosition } from '../sessionTypes';
import type { Candidate } from '../types';
import { findDandaSlips } from './dandaSpacing';
import { findDoubledWords } from './doubledWords';
import { findDigitMix } from './digitMix';
import { findSentenceEndMix } from './sentenceEnds';
import { findVariantMix } from './variantMix';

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
      found.push(...findSentenceEndMix(paras, shared.locked));
      found.push(...findVariantMix(paras, shared.locked), ...findDigitMix(paras, shared.locked));
      return { found: dropOverlaps(found).sort(byPosition), uncheckedParagraphs: [] };
    },
    addWords: async () => {},
  };
}

/** Keeps the first candidate of any overlapping pair (input order is rule priority), so one spot never has two fixes. */
function dropOverlaps(candidates: Candidate[]): Candidate[] {
  const kept: Candidate[] = [];
  for (const c of candidates) {
    const clash = kept.some((k) => k.paraId === c.paraId && c.span.start < k.span.end && k.span.start < c.span.end);
    if (!clash) kept.push(c);
  }
  return kept;
}
