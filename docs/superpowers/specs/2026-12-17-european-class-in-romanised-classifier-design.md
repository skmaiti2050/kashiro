# European words off the Indian-language card (#40 word level)

## Why

In documents the owner checks, European words inside English sentences land on the "Words in Indian languages"
card: "vivre" (joie de vivre), "quoi" (je ne sais quoi), "wiedersehen", "festa". The card mislabels them, and
accepting it adds them to the dictionary as Indian-language words.

The cause: `isRomanisedIndic` (`src/engine/romanised/classifier.ts`) weighs a flagged word between two classes,
English and the ten Indian languages. A European word that does not look English has nowhere else to go.

## Goal

Add a third class, European (French, Spanish, German, Portuguese, Italian, the five languages of #40's
other-Latin markers). A flagged word that reads more European than Indian is not judged romanised Indian, so it
stays off the card.

## Non-goals

- No "European words" card, no new label, no new UI. A word kept off the Indian card stays an ordinary review flag
  (with Harper's suggestions, e.g. "jour → hour"). Hiding those suggestions is a separate, later #40 part.
- Sentence-level detection (`isOtherLatinSentence`, `findForeignSentences`) is unchanged.
- No other European languages (Dutch, etc.).

## Anti-goals

- Real romanised Indian words must not fall off the card in noticeable numbers. That would be the old problem
  turned around. The Dakshina gate below guards it.
- Nothing becomes auto-applied or ticked that wasn't before. The European class can only *remove* words from the card.

## Constraints

- `src/engine` stays pure TypeScript. The model loads the way it does today.
- Model file `resources/romanised/romanised-ngrams.json` stays within the 4 MB budget (2.6 MB now; about +0.24 MB
  per language, so about 3.8 MB expected). If it goes over, drop to order 3 for the European side only, and report it.
- Rules pass stays under 300 ms for 1,500 words. The extra model scores only words the classifier already judges,
  and verdicts are cached per word.
- Data: wordfreq 3.1.1 word lists for fr, es, de, pt, it (CC BY-SA 4.0, the same source and licence as the
  English side). Record them in `resources/romanised/ATTRIBUTION.md`, pin each export's sha256 in
  `deps/assets.json`, and give the reason for the new data in the task report.

## Approaches

- **A, chosen: a European class in the classifier.** It fixes the cause and catches lone words ("festa") without
  a list to maintain. Costs: training data, a bigger model, and a measurement gate.
- B: a European word list kept off the card. It clashes with romanised Indian words (ami, se, main, na), so every
  entry needs vetting, and it misses anything not on the list.
- C: context, i.e. a card word next to a European cue (accent, marker). Misses lone words and marker-less phrases.

## Design

**Build (`scripts/build-romanised.ts`).**
- Add a `european` section to `RomanisedModelData` (format 3): one n-gram model per language, same order (4) and
  padding as today. Make the five-language list a const next to `INDIAN_LANGUAGES` in `modelData.ts`.
- Training words per language come from the wordfreq list, the most frequent N words (N is the builder's call,
  tuned for size and separation; start at 50,000).
- Fold accents to a-z (NFD, drop combining marks: "être" → "etre") and drop words that are still not a-z.
- Like the Indian side, count only words the English spell checker flags. Loanwords English knows ("cafe",
  "pizza") say nothing about what a flagged word looks like.
- Hold out a test split of the European words (the same `splitOf` idea, by hash) for the gate.
- Exporting the lists needs Python's wordfreq. Document the export in `scripts/xlit/README.md`-style notes next to
  the build script. The export env is not kept.

**Runtime (`judge` in `classifier.ts`).**
- Score the European languages the same way as the Indian ones: log-sum of the per-language likelihoods minus log of
  the count, so five languages are one class.
- The word is not Indian when `european - indic > EUROPEAN_MARGIN` (natural log). `EUROPEAN_MARGIN` is chosen on the
  tune split, with a one-line comment giving the numbers it was chosen for.
- Everything else in `judge` (top-word slips, per-char floor, English ratio, slip odds) stays as it is.
- `inForeignSentence` behaves exactly as today.

## Gates (measured, numbers go in the task report and the #40 comment)

1. **Indian words stay on the card.** Dakshina test split through `npm run measure:other-language`, gate 1 per
   language: no language drops more than 2 percentage points against the current numbers (run before the change
   and record them).
2. **Typos stay off the card.** Gate 2 is no worse than today.
3. **European words leave the card.** On the held-out European words that the current classifier puts on the
   card, at least 80% are kept off after the change. Report per language.
4. **Owner's examples:** "vivre", "quoi", "wiedersehen" and "festa" (in the probe sentences "Her joie de vivre was
   obvious to everyone.", "She has a certain je ne sais quoi about her.", "We said auf wiedersehen and left the
   party.", "The festa was loud and the vino was cheap.") produce no `otherLanguage` card. These are engine tests.
5. `npm run trust`, the engine suite and the size budget test stay green.

If gates 1 and 3 can't both be met with any margin, stop and report the trade-off curve instead of picking a point.

## Settled after the builder check (designer's calls)

- **The European veto applies only outside foreign sentences.** `isRomanisedIndic(word, inForeignSentence)` skips it
  when `inForeignSentence` is true. A mostly-Indian sentence ("ami kal school te jabo") is foreign. A European
  phrase inside an English sentence is not, and that is the case this design targets. Cache verdicts per
  (word, veto applied) so both answers are kept.
- **Where the veto sits in `judge`:** after the per-char floor and the English ratio, before the slip odds. It only
  ever turns a "yes" into a "no".
- **Gate 1 baseline:** `measure:other-language`'s own per-language gate-1 numbers on the test split, run before the
  change on the same data. Gate 3 scores held-out European words through `isRomanisedIndic(word)` (the real path,
  Zipf bypass included). Its denominator is the words the *current* model puts on the card. Report that count too.
- **Model file:** rebuilt and committed in the same task as the build change. Format 3 replaces format 2 with no
  migration, because the file is generated and shipped together with the code. The plan lists every reader of the
  file and its `format` field (loader, model tests, size budget, `deps/assets.json`, `upgrade:check`) and updates
  each one.
- **"Flagged by English" filter:** reuse the build script's existing Harper filter (`LINT_CHUNK` batches). It runs
  offline. If it takes more than about 10 minutes for 250k words, lower N and report it.

## Left to the builder

N per language, the margin value, the split ratio, whether the tune and test splits reuse `splitOf`, the file
layout of the export notes.
