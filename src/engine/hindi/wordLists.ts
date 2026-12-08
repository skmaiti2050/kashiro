// A Devanagari word: letters and combining marks, never danda or digits. Example match: "में"
export const DEVANAGARI_WORD = /[\p{sc=Deva}\p{M}]+/gu;

// Postpositions, auxiliaries and particles that are never written twice in a row.
// Provisional pending native review (#3).
export const NEVER_DOUBLED: ReadonlySet<string> = new Set([
  'का', 'की', 'के', 'में', 'से', 'को', 'ने', 'पर', 'है', 'हैं', 'था', 'थी', 'थे', 'और', 'या', 'तो', 'भी', 'ही',
]);

// Abbreviations whose full stop is not a sentence end ("डॉ. शर्मा").
// Provisional pending native review (#3).
export const HINDI_ABBREVIATIONS: ReadonlySet<string> = new Set(['डॉ', 'प्रो', 'श्री', 'सं', 'पृ', 'ई']);
