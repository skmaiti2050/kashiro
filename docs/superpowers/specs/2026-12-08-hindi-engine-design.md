# Hindi engine: first rules without a dictionary (#1)

Date: 2026-12-08. Status: design, approved in conversation (owner); builder check done 2026-12-08, answers folded in.

## Why

The owner types Hindi in Roman letters, converts it to Devanagari with Kashiro (#42) and wants it corrected next.
Today `createScriptEngines()` (src/engine/scriptEngines.ts) is empty, so every Devanagari paragraph, including
converted text, is marked "Not checked". The engine slot, the per-engine trust policy, locked text, the grapheme-split
guard and danda sentence ends are already in place (#1 progress comments). What is missing is an engine that finds
anything.

This step is the first, dictionary-free Hindi engine: a few rules a writer will recognise as clearly useful, and
nothing that could misjudge a Hindi word. A dictionary, morphology, names and grammar come later (#1 remains open
for them).

Success: a Hindi document shows real suggestions for punctuation slips, doubled postpositions and inconsistent
style; a clean Hindi document shows nothing; English documents behave exactly as today.

## Owner decisions (2026-12-08)

1. **Style choices are flagged only when a document mixes them** ("consistency only"). "." vs "।", spelling-variant
   pairs (हिन्दी / हिंदी) and Devanagari vs Western digits are each a style a writer may choose. Kashiro flags the
   minority form when the document clearly prefers the other; a document that uses one form throughout gets nothing.
   No form is ever "preferred" on its own.
2. **Built as Kashiro's own TypeScript rules** (no Harper, LanguageTool or Hunspell: none has usable Hindi rules,
   and a dictionary is out of scope).
3. Calls played back and not corrected by the owner:
   - Repeated words: only a closed list of words that never repeat grammatically is flagged (Hindi reduplication
     such as धीरे धीरे, बार बार, अलग अलग is correct and common).
   - Digit swaps touch fact-locked numbers, so they are always review (one click), and only for a whole number
     written in one script.
   - A "." after an abbreviation (डॉ., प्रो.) is not counted or flagged by the "।" consistency rule.
   - Card messages are English strings, like every other engine message today.

## Goals

- **G1. A Hindi engine registered for Devanagari.** `createHindiEngine()` in `src/engine/hindi/hindiEngine.ts`,
  added to `createScriptEngines()` under `'Devanagari'`. Capabilities: `id: 'hi'`, `proofreads: true`,
  `variants: []`, `hasCase: false`, `script: 'Devanagari'`, `language: 'hi'`, trust
  `{ zeroClick: true, safeKinds: 'layoutOnly', ticks: 'none' }` (unchanged from the capabilities design: every Hindi
  rule below is review; nothing starts ticked; only the shared layout pass fixes anything without a click).
  `addWords` is a no-op (no rule here judges a word against a dictionary). `foreignSentences`: none.
- **G2. Punctuation errors** (kind `Punctuation`, one fix each):
  - **Space before a danda:** `है ।` → `है।` (the spaces between a Devanagari letter or closing mark and `।`/`॥`
    are removed). Line-start dandas (verse layout) are left alone.
  - **No space after a danda:** `है।वह` → `है। वह`, only when a Devanagari letter follows directly.
  - **Two single dandas:** `।।` → one candidate with two alternatives, `॥` (verse end) first and `।` second. The
    accept-all CLI skips it (it applies only single-replacement fixes), which is right for an ambiguous fix. Three or
    more are left alone (decoration or layout).
- **G3. Doubled function words** (kind `Repetition`, fix: one copy): the same word twice in a row, separated only by
  spaces, when it is on a closed list of postpositions, particles and auxiliaries that never repeat grammatically:
  का की के में से को ने पर है हैं था थी थे और या तो भी ही. The list lives in one file, marked provisional pending
  native review (#3). Any word not on it is never flagged for repetition.
- **G4. Consistency rules** (owner decision 1), each over the whole set of paragraphs the engine checks:
  - **Full stop vs danda** (kind `Style`): sentence ends after Devanagari text, counted as `।` or `.`. A mark counts
    as a sentence end before whitespace, before a Devanagari letter (`है।वह`) and at the end of the paragraph;
    `sentences.ts`'s `SENTENCE_END` misses the last two, so the engine has its own small pattern. A `.` after a
    known abbreviation (a short provisional list: डॉ प्रो श्री सं पृ ई etc., marked provisional) or inside a locked
    span is not a sentence end. Fix: the majority form.
  - **Spelling variants** (kind `Variant`): Devanagari words grouped by `variantKey` (the #41 fold, see Calls).
    Counts are occurrences, not distinct words. Within a group the majority spelling must clearly beat all other
    spellings together; then every other spelling's occurrences are flagged with the majority spelling as the fix. The suggestion is always a spelling the writer
    already used in the same document, never one Kashiro invents.
  - **Digits** (kind `Style`): whole numbers written only in Devanagari digits (०–९) vs only in Western digits
    (0–9). The fix converts digit by digit. Only a standalone number token: no separators, decimals, signs or
    adjacent letters, and no lock overlapping it other than a lock that is exactly the number itself (so a digit in a
    URL, code, quote or identifier is never offered). Bare numbers are already fact-locked (`factLock.ts`), so these
    cards behave like any flag on locked text: review, ranked under "More", no "ignore this rule", and skipped by the
    accept-all CLI (`session.touchesLocked`). No shared session code changes for them.
  - **"Clearly prefers"** (my call): the majority form occurs at least 3 times and at least twice as often as the
    minority. Otherwise (a tie, 2 vs 1, 5 vs 3) nothing is flagged. One shared helper decides it for all three rules.
  - Message names both counts, e.g. "This document ends 9 sentences with । and 2 with .".
- **G5. Never damage, same as every engine.** No candidate is produced inside a locked span (except the digit rule's
  own number lock, G4) or across a grapheme-cluster boundary (the existing guard rejects it anyway). Candidates are
  ordinary `Candidate`s (`source: 'rules'`, id scheme `${paraId}:${start}:${end}:${kind}`), so tiers, the
  accept-all CLI and the trust gates handle them with no change to shared code.
- **G6. Trust suite coverage.** Synthetic Hindi documents (`.txt`, `.md`, `.docx`) are added to the trust corpus via
  `trust/make_corpus.py`, exercising every rule, locked numbers and URLs inside Hindi text, and verse dandas. They
  are marked provisional: the native-reviewed corpus is #3. The trust run applies every single-replacement unlocked
  fix (including consistency swaps); that is intended, and the corpus is judged by the existing damage gates
  (fact locks, invisible characters, docx skeleton), not by being clean afterwards. Exact candidates are asserted in
  the engine's own tests.

## Non-goals

- A Hindi dictionary, spell checking, morphology, grammar (agreement, gender), names for a caseless script.
- A document-language setting; Marathi and Nepali keep using this engine (owner 2026-11-05) with the same rules.
- The pipe used as a danda (`है |`): common, but `|` is also table and choice syntax. Now handled: see `docs/superpowers/specs/2026-12-09-pipe-as-danda-design.md`.
- Chandrabindu vs anusvara as its own rule beyond what `variantKey` already folds (see "Calls" below).
- Translating engine messages (an i18n question for every engine).
- Any change to English behaviour or to the trust policy.

## Anti-goals (a failure even if it works)

- A suggestion on a clean, consistent Hindi document.
- Flagging Hindi reduplication (धीरे धीरे) or any word not on the G3 list as a repetition.
- Suggesting a spelling, digit form or full stop the document does not already use as its majority.
- Any Hindi fix applied without a click, or starting ticked.
- Touching a URL, email, code, quote, identifier or other locked text (beyond a number that is its own lock).
- Any English test, tier or trust result changing.

## Constraints

- `src/engine` stays pure TypeScript (Node and browser). Offsets are UTF-16, end-exclusive. NFC is used for
  matching only and never written back: the engine reads `original` from the paragraph text as written.
- One file per rule under `src/engine/hindi/`; each regex a named constant with a one-line example; no
  backtracking-prone patterns. The engine adds nothing measurable to the 300 ms / 1,500-word budget.
- Word lists and Hindi messages are marked provisional pending native review (#3, #4).
- Tests through the engine's `check()` with exact inputs and outputs from this spec; `npm run trust` before review;
  low-memory PC: one test command at a time.
- Work lands on `v1.0-dev`, not released.

## Approaches considered

- **Own TypeScript rules (chosen).** Small, offline, runs in Node and the browser, every rule testable on its own.
- **Harper with Hindi rules.** Harper is English-only and takes no outside rules.
- **LanguageTool.** No Hindi rules, and a Java server breaks the offline desktop and web builds.
- **hindi-hunspell.** A spelling dictionary only (no rules), archived since 2017, likely GPL; dictionaries are out of
  scope for this step.

## Calls I made (for the owner to check)

- **Thresholds** for "clearly prefers": majority ≥ 3 and ≥ 2× the minority.
- **Kinds:** errors are `Punctuation` / `Repetition` (correctness); consistency flags are `Style` / `Variant` (the
  style category), so they read as choices, not mistakes. No new kind labels.
- **Variant folds and meaning pairs.** `variantKey` folds the optional nukta, chandrabindu → anusvara and half न →
  anusvara. Some folded pairs are different words (ज़रा "a little" / जरा "old age", फ़न / फन, ख़ाना / खाना, हँस / हंस).
  Because a consistency flag only fires when both spellings appear in one document with a clear majority, and is
  always review, a wrong suggestion costs a click, never text. To keep such cards rare, a small provisional
  "different words" list (the pairs above) is never grouped, and the card message says "if this is the same word".
- **`variantKey` and `switchesVariant` move** together from `src/engine/llm/spellingVariants.ts` to
  `src/engine/hindi/variants.ts`; `llm/guard.ts` (its only importer) imports from there. No behaviour change for #41.
- **Digit cards land under "More"** like every flag on locked text, rather than exempting them in shared code: a
  number is a fact, and digit style is the least important of these rules.
- **Two dandas** stay one card with two choices; the CLI skipping it is correct.
- **Two-danda fix order:** `॥` first, since `।।` is most often typed for the verse end.

## Left to the builder

- Whether the consistency rules share one counting pass or each count their own (prefer the plain version).
- Task order. *My call:* engine skeleton + registry (with a test that a Devanagari paragraph is no longer "Not
  checked"), then G2, G3, G4 (shared threshold helper first), then G6 trust corpus, then the #1 progress comment.
