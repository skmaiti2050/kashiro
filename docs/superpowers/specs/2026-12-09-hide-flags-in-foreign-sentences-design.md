# Hide flags inside foreign Latin-script sentences (#40 part 2)

A small change; this is the short design. Builds on part 1 (`isOtherLatinSentence`, `src/engine/otherLatin.ts`).

## Why

A French, Spanish, German, Portuguese or Italian sentence in an English document is underlined "Not checked", but every word in it is still listed as a spelling flag ("C'est la vie, mon ami" → five flags). They are noise, and the owner wants them gone once the detection is reliable. Part 1 measured it: 0.00% of romanised Indian sentences are caught in 10 languages, and no English sentence in the trust corpus or the reference docs is caught.

## Goals

- A rules flag inside a sentence that is **both** of these is put in the `hidden` tier:
  1. foreign (`findForeignSentences`: more than half its words are flagged Spelling/Typo);
  2. recognised as another Latin-script language (`isOtherLatinSentence`).
- The sentence keeps its "Not checked" underline (`uncheckedPassages` is unchanged).
- A jargon-heavy English sentence keeps all its flags. So does an English sentence that quotes a short French phrase: it fails test 1.

## Non-goals

- Romanised Indian-language sentences ("ami kal school te jabo"). They keep their card and their never-auto-fix guard.
- Word-level detection, more languages, or native review of the marker lists. Those stay open on #40.
- A "show hidden flags" control. The owner decided to hide the flags completely.

## Anti-goals

- Any English sentence in the trust corpus or reference docs losing a flag.
- A change to what gets auto-applied. Hidden flags are already never auto-applied.

## Approaches

1. **Tier rule in `baseTier` (chosen).** `englishEngine.ts` computes `otherLatinSentences` = the foreign sentences that pass `isOtherLatinSentence`, and passes them in `TierContext`. `baseTier` returns `hidden` for a rules flag overlapping one. It reuses the existing `hidden` mechanism, which already keeps a flag out of decisions, ticks and the AI selection.
2. **Drop the candidates before the session.** Rejected: the flag would vanish from every count and from debugging, and it skips the tier system's protections ordering.
3. **Hide only Spelling/Typo flags.** Rejected (my call): grammar and punctuation rules on French text are the same noise ("C'est" capitalisation, missing-comma rules). Hygiene flags (invisible characters) and AI flags are not hidden, because they are valid in any language.

## Decisions

- Owner: hide completely, with no reveal control.
- My call: all `source: 'rules'` flags in the sentence are hidden. Hygiene and LLM flags are not.
- My call: the rule sits with the other early `hidden` returns in `baseTier`, before any `review`/`safe` decision. A user tier override for that kind does not bring the flag back. The user can still add words to the dictionary.

## Tests

- `tests/engine/tiers.test.ts`:
  - "C'est la vie, mon ami, je suis très content." → every rules flag is `hidden`.
  - "Ich bin heute sehr glücklich." → `hidden`.
  - A jargon sentence ("Teh kubectl rollout restart deploy/api-gw wasn't idempotent.") → the "Teh" flag is not `hidden`.
  - "He said c'est la vie and teh left." → "teh" is not `hidden` (not mostly foreign).
  - A hygiene flag in a French sentence → not `hidden`.
- Gate (extend `tests/engine/otherLatinGate.test.ts`): across the trust corpus and the reference docs, zero flags become `hidden` by this rule.
- `npm run trust` before review. `TICK_TRUTH`/`TICK_JUDGE` inputs are never edited to make a test pass.

## Left to the builder

- The field name in `TierContext`, and whether the filter lives in `otherLanguage.ts` next to `findForeignSentences`.
- How the gate test collects the corpus and reference-doc flags. Reuse what `otherLatinGate.test.ts` already loads.
