# Hindi Engine (first rules) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A dictionary-free Hindi engine registered for Devanagari, so Hindi documents get punctuation, doubled-word and consistency suggestions instead of "Not checked".

**Architecture:** One file per rule under `src/engine/hindi/`, each a pure function from paragraphs (+ locks) to `Candidate[]`; `hindiEngine.ts` combines them behind `LanguageEngine` and is added to `createScriptEngines()`. Shared tier/session code is not changed: Hindi's existing `layoutOnly` trust policy makes every candidate review.

**Tech Stack:** TypeScript, Vitest, Python (trust corpus generator).

**Spec:** `docs/superpowers/specs/2026-12-08-hindi-engine-design.md`

## Global Constraints

- `src/engine` is pure TypeScript: no `fs`, `Buffer`, DOM or Tauri imports.
- Offsets are UTF-16, end-exclusive. NFC for matching only, never written back: `original` is always `text.slice(start, end)` of the paragraph as written.
- Every candidate: `source: 'rules'`, id `${paraId}:${start}:${end}:${kind}`, `replacements` as specified per rule.
- No candidate inside a locked span (`shared.locked`), except the digit rule's number that is exactly its own lock.
- Each regex a named constant with a one-line comment and example; no backtracking-prone patterns.
- Word lists (G3 list, abbreviations, different-word pairs) carry a `// Provisional pending native review (#3).` comment.
- Kinds: `Punctuation`, `Repetition`, `Style`, `Variant` only (no new labels).
- Thresholds: majority ≥ 3 and ≥ 2× the minority (sum of all minorities).
- No English behaviour change; `variantKey`/`switchesVariant` move without behaviour change.
- Tests: `npx vitest run <file>` one at a time (low-memory PC); `npm run test:changed` before each commit; `npm run trust` before the final review.
- Commits: `type(scope): summary (#1)`; no AI attribution; work on `v1.0-dev`, do not push without the owner's OK.

## Review Focus

1. Verse text: lines starting with `।` or `॥`, and `॥ १ ॥` style verse numbers — no punctuation flags, and the digits inside are standalone numbers only if they match the digit rule (pinned in Task 2 and Task 5 tests).
2. Hindi text with an embedded URL / email / quoted text containing `।` or digits — nothing flagged inside them (Task 2, Task 5 tests).
3. Combining marks: a danda after a word ending in a matra or virama (`कि ।`, `जगत् ।`) — the space removal must keep the mark (Task 2 test).
4. A mixed Hindi/English document where English is the majority — Hindi paragraphs are set aside and the Hindi engine never runs; English results unchanged (Task 6 test).
5. Reduplication next to a listed word: `धीरे धीरे से` and `कभी कभी` — no Repetition flag; `में में` across a line break — not flagged (only spaces between) (Task 3 test).

---

### Task 1: Engine skeleton, candidate helper, registry, variant move

**Files:**
- Create: `src/engine/hindi/hindiEngine.ts`, `src/engine/hindi/candidate.ts`, `src/engine/hindi/variants.ts`
- Delete: `src/engine/llm/spellingVariants.ts` (contents move to `hindi/variants.ts`)
- Modify: `src/engine/llm/guard.ts:5` (import path), `src/engine/scriptEngines.ts`
- Test: `tests/engine/hindi/hindiEngine.test.ts`; move any existing `spellingVariants` test to `tests/engine/hindi/variants.test.ts` with its import updated

**Interfaces:**
- Produces:
  - `createHindiEngine(): LanguageEngine` — capabilities `{ id: 'hi', proofreads: true, variants: [], hasCase: false, script: 'Devanagari', language: 'hi', trust: { zeroClick: true, safeKinds: 'layoutOnly', ticks: 'none' } }`; `check` returns `{ found, uncheckedParagraphs: [] }` (found sorted with `byPosition` from `sessionTypes`); `addWords` resolves with no effect.
  - `hindiCandidate(p: Paragraph, span: Span, replacements: string[], kind: string, message: string): Candidate` in `candidate.ts`.
  - `overlapsAny(span: Span, locks: readonly Span[] | undefined): boolean` in `candidate.ts`.
  - `variantKey(word: string): string`, `switchesVariant(original: string, rewrite: string): boolean` in `variants.ts` (unchanged bodies).
  - `createScriptEngines()` returns `new Map([['Devanagari', createHindiEngine()]])`.

