# Vetted typo table that can start ticked (#5): design

Status: approved by the owner on 2026-12-09 (option A, short table). Small change.

## Intent

"Review and apply all" on the simple-fixes card applies every ticked fix with one click. Today only a doubled word on
the slip allowlist starts ticked (`src/engine/defaultTicks.ts`). A few typos are unambiguous enough to join it: a
third closed tick class, listed by hand, with nothing inferred from a fix's shape.

## Goals

- G1. A short table of typos whose fix may start ticked on the simple-fixes card.
- G2. Each entry is individually checked, has unit tests and truth-table rows (`TICK_TRUTH`), and the trust suite
  shows no new false positives.

## Non-goals

- No change to which fixes reach the card (`tiers.ts` stays as is). The table only decides ticking.
- No user-editable table, no UI change, no a/an ticks (#6), no other languages (their engines tick nothing).

## Anti-goals

- A ticked fix that changes a name, code, a command, a quoted example or a real word.
- Growing the table by pattern ("any one-letter slip"): five review rounds broke on shape-based ticks.

## Approaches

- **A, chosen:** the table decides ticking only for fixes already on the card. A fix reaches the card only when
  the linter offered exactly one replacement, one edit away (`tierOf`: "Safety rests on the linter's own list").
  So an entry is usable only when the linter offers its correction alone. No tier change; lowest risk.
- B, rejected by the owner: the table overrides the linter's list (narrowing "recieve → receive, relieve,
  recipe" to "receive"), giving 20–30 entries. It makes the table, not the linter, the authority in `tiers.ts`;
  for "wich" Harper's first guess is "wish".
- Shape-based ticking of any one-letter slip: rejected, see anti-goals.

## The table

A probe of about 70 common typos (`"We said <typo> yesterday."`, Harper, all five variants: American, British,
Canadian, Australian, Indian) found six that the linter flags with exactly one replacement, one edit away, in
every variant:

| Typo | Fix |
|---|---|
| teh | the |
| neccessary | necessary |
| succesful | successful |
| apparantly | apparently |
| knowlege | knowledge |
| responsability | responsibility |

None is an English word, a common name, or a common code or command word. The table lives in
`src/engine/wordlists/typos.ts` with a header comment on how to add an entry (the same probe, all five variants,
not a real word in any of them, not a name or identifier).

## The rule

In `startsTicked`, a fix starts ticked when either the existing doubled-word rule holds, or all of these hold:

1. Its kind is Spelling or Typo, it has exactly one replacement, and the paragraph text at its span equals its
   original.
2. The original is exactly a table key (lowercase) and the replacement is exactly that entry's fix. A capitalised
   "Teh" never reaches the card (`tierOf` asks about any word-rewrite whose original starts with a capital), and
   "TEH" or "tEh" is not a key, so neither is ticked.
3. The existing guards: not opted in, the engine ticks (`ticks` is not `'none'`), not after a mention word, in a
   clear prose sentence (`isClearProseSentence`), and not touching another fix (`combinedFixes`).

The trust-policy value `'slipDoublings'` becomes `'closedLists'`, since English's tick list is now two lists.

## Tests

- Unit (`tests/engine/defaultTicks.test.ts`, through a real session): each entry ticked in a prose sentence and
  applied by "Review and apply all"; a sentence-start "Teh" not ticked; not ticked inside inline code or a command,
  after "the keyword", next to another fix, in a Hindi paragraph, or when the user opted into the kind.
- A guard test that each table entry is still flagged by the linter with exactly its fix, alone, in all five
  variants, so a Harper upgrade that changes a suggestion fails loudly instead of silently dropping or changing a
  tick.
- `TICK_TRUTH` rows in `tests/engine/neverDamageCorpus.ts`: each entry ticked in prose; traps (code, mention word,
  adjacent fix) not ticked.
- Gate: `npm run test:changed`, `npm run test:engine`, `npm run trust` with no new false positives.

## Left to the builder

Exact test sentences, file layout inside the test files, and the wording of comments.
