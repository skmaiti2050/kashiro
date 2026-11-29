import type { ConversionSentence } from './convertible';
import type { SpellingCandidate } from './transliterate';

/** A sentence's final full stop, after any closing spaces: "the." → ".". */
export const FINAL_FULL_STOP = /(?<!\.)\.(\s*)$/;
export const DEVANAGARI_FULL_STOP = '।';

/**
 * The sentence with each convertible word replaced by its top spelling (`candidates` is keyed by the Roman word); a
 * word with no candidate and every protected word stay byte-identical. The final "." becomes "।" only when every
 * word converted: a sentence still partly in English keeps its English punctuation.
 */
export function plainConversion(sentence: ConversionSentence, candidates: ReadonlyMap<string, SpellingCandidate[]>): string {
  let out = '';
  let from = 0;
  let allConverted = true;
  for (const word of sentence.words) {
    const best = word.convertible ? candidates.get(word.text)?.[0]?.text : undefined;
    if (best === undefined) {
      allConverted = false;
      continue;
    }
    out += sentence.text.slice(from, word.span.start) + best;
    from = word.span.end;
  }
  const rest = sentence.text.slice(from);
  if (!allConverted || sentence.words.length === 0) return out + rest;
  return out + rest.replace(FINAL_FULL_STOP, `${DEVANAGARI_FULL_STOP}$1`);
}
