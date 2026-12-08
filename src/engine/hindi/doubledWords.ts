import type { Candidate, Paragraph, Span } from '../types';
import { hindiCandidate, overlapsAny } from './candidate';
import { DEVANAGARI_WORD, NEVER_DOUBLED } from './wordLists';

// "  ": the only gap that counts as "in a row"; a line break between two words is not a slip
const SAME_LINE_GAP = /^[ \t]+$/;

/** A function word written twice in a row ("में में"). Pairs touching a lock are skipped. */
export function findDoubledWords(p: Paragraph, locked: readonly Span[] | undefined): Candidate[] {
  const found: Candidate[] = [];
  let previous: { word: string; start: number; end: number } | undefined;
  for (const m of p.text.matchAll(DEVANAGARI_WORD)) {
    const start = m.index!;
    const word = m[0].normalize('NFC');
    const end = start + m[0].length;
    const isRepeat =
      previous && previous.word === word && NEVER_DOUBLED.has(word) && SAME_LINE_GAP.test(p.text.slice(previous.end, start));
    if (isRepeat) {
      const span = { start: previous!.start, end };
      if (!overlapsAny(span, locked)) {
        found.push(hindiCandidate(p, span, [m[0]], 'Repetition', `“${word}” twice in a row.`));
      }
    }
    previous = { word, start, end };
  }
  return found;
}