- [ ] **Step 1: Write failing tests**: capabilities equal the object above; `check` on `[{ id: 0, text: 'यह एक परीक्षण है।' }]` returns `found: []`; `createScriptEngines().get('Devanagari')!.capabilities.id === 'hi'`; a `CheckSession.start([{id:0,text:'यह एक परीक्षण है।'}], opts, { scriptEngines: createScriptEngines() })` session no longer reports paragraph 0 as not checked (use the same "not checked" reader `otherScriptSession.test.ts` uses).
- [ ] **Step 2: Run** `npx vitest run tests/engine/hindi/hindiEngine.test.ts` — FAIL (module missing).
- [ ] **Step 3: Implement** the three files, move variant code, update `guard.ts` import and the registry. `check` calls rules added in later tasks; for now it returns none.
- [ ] **Step 4: Run** the test file, then `npx vitest run tests/engine/languageEngine.test.ts tests/engine/otherScriptSession.test.ts` and the moved variants test. Any existing test that assumed an empty registry (search `createScriptEngines` in `tests/`) is updated to the new expectation, with the reason in the commit body. Expected: PASS.
- [ ] **Step 5:** `npm run test:changed`, then commit `feat(hindi): register a Hindi engine for Devanagari (#1)`.

### Task 2: Punctuation errors (G2)

**Files:**
- Create: `src/engine/hindi/dandaSpacing.ts`
- Modify: `src/engine/hindi/hindiEngine.ts`
- Test: `tests/engine/hindi/dandaSpacing.test.ts`

**Interfaces:**
- Consumes: `hindiCandidate`, `overlapsAny` (Task 1).
- Produces: `findDandaSlips(p: Paragraph, locked: readonly Span[] | undefined): Candidate[]`, kind `Punctuation`.

Messages (exact): space before — `"No space before ।."` (use the actual mark, `।` or `॥`); missing space after — `"Add a space after ।."`; two dandas — `"Two । in a row: use ॥ for a verse end, or one ।."`

- [ ] **Step 1: Write failing tests** (span → replacements):
  - `'वह घर गया ।'` → span covers `' ।'` (start 10, end 12), replacements `['।']`.
  - `'वह आया  ॥'` → span over both spaces and `॥`, replacements `['॥']`.
  - `'जगत् ।'` → replacements `['।']`, `original` is `' ।'` (virama kept, outside span).
  - `'है।वह आया'` → span `{start: 2, end: 3}` (the `।`), replacements `['। ']`.
  - `'है।।'` → span over `'।।'`, replacements `['॥', '।']`.
  - No flags: `'है।।।'`, `'।  श्लोक'` (line start), `'है। वह'`, `'है।\nवह'`, `'है।'` with `locked: [{start:0,end:3}]`, `'see https://x.in/a ।b'` where the URL span is locked and the `।` is inside it.
- [ ] **Step 2: Run** `npx vitest run tests/engine/hindi/dandaSpacing.test.ts` — FAIL.
- [ ] **Step 3: Implement**. Named regexes: `SPACE_BEFORE_DANDA` (`/(?<=[\p{sc=Deva}\p{M}"”’)])[ \t]+([।॥])/gu`, example `"है ।"`), `NO_SPACE_AFTER_DANDA` (`/([।॥])(?=\p{sc=Deva})/gu`, `"है।वह"` — exclude when the following char is `।`/`॥`), `DOUBLE_DANDA` (`/(?<!।)।।(?!।)/gu`, `"है।।"`). Skip any match overlapping a lock. Wire into `check`.
- [ ] **Step 4: Run** the test file — PASS.
- [ ] **Step 5:** `npm run test:changed`; commit `feat(hindi): danda spacing and double danda (#1)`.

### Task 3: Doubled function words (G3)

**Files:**
- Create: `src/engine/hindi/doubledWords.ts`, `src/engine/hindi/wordLists.ts`
- Modify: `src/engine/hindi/hindiEngine.ts`
- Test: `tests/engine/hindi/doubledWords.test.ts`

**Interfaces:**
- Produces: `NEVER_DOUBLED: ReadonlySet<string>` = का की के में से को ने पर है हैं था थी थे और या तो भी ही (in `wordLists.ts`); `findDoubledWords(p: Paragraph, locked): Candidate[]`, kind `Repetition`, message `"“X” twice in a row."` (X = the word).

- [ ] **Step 1: Write failing tests**:
  - `'वह घर में में गया'` → span covers `'में में'` (start 6, end 13), replacements `['में']`.
  - `'यह है  है'` (two spaces) → replacements `['है']`.
  - No flags: `'धीरे धीरे से'`, `'कभी कभी'`, `'बार बार'`, `'में\nमें'`, `'में में'` with the second word locked, `'मेंमें'`.
  - Comparison is after NFC, but `original` is the paragraph slice: a decomposed `में` twice is flagged and `original` equals the input slice.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**: tokenise Devanagari words with `DEVANAGARI_WORD` (`/[\p{sc=Deva}\p{M}]+/gu`, example `"में"`, excluding `।॥` and digits); flag consecutive equal words (NFC) on the list whose gap is only `[ \t]+`. Wire into `check`.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5:** `npm run test:changed`; commit `feat(hindi): doubled postpositions and particles (#1)`.

