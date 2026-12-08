# Other Latin-script Sentences (#40 part 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** French, Spanish, German, Portuguese and Italian sentences are never offered for "Convert to Hindi" and their words never reach the Indian-language card.

**Architecture:** A pure sentence check, `isOtherLatinSentence`, built on closed marker-word lists per language, plus a filter applied in `convertibleSentences` and `findOtherLanguageWords`. Protection guards in `tiers.ts` are untouched. A measurement script proves it does not catch romanised Indian sentences.

**Tech Stack:** TypeScript, Vitest, tsx scripts.

**Spec:** `docs/superpowers/specs/2026-12-08-other-latin-sentences-design.md`

## Global Constraints

- `src/engine` is pure TypeScript: no `fs`, `Buffer`, DOM or Tauri imports.
- Lists are named constants with a one-line comment, marked `// Provisional pending native review.`
- Marker lists exclude words common in romanised Indian languages (se, me, de, la, na, no, to, hai, ki, ke, te, ho, pe, par, kar…) and in English (a, an, in, on, is, are, the, for, me, us).
- Rule: true when one language has ≥ 2 marker words, or 1 marker word plus an accented Latin letter (U+00C0–U+00FF except × ÷) in the sentence; always false under 3 words (count with `countWords` from `src/engine/otherLanguage.ts`).
- `tiers.ts` guards (`foreignSentences`, `romanisedSentences`) unchanged: the filter only removes offers.
- Gate: ≤ 0.5% of Dakshina **test**-split romanised sentences per language caught; 0 trust-corpus/reference English sentences caught; ≥ 90% of ≥ 20 hand-written sentences per language (fr, es, de, pt, it) caught, including unaccented ones.
- Tests: `npx vitest run <file>` one at a time; `npm run test:changed` before each commit; `npm run trust` before the final review. Low-memory PC: one command at a time.
- Commits `type(scope): summary (#40)`, no AI attribution, on `v1.0-dev`, never push without the owner's OK. Dakshina CSV downloads to the scratchpad only (sha256 pinned in deps/assets.json, id `dakshina`).

## Review Focus

1. Hinglish with English function words ("kal meeting hai but main late hoon") — not caught (Task 1 test).
2. English sentence with a loanword and accent ("We met at the café for a rendezvous") — not caught (Task 1 test).
3. Mixed paragraph: one Spanish sentence next to a romanised Hindi sentence — only the Hindi one is offered (Task 2 test).
4. Spanish/French sentence with an apostrophe or capitalised start ("C'est la vie", "Estoy…") — caught; case and NFC do not matter (Task 1 test).
5. Two-word foreign phrase ("Muy bien.") — not caught (under 3 words) and therefore still offered only if the existing signals say so (Task 1 test pins false).

---

### Task 1: The sentence check and marker lists

**Files:**
- Create: `src/engine/otherLatin.ts`, `src/engine/otherLatinWords.ts`
- Test: `tests/engine/otherLatin.test.ts`

**Interfaces:**
- Produces: `isOtherLatinSentence(sentence: string): boolean` (otherLatin.ts); `OTHER_LATIN_MARKERS: Readonly<Record<'french' | 'spanish' | 'german' | 'portuguese' | 'italian', ReadonlySet<string>>>` (otherLatinWords.ts).

