import type { Candidate, Paragraph, Span } from '../types';
import { hindiCandidate, overlapsAny } from './candidate';
import { clearMajority } from './majority';
import { variantKey } from './variants';
import { DIFFERENT_WORDS } from './wordLists';

// A Devanagari word without digits (they are letters to Unicode, not words). Example match: "हिन्दी"
const LETTER_WORD = /(?:(?![०-९])[\p{sc=Deva}\p{M}])+/gu;

interface Occurrence {
  p: Paragraph;
  span: Span;
  spelling: string;
}

function collectWords(paras: readonly Paragraph[], locked: ReadonlyMap<number, Span[]>): Map<string, Occurrence[]> {
  const groups = new Map<string, Occurrence[]>();
  for (const p of paras) {
    for (const m of p.text.matchAll(LETTER_WORD)) {
      const span = { start: m.index!, end: m.index! + m[0].length };
      const spelling = m[0].normalize('NFC');
      if (DIFFERENT_WORDS.has(spelling) || overlapsAny(span, locked.get(p.id))) continue;
      const key = variantKey(spelling);
      groups.set(key, [...(groups.get(key) ?? []), { p, span, spelling }]);
    }
  }
  return groups;
}

const timesPhrase = (n: number) => `${n} ${n === 1 ? 'time' : 'times'}`;

/** When a document clearly spells a word one way, flag each use of another spelling of it. */
export function findVariantMix(paras: readonly Paragraph[], locked: ReadonlyMap<number, Span[]>): Candidate[] {
  const found: Candidate[] = [];
  for (const occurrences of collectWords(paras, locked).values()) {
    const counts = new Map<string, number>();
    for (const { spelling } of occurrences) counts.set(spelling, (counts.get(spelling) ?? 0) + 1);
    const majority = clearMajority(counts);
    if (!majority) continue;
    for (const { p, span, spelling } of occurrences) {
      if (spelling === majority) continue;
      const message = `This document spells it “${majority}” ${timesPhrase(counts.get(majority)!)} and “${spelling}” ${timesPhrase(counts.get(spelling)!)}. Use “${majority}” if this is the same word.`;
      found.push(hindiCandidate(p, span, [majority], 'Variant', message));
    }
  }
  return found;
}
