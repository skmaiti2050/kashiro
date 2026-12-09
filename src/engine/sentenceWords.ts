/** A word of a sentence: "school", "don't", "स्कूल" (its vowel signs, virama and joiners inside it). */
const WORD = /\p{L}[\p{L}\p{M}‌‍]*(?:['’]\p{L}[\p{L}\p{M}‌‍]*)*/gu;

/** The words of `text`, in order. */
export function wordsOf(text: string): string[] {
  return text.match(WORD) ?? [];
}
