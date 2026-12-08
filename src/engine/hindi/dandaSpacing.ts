import { overlaps } from '../sessionTypes';
import type { Candidate, Paragraph, Span } from '../types';
import { hindiCandidate, overlapsAny } from './candidate';
import { DEVANAGARI_LETTER } from './wordLists';

// "है ।": spaces between a Devanagari letter, mark or closing quote and a danda.
// Not after a digit, nor before a danda followed by a verse number ("कुरुक्षेत्रे ॥ १ ॥").
const SPACE_BEFORE_DANDA = new RegExp(String.raw`(?<!\p{Nd}[ \t]*)(?<=${DEVANAGARI_LETTER}|["”’)])[ \t]+([।॥])(?![ \t]*\p{Nd})`, 'gu');
// "है।वह": a danda glued to the next Devanagari word (a following danda is the double-danda rule's)
const NO_SPACE_AFTER_DANDA = new RegExp(String.raw`([।॥])(?=${DEVANAGARI_LETTER})`, 'gu');
// "है।।": exactly two single dandas in a row
const DOUBLE_DANDA = /(?<!।)।।(?!।)/gu;

/** Danda slips: space before it, no space after it, and two in a row. Matches touching a lock are skipped. */
export function findDandaSlips(p: Paragraph, locked: readonly Span[] | undefined): Candidate[] {
  const found: Candidate[] = [];
  // A spot gets one fix: a candidate overlapping an earlier one is dropped, so the double-danda rule goes first.
  const add = (match: RegExpMatchArray, replacements: string[], message: string) => {
    const span = { start: match.index!, end: match.index! + match[0].length };
    if (overlapsAny(span, locked) || found.some((c) => overlaps(span, c.span))) return;
    found.push(hindiCandidate(p, span, replacements, 'Punctuation', message));
  };

  for (const m of p.text.matchAll(DOUBLE_DANDA)) add(m, ['॥', '।'], 'Two । in a row: use ॥ for a verse end, or one ।.');
  for (const m of p.text.matchAll(SPACE_BEFORE_DANDA)) add(m, [m[1]], `No space before ${m[1]}.`);
  for (const m of p.text.matchAll(NO_SPACE_AFTER_DANDA)) add(m, [`${m[1]} `], `Add a space after ${m[1]}.`);
  return found;
}
