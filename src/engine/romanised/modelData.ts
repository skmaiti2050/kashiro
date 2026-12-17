// The file format shared by the build script (scripts/build-romanised.ts) and the runtime (classifier.ts).

/** The Indian languages the card collects, one n-gram model each. */
export const INDIAN_LANGUAGES = [
  'hindi',
  'bengali',
  'tamil',
  'telugu',
  'kannada',
  'malayalam',
  'marathi',
  'gujarati',
  'punjabi',
  'urdu',
] as const;

export type IndianLanguage = (typeof INDIAN_LANGUAGES)[number];

/** European languages whose words the English checker also flags ("vivre", "gracias"): kept off the card. */
export const EUROPEAN_LANGUAGES = ['french', 'spanish', 'german', 'portuguese', 'italian'] as const;

export type EuropeanLanguage = (typeof EUROPEAN_LANGUAGES)[number];

export interface RomanisedModelData {
  format: 3;
  /** Longest character n-gram counted (4: "^bha", "hai$"). */
  order: number;
  /**
   * Per language, n-gram counts for orders 1..order, one string per order: "gram count gram count …".
   * A word is padded with order-1 "^" before it and one "$" after it ("^^^bhai$").
   */
  english: string[];
  indian: Record<IndianLanguage, string[]>;
  /** Accent-folded a-z words of each language, counted the same way. */
  european: Record<EuropeanLanguage, string[]>;
}
