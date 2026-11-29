import type { ConversionSentence } from './convertible';
import { DEVANAGARI_FULL_STOP, FINAL_FULL_STOP } from './plainConversion';
import type { SpellingCandidate } from './transliterate';

/**
 * A word in the converted text: letters, marks, digits and joiners (ZWJ/ZWNJ sit inside Devanagari words). Unlike
 * convertible.ts's WORD_TOKEN: a joiner in the original fails the guard and falls back to the plain conversion on purpose.
 */
const WORD_RUN = /[\p{L}\p{M}\p{N}\u200C\u200D]+/gu;

/**
 * True only when `converted` is the sentence with its words swapped for the model's spellings and nothing else:
 * the same number of words in the same order, each convertible word one of its candidates (NFC) or left as it was,
 * each protected word byte-identical, and the text between words identical. The final "." may become "।" only when
 * every word converted (same rule as plainConversion). At least one convertible word must change: a reply that echoes
 * the sentence converts nothing and would hide the plain conversion (#42 Task 9, Dhīr).
 */
export function passesConversionGuard(
  sentence: ConversionSentence,
  candidates: ReadonlyMap<string, SpellingCandidate[]>,
  converted: string,
): boolean {
  const tokens = [...converted.matchAll(WORD_RUN)];
  if (tokens.length !== sentence.words.length) return false;

  let allConverted = true;
  let anyConverted = false;
  for (const [i, word] of sentence.words.entries()) {
    const token = tokens[i][0];
    if (token === word.text) {
      if (word.convertible) allConverted = false;
      continue;
    }
    if (!word.convertible) return false;
    const spellings = candidates.get(word.text) ?? [];
    const normalised = token.normalize('NFC');
    if (!spellings.some((s) => s.text.normalize('NFC') === normalised)) return false;
    anyConverted = true;
  }
  if (!anyConverted) return false;

  const lastGap = gapAfter(sentence.text, sentence.words.at(-1)?.span.end ?? 0);
  for (let i = 0; i <= tokens.length; i++) {
    const original = i === 0 ? sentence.text.slice(0, sentence.words[0]?.span.start ?? sentence.text.length) : gapBefore(sentence, i);
    const gap = gapOf(converted, tokens, i);
    if (gap === original) continue;
    const isFinal = i === tokens.length && allConverted && FINAL_FULL_STOP.test(lastGap);
    if (!isFinal || gap !== lastGap.replace(FINAL_FULL_STOP, `${DEVANAGARI_FULL_STOP}$1`)) return false;
  }
  return true;
}

const gapAfter = (text: string, from: number) => text.slice(from);

/** The original text between word i-1 and word i, or after the last word when i is past the end. */
function gapBefore(sentence: ConversionSentence, i: number): string {
  const from = sentence.words[i - 1].span.end;
  const to = sentence.words[i]?.span.start ?? sentence.text.length;
  return sentence.text.slice(from, to);
}

/** The converted text between token i-1 and token i, or after the last token when i is past the end. */
function gapOf(converted: string, tokens: RegExpMatchArray[], i: number): string {
  const from = i === 0 ? 0 : tokens[i - 1].index! + tokens[i - 1][0].length;
  const to = tokens[i]?.index ?? converted.length;
  return converted.slice(from, to);
}