- [ ] **Step 1: Write failing tests** — `it.each` true: `"C'est la vie, mon ami, je suis très content."`, `'Estoy muy contento hoy con mis amigos.'`, `'Ich bin heute sehr glücklich und müde.'`, `'Eu estou muito feliz hoje com você.'`, `'Oggi sono molto felice con gli amici.'`, `'Estoy muy contento hoy'` (no accents). False: `'main ghar se aa raha hoon'`, `'kal meeting hai but main late hoon'`, `'mujhe tumse milna hai na'`, `'We met at the café for a rendezvous.'`, `'The quick brown fox jumps over the lazy dog.'`, `'Muy bien.'`, `''`. Plus: uppercase `'ESTOY MUY CONTENTO HOY'` → true; a decomposed `é` sentence behaves like the precomposed one.
- [ ] **Step 2: Run** `npx vitest run tests/engine/otherLatin.test.ts` — FAIL (module missing); keep the output for the report.
- [ ] **Step 3: Implement** the lists (start from the spec's G2 examples, 15–30 words each, obeying the exclusions) and the check (words via the `WORD` pattern semantics of `countWords`, lowercased + NFC; accent test `ACCENTED_LATIN = /[À-ÖØ-öø-ÿ]/u` after NFC, example `"très"`).
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5:** `npm run test:changed`; commit `feat(language): recognise French, Spanish, German, Portuguese and Italian sentences (#40)`.

### Task 2: Keep them out of conversion and the card

**Files:**
- Modify: `src/engine/xlit/convertible.ts`, `src/engine/otherLanguage.ts` (`findOtherLanguageWords`)
- Test: `tests/engine/sessionConversions.test.ts` (or the existing convertible test file), `tests/engine/otherLanguage*.test.ts` (the file that tests `findOtherLanguageWords`)

**Interfaces:**
- Consumes: `isOtherLatinSentence` (Task 1).
- Produces: `withoutOtherLatin(sentences: ReadonlyMap<number, Span[]>, paraText: ReadonlyMap<number, string>): Map<number, Span[]>` in `src/engine/otherLanguage.ts` (drops spans whose text `isOtherLatinSentence`; drops empty entries).

- [ ] **Step 1: Write failing tests**:
  - Session conversion: a document with paragraphs `'Estoy muy contento hoy con mis amigos.'` and `'kal hum bazaar gaye the.'` → `convertibleSentences` lists only the second; the same with the French and German sentences from Task 1.
  - Mixed paragraph `'kal hum bazaar gaye the. Estoy muy contento hoy con mis amigos.'` → only the first sentence is offered.
  - Card: `findOtherLanguageWords` gets the flags of a Spanish sentence (`foreignSentences` covering it) → none of its words returned; flags of `'dhaba te ate makki di roti'` still return their romanised words.
  - Guard unchanged: in the Spanish document, no candidate in that sentence is tier `safe` (same as before; assert via the session's tiers).
- [ ] **Step 2: Run** each test file — FAIL.
- [ ] **Step 3: Implement**: in `convertibleSentences`, pass the span set (`romanised` ∪ `foreign` ∪ `flagged`) through the filter before building words (filter per sentence text); in `findOtherLanguageWords`, skip a flag whose sentence (found with `sentenceSpans`) `isOtherLatinSentence` — or take an extra `paraText` argument via `decisions.ts`'s caller; pick the one with the smaller signature change and say which.
- [ ] **Step 4: Run** the files, then `npx vitest run tests/engine/xlit tests/engine/decisions.test.ts` — PASS.
- [ ] **Step 5:** `npm run test:changed`; commit `fix(language): never offer French or Spanish sentences for Hindi conversion or the Indian-language card (#40)`.

### Task 3: Measured gate

**Files:**
- Create: `scripts/measure-other-latin.ts`, `tests/fixtures/otherLatinSentences.ts`
- Modify: `src/engine/otherLatinWords.ts` (only if the gate fails: remove offending markers)
- Test: `tests/engine/otherLatinGate.test.ts`

**Interfaces:**
- Consumes: `isOtherLatinSentence`; `parseDataset`, `splitOf`, `LANGUAGE_CODES` from `scripts/build-romanised.ts`.

- [ ] **Step 1: Fixtures**: ≥ 20 everyday hand-written sentences per language (fr, es, de, pt, it), at least 5 per language without accents; header comment `// Hand-written, provisional pending native review (#40).`
- [ ] **Step 2: Write the test** `otherLatinGate.test.ts`: per language ≥ 90% of fixtures true; every sentence (`sentenceSpans`) of the trust corpus `.txt`/`.md` inputs generated by `trust/make_corpus.py`'s English content and of `trust/reference/*.md|*.txt` → false. Run — expect FAIL until lists are good, or PASS if Task 1's lists already meet it.
- [ ] **Step 3: Script** `npx tsx scripts/measure-other-latin.ts <google-dakshina.csv>`: for each of the ten languages, the test split's romanised sentences, the share where `isOtherLatinSentence` is true, printed as a table; exits non-zero if any share > 0.5%. Usage line in the file header like `measure-other-language.ts`.
- [ ] **Step 4: Download** Dakshina to the scratchpad, verify sha256 `8886730d2c020f8e7cceb784ede2b22e1472c4cacaa0ae79af514ff7cf7c5cf3`, run the script. If a language exceeds 0.5%, print the marker words responsible, remove them from the lists (re-run Task 1 and 2 tests), repeat. Record the final table in the task report. Delete the CSV afterwards (D: is low on space) and say so.
- [ ] **Step 5:** `npm run test:changed`; commit `test(language): gate other-Latin detection on Dakshina and hand-written sentences (#40)`.

### Task 4: Wrap-up

- [ ] **Step 1:** `/simplify` on the changes; apply; `npm run test:changed`; commit if changed.
- [ ] **Step 2:** `npm run test:engine`, then `npm run trust` (one at a time).
- [ ] **Step 3:** Draft the #40 progress comment (what landed, the gate table, what stays open: jargon vs foreign, hiding flags, word-level). Show it to the owner before posting; ask before pushing `v1.0-dev`.
