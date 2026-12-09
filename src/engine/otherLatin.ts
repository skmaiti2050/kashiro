import { OTHER_LATIN_MARKERS } from './otherLatinWords';
import { WORD } from './otherLanguage';

/** Fewer words than this is too little evidence to call a sentence another language. */
const MIN_WORDS = 3;

/** An accented Latin letter (U+00C0-U+00FF except × and ÷): "è" in "très". */
const ACCENTED_LATIN = /[À-ÖØ-öø-ÿ]/u;

/**
 * True when a sentence looks French, Spanish, German, Portuguese or Italian: one language has two marker words,
 * or one marker word and an accented letter. Used to keep such sentences out of Hindi conversion offers.
 */
export function isOtherLatinSentence(sentence: string): boolean {
  // Curly apostrophes are words' own in WORD, so match "c’est" as "c'est".
  const text = sentence.normalize('NFC').toLowerCase().replaceAll('’', "'");
  const words = text.match(WORD) ?? [];
  if (words.length < MIN_WORDS) return false;

  const hasAccent = ACCENTED_LATIN.test(text);
  return Object.values(OTHER_LATIN_MARKERS).some((markers) => {
    const hits = words.filter((word) => markers.has(word)).length;
    return hits >= 2 || (hits === 1 && hasAccent);
  });
}
