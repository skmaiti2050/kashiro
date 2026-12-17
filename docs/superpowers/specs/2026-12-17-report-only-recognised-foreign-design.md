# Report only recognised foreign sentences (#40 part 3)

## Why

In English requirement documents, jargon-heavy sentences (product names, module names, coined terms) are reported as
"not English / not checked". More than half their words are flagged, so `findForeignSentences` calls them foreign, and
`uncheckedPassages` reports every foreign sentence of 3+ words. The report tells the user a plain English sentence was
skipped, which is false.

## Goal

A sentence is reported as an `otherLanguage` passage only when it is foreign (`findForeignSentences`) **and** recognised
as a language:

- another Latin-script language (`isOtherLatinSentence`: the `otherLatinSentences` map), or
- romanised Indian-language text (`romanisedSentences`: a flagged word passes `isRomanisedIndic`).

`MIN_REPORTED_FOREIGN_WORDS` (3) still applies.

## Non-goals

- `foreignSentences` itself is unchanged: words in any foreign sentence stay out of zero-click fixes (tiers.ts), and
  Hindi conversion and the Indian-language card behave as today.
- No jargon detection (CamelCase, digits, caps). That was approach B, not chosen.
- Other-script runs are reported as today.

## Anti-goals

- Never loosen a safety rule: only the report changes, no flag or tick changes.

## Approaches

- **A, chosen:** report only recognised languages. One filter, the cost is only a missing notice.
- B: discount jargon-shaped words before counting. More heuristics, misses lowercase coined terms.
- C: both. Two mechanisms for one problem.

## Accepted cost

A sentence in an undetected language (Dutch, Swahili…) is no longer reported as "not checked". Its spelling flags stay
visible, so nothing is hidden and no text is changed.

## Design

`session.ts` passes `uncheckedPassages` only the foreign sentences that also appear in `otherLatinSentences` or
`romanisedSentences` (both already computed in `englishEngine.ts`). Where the intersection lives (setup vs. a small
helper in `otherLanguage.ts`) is the builder's call. Non-English proofreaders pass an empty map, as today.

## Tests

- A requirement-doc jargon sentence ("Configure kubectl contexts via kubeconfig for etcd endpoints") is not reported.
- A French sentence and a romanised Bengali sentence of 3+ words are still reported.
- A recognised foreign sentence under 3 words is still not reported.
- `npm run trust` and the engine area suite stay green.
