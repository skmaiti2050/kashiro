import { FUNCTION_WORDS } from '../tiers';

/** The word lists the meaning-drift guard counts with, for one language. */
export interface GuardWords {
  negation: RegExp;
  hedges: RegExp[];
  functionWords: ReadonlySet<string>;
  /** Minimum share of content words kept. Lexical overlap stands in for the spec's semantic similarity (no embedding model). */
  minOverlap: number;
}

/** Negations: not, no, never, without, cannot, and n't ("didn't"). */
const NEGATION = /\b(?:not|no|never|without|cannot)\b|n['’]t\b/gi;
/**
 * Hedges a rewrite must not add (the Turnitout audit found a tool adding "broadly speaking" to
 * statistics). Counted one by one, so swapping "perhaps" for "likely" is an added hedge too.
 */
const HEDGES: RegExp[] = [
  ...['broadly', 'arguably', 'generally', 'somewhat', 'perhaps', 'likely', 'possibly', 'probably', 'approximately', 'roughly', 'may', 'might', 'could'].map(
    (w) => new RegExp(String.raw`\b${w}\b`, 'gi'),
  ),
  /\bit\s+seems\b/gi,
  /\b(?:seems?|appears?|tends?)\s+to\b/gi,
  /\bto\s+some\s+extent\b/gi,
  /\bmore\s+or\s+less\b/gi,
  // "around"/"about" only right before a number: "about 3.2%", "around ₹1,000" (not "walked around").
  /\b(?:around|about)\s+(?=[₹$€£¥]?\d)/gi,
];

const ENGLISH: GuardWords = { negation: NEGATION, hedges: HEDGES, functionWords: FUNCTION_WORDS, minOverlap: 0.6 };

// Devanagari-safe word edges: JavaScript's \b only knows ASCII letters, and a vowel sign is a mark, not a letter.
const NOT_AFTER_LETTER = String.raw`(?<![\p{L}\p{M}])`;
const NOT_BEFORE_LETTER = String.raw`(?![\p{L}\p{M}])`;
const hindiWord = (pattern: string) => new RegExp(`${NOT_AFTER_LETTER}(?:${pattern})${NOT_BEFORE_LETTER}`, 'giu');

/**
 * Hindi negations plus English's, for code-switched sentences: "नहीं", "मत", "not", "didn't".
 * "कभी नहीं" counts once, as नहीं. Provisional until native review (#3).
 */
const HINDI_NEGATION = new RegExp(`${hindiWord('नहीं|न|मत|बिना|not|no|never|without|cannot').source}|n['’]t${NOT_BEFORE_LETTER}`, 'giu');

/** Hindi hedges plus English's: "शायद", "ऐसा लगता है", "लगभग 3". Provisional until native review (#3). */
const HINDI_HEDGES: RegExp[] = [
  ...['शायद', 'संभवतः', 'कुछ हद तक', 'ऐसा लगता है'].map(hindiWord),
  // "संभवत:" with an ASCII colon standing in for the visarga; the colon is not a letter, so no end edge.
  new RegExp(`${NOT_AFTER_LETTER}संभवत:`, 'gu'),
  // "लगभग"/"करीब"/"क़रीब" only right before a number: "लगभग 3", "करीब १५" (not "करीब आना").
  new RegExp(String.raw`${NOT_AFTER_LETTER}(?:लगभग|करीब|क़रीब) ?(?=\p{Nd})`, 'gu'),
  ...HEDGES,
];

/** Hindi function words plus English's, for code-switched sentences. Provisional until native review (#3). */
const HINDI_FUNCTION_WORDS: ReadonlySet<string> = new Set([
  ...'का की के को में से ने पर है हैं था थे थी थीं हो गया गई गए और कि या लेकिन तो भी ही यह वह इस उस एक'.split(' '),
  ...FUNCTION_WORDS,
]);

// minOverlap provisional until native review (#3): the spec leaves tuning to measurement.
const HINDI: GuardWords = { negation: HINDI_NEGATION, hedges: HINDI_HEDGES, functionWords: HINDI_FUNCTION_WORDS, minOverlap: 0.6 };

/** The guard's word lists for a language code: Hindi for 'hi', English for anything else. */
export function guardWordsFor(language: string): GuardWords {
  return language === 'hi' ? HINDI : ENGLISH;
}
