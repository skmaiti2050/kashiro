import { wordsOf } from '../words';

// #1's provisional fold list, until its native-reviewed variant table lands (spec G5).

/** The nukta, dropped: "ज़रूर" → "जरूर" (after NFC, precomposed ज़ U+095B is ज + U+093C). */
const NUKTA = /़/gu;
/** Chandrabindu, folded to anusvara: "माँ" → "मां". */
const CHANDRABINDU = /ँ/gu;
/** Half न before a consonant, folded to anusvara: "हिन्दी" → "हिंदी". */
const HALF_NA_BEFORE_CONSONANT = /न्(?=[क-ह])/gu;
const ANUSVARA = 'ं';

/** The word with the spelling-variant folds applied: two spellings of one word share a key. */
export function variantKey(word: string): string {
  return word
    .normalize('NFC')
    .replace(NUKTA, '')
    .replace(CHANDRABINDU, ANUSVARA)
    .replace(HALF_NA_BEFORE_CONSONANT, ANUSVARA);
}

/**
 * True when the rewrite swaps a word of the original for another spelling of it (spec G5):
 * both spellings are valid, so the switch is never a fix.
 */
export function switchesVariant(original: string, rewrite: string): boolean {
  const rewriteWords = wordsOf(rewrite.normalize('NFC'));
  const kept = new Set(rewriteWords);
  return wordsOf(original.normalize('NFC')).some(
    (word) => !kept.has(word) && rewriteWords.some((other) => other !== word && variantKey(other) === variantKey(word)),
  );
}
