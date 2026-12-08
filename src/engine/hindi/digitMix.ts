import type { Candidate, Paragraph, Span } from '../types';
import { hindiCandidate } from './candidate';
import { clearMajority } from './majority';

// A whole number, not part of a word, decimal, thousands group, date or range. Example match: "१२"
const STANDALONE_NUMBER = /(?<![\p{L}\p{N}\p{M}.,\-\/])(?:[0-9]+|[०-९]+)(?![\p{L}\p{N}\p{M}]|[.,\/][\p{N}\p{L}])/gu;
const DEVANAGARI_DIGIT = /[०-९]/u;
const DIGIT_OFFSET = 0x0966 - 0x30; // ० minus 0

type Digits = 'Devanagari' | 'Western';

interface NumberUse {
  p: Paragraph;
  span: Span;
  text: string;
  digits: Digits;
}

// A lock the number does not fill exactly (a URL, a code) means the digits are not prose.
function isPlainProse(span: Span, locks: readonly Span[] | undefined): boolean {
  const isOutside = (lock: Span) => lock.start >= span.end || span.start >= lock.end;
  const fillsNumber = (lock: Span) => lock.start === span.start && lock.end === span.end;
  return (locks ?? []).every((lock) => isOutside(lock) || fillsNumber(lock));
}

function convert(text: string, to: Digits): string {
  return [...text].map((ch) => String.fromCodePoint(ch.codePointAt(0)! + (to === 'Devanagari' ? DIGIT_OFFSET : -DIGIT_OFFSET))).join('');
}

/** When a document clearly writes its numbers in one digit script, flag each number in the other. */
export function findDigitMix(paras: readonly Paragraph[], locked: ReadonlyMap<number, Span[]>): Candidate[] {
  const uses: NumberUse[] = [];
  for (const p of paras) {
    for (const m of p.text.matchAll(STANDALONE_NUMBER)) {
      const span = { start: m.index!, end: m.index! + m[0].length };
      if (!isPlainProse(span, locked.get(p.id))) continue;
      uses.push({ p, span, text: m[0], digits: DEVANAGARI_DIGIT.test(m[0]) ? 'Devanagari' : 'Western' });
    }
  }
  const counts = new Map<Digits, number>();
  for (const { digits } of uses) counts.set(digits, (counts.get(digits) ?? 0) + 1);
  const majority = clearMajority(counts);
  if (!majority) return [];
  const minority: Digits = majority === 'Devanagari' ? 'Western' : 'Devanagari';
  const message = `This document writes ${counts.get(majority)} numbers in ${majority} digits and ${counts.get(minority)} in ${minority} digits.`;
  return uses
    .filter(({ digits }) => digits === minority)
    .map(({ p, span, text }) => hindiCandidate(p, span, [convert(text, majority)], 'Style', message));
}
