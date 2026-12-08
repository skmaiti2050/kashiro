// One Devanagari letter or combining mark. Digits ०-९ are Script=Devanagari to Unicode but are not letters; dandas are not Devanagari script.
export const DEVANAGARI_LETTER = String.raw`(?![०-९])[\p{sc=Deva}\p{M}]`;
// A Devanagari word of letters only. Example match: "में" (not "१२")
export const DEVANAGARI_WORD = new RegExp(`${DEVANAGARI_LETTER}+`, 'gu');

// Postpositions, auxiliaries and particles that are never written twice in a row.
// Provisional pending native review (#3).
export const NEVER_DOUBLED: ReadonlySet<string> = new Set([
  'का', 'की', 'के', 'में', 'से', 'को', 'ने', 'पर', 'है', 'हैं', 'था', 'थी', 'थे', 'और', 'या', 'तो', 'भी', 'ही',
]);

// Abbreviations whose full stop is not a sentence end ("डॉ. शर्मा").
// Provisional pending native review (#3).
export const HINDI_ABBREVIATIONS: ReadonlySet<string> = new Set(['डॉ', 'प्रो', 'श्री', 'सं', 'पृ', 'ई']);

// Spellings that look like variants but are different words; never grouped.
// Provisional pending native review (#3).
export const DIFFERENT_WORDS: ReadonlySet<string> = new Set(['ज़रा', 'जरा', 'फ़न', 'फन', 'ख़ाना', 'खाना', 'हँस', 'हंस']);
