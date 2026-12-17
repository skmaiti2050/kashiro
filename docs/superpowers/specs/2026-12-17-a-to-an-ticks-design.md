# "a → an" swaps start ticked (#6)

## Why

Every a/an swap goes on the simple-fixes card unticked, so "Review and apply all" never applies one. Reviews 4 to 6
each found a ticked swap that was wrong: a label ("Class A office"), a variable ("Why does a equal b?") and "an"
typed for "and" ("my mother an father"). #6 asks for ticks to come back only where the word is really working as
an article.

## Decision (owner, 2026-12-17)

Only "a → an" can start ticked. "an → a" never does, because "an" is so often a slip of "and".

## Rule

An article swap on the simple-fixes card starts ticked only when all of these hold:

1. The fix is exactly lowercase `a` → `an`. A capital "A" never ticks ("Class A office", "A apple fell.").
2. It passes the existing swap guard `isArticleSwap` (`src/engine/tiers.ts`, exported for this). The next word is
   a plain lowercase content word: no function word, name, acronym, number or slash.
3. The next word is in the vetted `TAKES_AN` list (`src/engine/wordlists/articles.ts`). That list leaves out verbs,
   so "Why does a equal b?" can't tick, and it leaves out unsure words ("usb", "herb", "historic").
4. **The word before "a" is not a noun from the vetted tables** (`TAKES_A` or `TAKES_AN`). "I like apple a orange"
   is "a" typed for "and". A noun right before the article is the shape of that slip. *(Designer's call, from the
   existing review test.)*
5. **The sentence has no other spelling flag.** Spanish or Portuguese "a" ("Tenemos a idea muy buena", "Ela comprou
   a apple para o almoço") sits among words the checker doesn't know. *(Designer's call, from the existing review
   tests.)*
6. The guards every ticked fix already uses: a clear prose sentence, no mention word before it, not in quotes or
   backticks.

Items 4 and 5 can only take ticks away.

## Non-goals

- No change to which fixes go on the card, or to their tiers.
- No change to `TAKES_A` / `TAKES_AN` entries.

## Approaches

- **Chosen: "a → an" only, gated by the vetted table.** "an → a" stays unticked because of the "and" slip.
- Both directions, with a guess for "an" meaning "and": rejected. Guesses from a fix's shape failed in reviews 4 to 6.

## Tests (tests/engine/defaultTicks.test.ts)

- **Now ticked** (moved from the "no swap ticked" cases): "I think teh cat of of mine ate a apple.", "Wait a hour
  please.", "He is a honest man.", "We had chai with a apple at the dhaba."
- **Still unticked:** every other existing a/an case in the file, including "I like apple a orange.", the Spanish
  and Portuguese sentences, "Class A office", "Hepatitis A", capital "A" at a sentence start, the initialisms
  ("an sms") and every `an → a` case. Add these too: "Why does a equal b?", "Plug in a usb drive.", "'a apple'",
  "Use the keyword a apple here."
- The file's header comment and `defaultTicks.ts`'s doc comment say which swaps tick now.
