import type { Candidate, Paragraph, Span } from '../types';
import { clearMajority, countBy } from './majority';
import { hindiCandidate, overlapsAny } from './candidate';
import { DEVANAGARI_LETTER, HINDI_ABBREVIATIONS } from './wordLists';

// A danda or full stop right after Devanagari and before a space, Devanagari or the end. Example match: "है।"
const SENTENCE_END_MARK = new RegExp(String.raw`(?<=${DEVANAGARI_LETTER})[।.](?=\s|${DEVANAGARI_LETTER}|$)`, 'gu');
// The Devanagari word that ends a string. Example match: "डॉ"
const TRAILING_WORD = new RegExp(String.raw`(?:${DEVANAGARI_LETTER})+$`, 'u');

interface EndMark {
  p: Paragraph;
  span: Span;
  mark: string;
}

// Longer than any abbreviation, so a short look back is enough.
const ABBREVIATION_LOOKBACK = 12;

function followsAbbreviation(text: string, dot: number): boolean {
  const word = TRAILING_WORD.exec(text.slice(Math.max(0, dot - ABBREVIATION_LOOKBACK), dot))?.[0].normalize('NFC');
  return word !== undefined && HINDI_ABBREVIATIONS.has(word);
}

function collectEndMarks(paras: readonly Paragraph[], locked: ReadonlyMap<number, Span[]>): EndMark[] {
  const marks: EndMark[] = [];
  for (const p of paras) {
    for (const m of p.text.matchAll(SENTENCE_END_MARK)) {
      const start = m.index!;
      const span = { start, end: start + 1 };
      if (overlapsAny(span, locked.get(p.id))) continue;
      if (m[0] === '.' && followsAbbreviation(p.text, start)) continue;
      marks.push({ p, span, mark: m[0] });
    }
  }
  return marks;
}

/** When a document clearly ends its sentences one way (। or .), flag each sentence that ends the other way. */
export function findSentenceEndMix(paras: readonly Paragraph[], locked: ReadonlyMap<number, Span[]>): Candidate[] {
  const marks = collectEndMarks(paras, locked);
  const counts = countBy(marks.map(({ mark }) => mark));
  const majority = clearMajority(counts);
  if (!majority) return [];
  const minority = majority === '।' ? '.' : '।';
  const message = `This document ends ${counts.get(majority)} sentences with ${majority} and ${counts.get(minority)} with ${minority}.`;
  return marks
    .filter(({ mark }) => mark === minority)
    .map(({ p, span }) => hindiCandidate(p, span, [majority], 'Style', message));
}
