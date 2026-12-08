# Other Latin-script sentences stay out of conversion and the Indian-language card (#40, part 1)

Date: 2026-12-08. Status: design, approved in conversation (owner).

## Why

Since #42, Kashiro offers to convert romanised Hindi sentences to Devanagari. Which sentences it offers comes from
two signals (`convertibleSentences`, src/engine/xlit/convertible.ts):
- a sentence with a flagged word the romanised classifier calls Indian (`findRomanisedSentences`);
- a sentence more than half spell-flagged (`findForeignSentences`).

The classifier weighs only English against ten Indian languages. So French, Spanish and German sentences ("C'est la
vie, mon ami", "Estoy muy contento hoy", "Ich bin heute sehr glücklich") look "more Indian than English". They get
offered for conversion, and their words can land on the "words in Indian languages" card. The owner's main concern
is the wrong conversion offers on French and Spanish text.

Success: French, Spanish, German, Portuguese and Italian sentences are never offered for conversion, and their words
never reach the Indian-language card. Romanised Hindi (and Hinglish) conversion and the card work as before.

## Owner decisions (2026-12-08)

1. Scope is the wrong conversion offers and card words. The rest of #40 is a later step: telling jargon-heavy English
   from foreign text, and hiding flags inside foreign sentences.
2. Approach A: a sentence-level check built on closed lists of distinctive function words per language. Accented
   letters count only as supporting evidence. No new model or data download.

## Goals

- **G1. `isOtherLatinSentence(sentence: string): boolean`** in `src/engine/otherLatin.ts`. It is true when the
  sentence is clearly in French, Spanish, German, Portuguese or Italian:
  - It counts the sentence's words (lowercased, NFC) that are on any language's marker list.
  - It is true when the markers of one language reach a minimum count. *My call:* 2 markers, or 1 marker plus an
    accented Latin letter (à-ÿ range: é è ê à ç ñ ü ö ä ß õ ã í ó ú…) somewhere in the sentence.
  - It is false for a sentence of fewer than 3 words.
- **G2. Marker lists** (`src/engine/otherLatinWords.ts`), one closed list per language, about 15–30 words each.
  - Only words that are distinctive and never common in romanised Indian languages or English go on a list.
  - Words shared with romanised Hindi or other Indian languages (se, me, de, la, na, no, to, hai, ki, ke, te, ho,
    pe, par, kar…) are excluded.
  - Words shared with common English are excluded too (a, an, in, on, is, are, the, for, me, us).
  - Examples to start from: French est, une, les, avec, pour, dans, c'est, je, nous, vous, très, mais, sont, pas;
    Spanish estoy, muy, los, las, una, por, pero, está, para, como, hoy, yo, ellos; German ich, und, nicht, sehr,
    ist, bin, heute, das, ein, eine, mit, auch, wir.
  - Each list is checked against the Dakshina romanised words (see G4) and the English frequency list before it
    ships.
- **G3. Wiring:** sentences where `isOtherLatinSentence` is true are dropped from:
  - `convertibleSentences`: never offered for conversion;
  - the Indian-language card: `findOtherLanguageWords`' flags in such a sentence are skipped. Through
    `decisions.ts` it already only sees English paragraphs.
  - The **protection guards stay as they are**. `romanisedSentences` and `foreignSentences` in `tiers.ts` keep
    blocking automatic fixes in those sentences, because a French sentence must stay as protected as today. The
    filter only removes offers; it never adds an automatic fix.
- **G4. Measured gate** (a script, `scripts/measure-other-latin.ts`, plus unit tests):
  - Romanised side: on the Dakshina **test** split, the share of romanised sentences (all ten languages) for which
    `isOtherLatinSentence` is true must be at most 0.5% per language, and that share is reported. Dakshina is
    pinned in deps/assets.json; download to the scratchpad, never commit it.
  - English side: sentences from the trust corpus and the reference docs must give no `true`.
  - Other-language side: a hand-written set of at least 20 everyday sentences per language (fr, es, de, pt, it),
    including ones with no accents, must give `true` at least 90% of the time. They live in the test fixtures,
    marked as hand-written and provisional.
  - Unit tests pin the three sentences from #40, a Hinglish sentence with "se" and "me", and an English sentence
    with a French loanword ("We met at the café for a rendezvous").

## Non-goals

- Jargon-heavy English vs foreign sentences, and hiding flags in foreign sentences (#40, later).
- Word-level judgement of a single foreign word inside an English sentence ("déjà vu").
- Any language beyond the five; any new model, download shipped to users, or dependency.
- Naming the detected language in the UI.

## Anti-goals

- A romanised Hindi or Hinglish sentence no longer offered for conversion.
- Any automatic fix newly applied in a foreign sentence (the guards must not weaken).
- An English sentence classed as foreign.

## Constraints

- `src/engine` is pure TypeScript. Lists are named constants with a one-line comment and are marked provisional.
- Readable over clever: plain sets and counting, no scoring formula beyond G1.
- Tests through the interface with exact sentences; `npm run trust` before review (engine change).

## Approaches considered

- **A. Function-word lists at sentence level (chosen):** tiny, readable, no data; works on sentences, which is what
  conversion offers.
- **B. A third side in the n-gram classifier** (European character models from word-frequency lists): stronger on
  single words and unaccented sentences, but adds new pinned downloads, licence notes and about 1 MB. Kept for the
  later #40 work if word-level judgement is needed.
- **C. Accents only:** misses unaccented sentences ("Estoy muy contento hoy"); used only as supporting evidence
  inside A.

## Left to the builder

- Exact marker lists, after the G2/G4 checks (start from the examples above).
- How words are split. Reuse `countWords`' WORD pattern from otherLanguage.ts so "c'est" stays one word.
- Whether `isOtherLatinSentence` is applied through a small helper that filters a `Map<number, Span[]>` of
  sentences, used by both convertible.ts and decisions.ts.
