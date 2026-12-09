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

// "गया |": a pipe (with the spaces before it) after a Devanagari letter, then a line end, or a space or nothing and a Devanagari letter
const PIPE_AS_DANDA = new RegExp(String.raw`(?<=${DEVANAGARI_LETTER})[ \t]*\|(?=[ \t]*(?:\r?\n|$)|[ \t]*${DEVANAGARI_LETTER})`, 'gu');
// "--- | ---", "|:---|---:|", ":-: | ---": a Markdown table delimiter row (dash runs with optional colons, split by pipes; each whitespace run follows a pipe or a dash so none can overlap)
const TABLE_DELIMITER_ROW = /^(?=[^\n]*\|)[ \t]*(?:\|[ \t]*)?:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*(?:\|[ \t]*)?$/mu;
const STARTS_WITH_LETTER = new RegExp(`^${DEVANAGARI_LETTER}`, 'u');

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
  // A table's rows are not sentences. Rows split into separate paragraphs are a known limit: that needs document-level context.
  const inTable = TABLE_DELIMITER_ROW.test(p.text);
  for (const m of inTable ? [] : p.text.matchAll(PIPE_AS_DANDA)) {
    if (pipesOnLineOf(p.text, m.index!) !== 1) continue; // a menu, a choice list or a table row, not a sentence end
    const glued = STARTS_WITH_LETTER.test(p.text.slice(m.index! + m[0].length, m.index! + m[0].length + 1));
    add(m, [glued ? '। ' : '।'], 'Use । for a sentence end, not |.');
  }
  return found;
}

function pipesOnLineOf(text: string, index: number): number {
  const start = text.lastIndexOf('\n', index) + 1;
  const newline = text.indexOf('\n', index);
  const line = text.slice(start, newline === -1 ? text.length : newline);
  return line.split('|').length - 1;
}