### Task 4: Clear-majority helper and full stop vs danda (G4)

**Files:**
- Create: `src/engine/hindi/majority.ts`, `src/engine/hindi/sentenceEnds.ts`
- Modify: `src/engine/hindi/wordLists.ts`, `src/engine/hindi/hindiEngine.ts`
- Test: `tests/engine/hindi/majority.test.ts`, `tests/engine/hindi/sentenceEnds.test.ts`

**Interfaces:**
- Produces:
  - `clearMajority<T>(counts: ReadonlyMap<T, number>): T | undefined` — the form whose count ≥ 3 and ≥ 2 × (sum of all other counts); else `undefined`. Also undefined with fewer than two forms present.
  - `HINDI_ABBREVIATIONS: ReadonlySet<string>` = डॉ प्रो श्री सं पृ ई (wordLists.ts).
  - `findSentenceEndMix(paras: readonly Paragraph[], locked: ReadonlyMap<number, Span[]>): Candidate[]`, kind `Style`, message `"This document ends N sentences with । and M with .."` (N, M the counts; order: majority mark first).

- [ ] **Step 1: Write failing tests** for `clearMajority`: `{a:9,b:2}` → a; `{a:3,b:1}` → a; `{a:2,b:1}` → undefined; `{a:5,b:3}` → undefined; `{a:4,b:2}` → a; `{a:6,b:2,c:2}` → undefined; `{a:7,b:2,c:1}` → a; `{a:9}` → undefined.
- [ ] **Step 2: Write failing tests** for `findSentenceEndMix`: 9 paragraphs `'वह आया।'` + 2 `'वह गया.'` → 2 candidates on the `.` (span length 1), replacements `['।']`; the reverse (9 `.`, 2 `।`) → replacements `['.']`; a paragraph-final mark and `'है.वह'` both count; `'डॉ. शर्मा आए।'` counts only the `।`; `'मूल्य 2.5 है।'` (locked number) counts only `।`; `'Hello.'` (Latin before) not counted; 5 vs 3 → none.
- [ ] **Step 3: Run** both files — FAIL.
- [ ] **Step 4: Implement**. `SENTENCE_END_MARK` regex (`/(?<=[\p{sc=Deva}\p{M}])[।.](?=\s|\p{sc=Deva}|$)/gu`, example `"है।"`); skip a `.` whose preceding Devanagari word is in `HINDI_ABBREVIATIONS`, and any mark in a lock. Wire into `check` (over all paras).
- [ ] **Step 5: Run** — PASS.
- [ ] **Step 6:** `npm run test:changed`; commit `feat(hindi): flag the minority sentence end, । or . (#1)`.

### Task 5: Spelling-variant and digit consistency (G4)

**Files:**
- Create: `src/engine/hindi/variantMix.ts`, `src/engine/hindi/digitMix.ts`
- Modify: `src/engine/hindi/wordLists.ts`, `src/engine/hindi/hindiEngine.ts`
- Test: `tests/engine/hindi/variantMix.test.ts`, `tests/engine/hindi/digitMix.test.ts`

**Interfaces:**
- Consumes: `clearMajority` (Task 4), `variantKey` (Task 1), `DEVANAGARI_WORD` (export it from `doubledWords.ts` in Task 3 or move it to `wordLists.ts`).
- Produces:
  - `DIFFERENT_WORDS: ReadonlySet<string>` — NFC words never grouped: ज़रा जरा फ़न फन ख़ाना खाना हँस हंस.
  - `findVariantMix(paras, locked): Candidate[]`, kind `Variant`, message `"This document spells it “MAJ” N times and “MIN” M times. Use “MAJ” if this is the same word."`
  - `findDigitMix(paras, locked): Candidate[]`, kind `Style`, message `"This document writes N numbers in DESC digits and M in OTHER digits."` with DESC/OTHER ∈ `Devanagari` / `Western`.

