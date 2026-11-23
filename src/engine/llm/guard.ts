import { findLockedSpans } from '../factLock';
import { sentenceSpans } from '../sentences';
import { wordsOf } from '../words';
import { guardWordsFor } from './guardWords';
import { switchesVariant } from './spellingVariants';

export type GuardReason =
  | 'not one sentence'
  | 'fact changed'
  | 'variant changed'
  | 'too long'
  | 'negation changed'
  | 'hedge added'
  | 'meaning drift';
export type GuardVerdict = { ok: boolean; reason?: GuardReason };

/** Any-script digit, so Devanagari numbers count too: "१५" and "15" both match. */
const HAS_DIGIT = /\p{Nd}/u;
/** A rewrite may be at most this many times the original's length (spec §5). */
const MAX_LENGTH_RATIO = 1.5;

/** The fact-locked text of a sentence (numbers, dates, names, quotes, citations, URLs, code, LaTeX). */
export function lockedTokens(sentence: string): string[] {
  return findLockedSpans(sentence).map((s) => sentence.slice(s.start, s.end));
}

const count = (text: string, re: RegExp) => text.match(re)?.length ?? 0;

/** Lowercased words that carry meaning (function words removed). */
function contentWords(text: string, functionWords: ReadonlySet<string>): Set<string> {
  return new Set(wordsOf(text.toLowerCase().replace(/’/g, "'")).filter((w) => !functionWords.has(w)));
}

/** Shared content words over the larger set: a rewrite that drops or adds many words scores low. */
function overlap(original: string, rewrite: string, functionWords: ReadonlySet<string>): number {
  const a = contentWords(original, functionWords);
  const b = contentWords(rewrite, functionWords);
  if (a.size === 0 && b.size === 0) return 1;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / Math.max(a.size, b.size);
}

/**
 * The meaning-drift guard (spec §5): may an LLM rewrite of `original` be offered at all?
 * `locked` is the original's fact-locked text (see lockedTokens); the rewrite must hold exactly the
 * same locked text (no token lost, added or duplicated), with the numbers in the same order.
 * `language` picks the word lists (see guardWordsFor): 'hi' is Hindi, anything else English.
 * Known limit: antonym swaps ("rose" → "fell") and swapping a sentence-initial name pass the
 * lexical checks; the review tier and the before/after diff are the backstop.
 */
export function passesGuard(original: string, rewrite: string, locked: string[], language: string): GuardVerdict {
  const words = guardWordsFor(language);
  const fail = (reason: GuardReason) => ({ ok: false, reason });
  if (sentenceSpans(rewrite).length !== 1) return fail('not one sentence');
  if (!sameFacts(locked, lockedTokens(rewrite))) return fail('fact changed');
  // spec G5: before the other checks, so a variant switch is always reported as one, even beside a real fix.
  if (language === 'hi' && switchesVariant(original, rewrite)) return fail('variant changed');
  if (rewrite.length > MAX_LENGTH_RATIO * original.length) return fail('too long');
  if (count(rewrite, words.negation) !== count(original, words.negation)) return fail('negation changed');
  if (words.hedges.some((h) => count(rewrite, h) > count(original, h))) return fail('hedge added');
  if (overlap(original, rewrite, words.functionWords) < words.minOverlap) return fail('meaning drift');
  return { ok: true };
}

/**
 * Same locked tokens, each as many times ("40 and 40" is not "40"), and the numbers in the same
 * order ("from 10 to 20" is not "from 20 to 10").
 */
function sameFacts(before: string[], after: string[]): boolean {
  const sorted = (xs: string[]) => [...xs].sort().join('\u0000');
  if (sorted(before) !== sorted(after)) return false;
  const numbers = (xs: string[]) => xs.filter((t) => HAS_DIGIT.test(t)).join('\u0000');
  return numbers(before) === numbers(after);
}
