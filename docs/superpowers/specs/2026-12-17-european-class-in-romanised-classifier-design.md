# European words off the Indian-language card (#40 word level)

> **Status: not shipped (2026-12-17).** No setting passed both gates. See "Outcome" at the end. The models were
> built (f8f5fe5) and reverted (2415056).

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

## Revision (owner, 2026-12-17): common Indian words skip the veto

No margin passed both gates on the tune split (Bengali limited the Indian side), and at margin 1 the common words
"kaise" (Hindi) and "assi" (Punjabi) still fell off the card. The owner chose to exempt common Indian words from the
European veto:

- **List:** for each Indian language, the 300 most frequent words (by token count) of that language's Dakshina
  train split, counting only words the English checker flags (the same words the Indian models train on). The list
  is the union across the ten languages. It is built by `build-romanised.ts` and stored in the model file as
  `commonIndian: string[]` (sorted). Format stays 3, because format 3 has not shipped.
- **Runtime:** `judge` skips the European veto for a word in that list. Nothing else changes.
- **Known effect:** a frequent Indian word that is also European ("je", "se") stays on the card, as it does today.
- **Re-tune:** sweep margins 0, 0.5 and 1 with the exemption, and take the smallest that passes both gates
  (gate 1 ≤ 2 points per language, European ≥ 80%). If none passes, take margin 1 (owner's earlier decision,
  European goal relaxed) and report the numbers. If 300 per language is clearly not enough, 1,000 may be tried
  once; report both.

## Outcome (2026-12-17): not shipped

Measured on the tune splits. Gate 1 is how far an Indian language drops, compared with no veto (limit 2.0 points).
Gate 3 is the share of held-out European words, among those the old rule put on the card, that are now kept off
(goal 80%; 3,783 words: fr 405, es 805, de 735, pt 804, it 1,034).

Without the common-words exemption:

| Margin | Worst Indian drop | European kept off | Both gates |
|---|---|---|---|
| −1 | Bengali −6.5 | 88.9% | no |
| 0 | Bengali −3.7 | 83.8% | no |
| 0.25 / 0.5 / 0.75 | Bengali −3.2 / −2.6 / −2.2 | not measured | no (Indian) |
| 1 | Bengali −1.9 | 76.6% | no |
| 2 | ≤ 2 | 68.4% | no |
| 3 | ≤ 2 | 58.2% | no |

With the exemption of the 300 most common words per Indian language (2,501 words):

| Margin | Worst Indian drop | European kept off | "kaise" / "assi" on the card |
|---|---|---|---|
| 0 | Bengali −3.4 | 83.8% | no / no |
| 0.5 | Bengali −2.4 | 80.7% | no / no |
| 1 | Bengali −1.7 | 76.6% | no / no |
| 1.5 | Bengali −1.2 | 73.0% | yes / no |

English typos on the card fell slightly at every margin (3.2% with no veto, 2.3% to 3.2% with it).

**Why it stopped.** Letter patterns alone don't separate European words from romanised Indian ones well enough.
Every margin that keeps most European words off also loses real Indian words. Bengali always pays the most, and French
is always the weakest European language. The exemption recovered only 0.2 to 0.3 points, because most of the Bengali
words the veto removed are not among the most frequent. Dakshina also under-represents chat words: "kaise" ranks
722nd in the Hindi train split, and "assi" (Punjabi) never appears in the Punjabi train split.

**Hard cases for the next attempt:**
- "je" (also Bengali "who/that") and "joie" stay on the card at any workable margin.
- "kaise" looks German (Kaiser, Käse), and "assi" is also an Italian word. Both drop off at margins below 1.5 and 2.5.
- "festa", "vino" and "wiedersehen" are kept off from margin 0 upwards. "vivre" and "quoi" were never on the card.

**Ideas not tried:** whole-phrase context (a run of unknown words with a European cue), a reviewed European word
list, or a different source of chat-style romanised text for the Indian side.

Data used (outside the repo, not committed): the Dakshina CSV, the wordfreq 3.1.1 exports (sha256s in the plan's
Baseline), and the attempt's full diff as a patch.