- [ ] **Step 1: Write failing tests** for variants: `हिंदी` ×4 + `हिन्दी` ×1 across paragraphs → one candidate on `हिन्दी`, replacements `['हिंदी']`; `जरूर`×6 + `ज़रूर`×2 → 2 candidates, both `['जरूर']`; `जरा`×5 + `ज़रा`×1 → none (different words); `हिंदी`×2 + `हिन्दी`×1 → none; a minority word inside a lock → not flagged and not counted; `कि`/`की` never grouped (5 + 1 → none).
- [ ] **Step 2: Write failing tests** for digits: 3 paragraphs `'कक्षा १२ में'`, `'पृष्ठ ४५'`, `'वर्ष २०२४'` + `'अध्याय 7'` → one candidate on `7`, replacements `['७']`; reverse majority → `'१२'` → `['12']`; not counted or flagged: `'४5'`, `'2.5'`, `'1,200'`, `'v2'`, a digit in a locked URL `https://x.in/7`, `'-3'`; 2 vs 1 → none.
- [ ] **Step 3: Run** both files — FAIL.
- [ ] **Step 4: Implement**. `variantMix`: group NFC Devanagari words (not in `DIFFERENT_WORDS`, not overlapping a lock) by `variantKey`; skip groups with one spelling; `clearMajority` on spelling counts. `digitMix`: `STANDALONE_NUMBER` (`/(?<![\p{L}\p{N}\p{M}.,\-\/])(?:[0-9]+|[०-९]+)(?![\p{L}\p{N}\p{M}]|[.,\/][\p{N}\p{L}])/gu`, example `"१२"`); a match counts only if every lock it overlaps equals its own span exactly; fix maps digit by digit (`0`–`9` ↔ `०`–`९`, code point offset 0x0966 − 0x30). Wire both into `check`.
- [ ] **Step 5: Run** — PASS. Then `npx vitest run tests/engine/llm` (guard still passes with the moved `variantKey`).
- [ ] **Step 6:** `npm run test:changed`; commit `feat(hindi): spelling-variant and digit consistency (#1)`.

### Task 6: Session-level behaviour and trust corpus (G1, G5, G6)

**Files:**
- Modify: `trust/make_corpus.py` (add Hindi docs), `trust/README.md` (list them)
- Test: `tests/engine/hindi/hindiSession.test.ts`

**Interfaces:**
- Consumes: `createScriptEngines`, `CheckSession`, `acceptAllRules` (`cli/run.ts`).

- [ ] **Step 1: Write failing/pinning session tests** via `CheckSession.start(paras, opts, { scriptEngines: createScriptEngines() })`:
  - A Hindi document with `'वह घर गया ।'` → a decision for that candidate; its tier is `review`; `defaultTicks` leaves it unticked; nothing applied without a click (text unchanged after start).
  - A clean consistent Hindi document (5 paragraphs, all `।`, all `हिंदी`, Devanagari digits, reduplication `धीरे धीरे`) → zero Hindi candidates.
  - Digit candidate from Task 5's fixture: `session.touchesLocked(id)` is true and `acceptAllRules` leaves `7` unchanged; the danda-space fix is applied by `acceptAllRules`.
  - English-majority document with one Hindi paragraph → no candidate on the Hindi paragraph; English candidates identical to a run with an empty registry.
- [ ] **Step 2: Run** `npx vitest run tests/engine/hindi/hindiSession.test.ts` — expect PASS for pinning tests (Tasks 1–5 built the behaviour); fix any failure in the owning module, not the test.
- [ ] **Step 3: Add corpus files** in `make_corpus.py`, each with a `# Provisional synthetic Hindi, pending native review (#3).` comment: `hindi.txt` (every rule's trigger, verse lines starting with `॥`, a URL and an email inside Hindi, numbers `१२`, `2.5`, `₹1,200`), `hindi.md` (same plus inline code containing `।` and digits), `hindi.docx` (reuse `_docx_bytes`'s structure with Hindi paragraphs and a table). Register them in `main()` and the docstring list.
- [ ] **Step 4: Run** `npm run trust` — all gates PASS, including the negative control. If a gate fails on a Hindi file, the defect is in the engine (fix there, add a unit test that failed before).
- [ ] **Step 5:** `npm run test:engine`, then `npm run test:changed`; commit `test(hindi): session behaviour and Hindi trust corpus (#1)`.

### Task 7: Wrap-up

- [ ] **Step 1:** Run `/simplify` on the branch's changes since `3623c4c`; apply, re-run `npm run test:changed`, commit `chore(hindi): simplify (#1)` if anything changed.
- [ ] **Step 2:** `npm run test:release`, `npm run trust`, `npm run upgrade:check` — all PASS (one at a time).
- [ ] **Step 3:** Draft the #1 progress comment (what landed, provisional lists for #3, deferred: pipe as danda, chandrabindu rule, dictionary, names, message translation) and show it to the owner before posting; ask before pushing `v1.0-dev`.
