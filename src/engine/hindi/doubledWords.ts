import type { Candidate, Paragraph, Span } from '../types';
import { hindiCandidate, overlapsAny } from './candidate';
import { DEVANAGARI_WORD, NEVER_DOUBLED } from './wordLists';

// "  ": the only gap that counts as "in a row"; a line break between two words is not a slip
const SAME_LINE_GAP = /^[ \t]+$/;

interface Run {
  word: string; // NFC form, for comparing
  first: string; // the first word as written, used as the replacement
  start: number;
  end: number;
  count: number;
}

/** A function word written twice or more in a row ("में में"): one candidate per run. Runs touching a lock are skipped. */
export function findDoubledWords(p: Paragraph, locked: readonly Span[] | undefined): Candidate[] {
  const found: Candidate[] = [];
  const closeRun = (run: Run | undefined) => {
    if (!run || run.count < 2) return;
    const span = { start: run.start, end: run.end };
    if (overlapsAny(span, locked)) return;
    const message = run.count === 2 ? `“${run.word}” twice in a row.` : `“${run.word}” repeated ${run.count} times in a row.`;
    found.push(hindiCandidate(p, span, [run.first], 'Repetition', message));
  };

  let run: Run | undefined;
  for (const m of p.text.matchAll(DEVANAGARI_WORD)) {
    const start = m.index!;
    const end = start + m[0].length;
    const word = m[0].normalize('NFC');
    if (run && run.word === word && SAME_LINE_GAP.test(p.text.slice(run.end, start))) {
      run.end = end;
      run.count++;
      continue;
    }
    closeRun(run);
    run = NEVER_DOUBLED.has(word) ? { word, first: m[0], start, end, count: 1 } : undefined;
  }
  closeRun(run);
  return found;
}
