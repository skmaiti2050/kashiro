# Vetted Typo Ticks (#5) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Six vetted typos (teh, neccessary, succesful, apparantly, knowlege, responsability) start ticked on the simple-fixes card.

**Architecture:** A hand-listed table in `src/engine/wordlists/typos.ts`, consulted by `startsTicked` in `src/engine/defaultTicks.ts` as a second closed list next to slip doublings. `tiers.ts` is unchanged: the table only decides ticking for fixes already on the card.

**Tech Stack:** TypeScript, Vitest, Harper (harper.js).

**Spec:** `docs/superpowers/specs/2026-12-09-vetted-typo-ticks-design.md`

## Global Constraints

- Table entries, exactly: `teh → the`, `neccessary → necessary`, `succesful → successful`, `apparantly → apparently`, `knowlege → knowledge`, `responsability → responsibility`.
- Ticked only when: kind Spelling or Typo; exactly one replacement; text at the span equals the original; original is exactly a table key; replacement is exactly its fix; plus the existing guards (not opted in, engine ticks, no mention word before, clear prose sentence, not touching another fix).
- `tiers.ts` unchanged. Trust-policy value `'slipDoublings'` is renamed `'closedLists'` everywhere.
- `src/engine` stays pure TypeScript. Lists are named constants with a one-line comment.
- Tests: `npx vitest run <file>` one at a time; `npm run test:changed` before each commit; low-memory PC, one command at a time.
- Commits `type(scope): summary (#5)`, no AI attribution, on `v1.0-dev`, never push without the owner's OK.

## Review Focus

1. Sentence-start "Teh cat sat." — not ticked (capital original never reaches the card) (Task 2 test).
2. `teh` inside inline code or a command line ("run `teh --help`") — not ticked (Task 2 test).
3. "use the keyword teh here" — not ticked (mention word) (Task 2 test).
4. A typo next to another fix ("teh  cat" with a double space) — not ticked (Task 2 test).
5. A Harper upgrade changes a suggestion (e.g. `knowlege` gains a second option) — the guard test fails loudly (Task 1 test).

---

### Task 1: The table and its linter guard

**Files:**
- Create: `src/engine/wordlists/typos.ts`
- Modify: `src/engine/languageEngine.ts:15`, `src/engine/englishEngine.ts:44`, `src/engine/tiers.ts` (the `'slipDoublings'` default at ~line 63) and any other use of `'slipDoublings'` (grep)
- Test: `tests/engine/typos.test.ts`

**Interfaces:**
- Produces: `VETTED_TYPOS: ReadonlyMap<string, string>` (typo → fix) in `src/engine/wordlists/typos.ts`; `TrustPolicy['ticks']` is `'closedLists' | 'none'`.

- [ ] **Step 1: Write the failing test** `tests/engine/typos.test.ts`: `VETTED_TYPOS` has exactly the six entries above; for each variant of `['American','British','Canadian','Australian','Indian']` (one `createLinter(variant)` per variant, disposed after) and each entry, linting `` `We said ${typo} yesterday.` `` (plaintext) yields a candidate whose `original === typo`, `kind` in `['Spelling','Typo']`, `replacements` equal to `[fix]`, and `isSlipFix` true. Test name says it guards against Harper upgrades.
- [ ] **Step 2: Run** `npx vitest run tests/engine/typos.test.ts` — FAIL (module missing).
- [ ] **Step 3: Implement** the table with a header comment: why each entry is safe (not an English word, name or identifier in any variant) and how to add one (this test, all five variants, one replacement only). Rename `'slipDoublings'` → `'closedLists'` with a comment on the type: "doubled-word slips and the vetted typo table".
- [ ] **Step 4: Run** the test, then `npx vitest run tests/engine/defaultTicks.test.ts` — PASS.
- [ ] **Step 5:** `npm run test:changed`; commit `feat(ticks): vetted typo table guarded against Harper changes (#5)`.

### Task 2: Tick the table's fixes

**Files:**
- Modify: `src/engine/defaultTicks.ts` (`startsTicked` and the header comment)
- Test: `tests/engine/defaultTicks.test.ts`, `tests/engine/neverDamageCorpus.ts` (`TICK_TRUTH`)

**Interfaces:**
- Consumes: `VETTED_TYPOS` (Task 1).

- [ ] **Step 1: Write failing tests** in `defaultTicks.test.ts` using the file's `applyAllWithDefaultTicks` / `outputOf` helpers:
  - `it.each` over the six entries: `` `We said ${typo} yesterday.` `` → `ticked` contains `` `${typo} → ${fix}` ``, and the output after apply-all is `` `We said ${fix} yesterday.` ``.
  - Not ticked (each a separate case, assert the typo fix is in `unticked` or not on the card): `'Teh cat sat on the mat.'`; markdown ``'Run `teh` now.'``; `'Use the keyword teh here.'`; `'We said teh  cat.'` (double space, adjacent fix); a Hindi-engine paragraph containing `teh` (reuse the file's existing non-English pattern if present); a session with the user's tier override opting the kind in.
  - Add `TICK_TRUTH` rows: `{ input: 'We said teh yesterday.', mayTick: ['teh → the @ 8'], ticked: true }` and one per other entry in the same sentence frame; trap rows `{ input: 'Use the keyword teh here.', mayTick: [] }`.
- [ ] **Step 2: Run** `npx vitest run tests/engine/defaultTicks.test.ts` then `npx vitest run tests/engine/neverDamage.test.ts` — FAIL on the ticked cases only.
- [ ] **Step 3: Implement** in `startsTicked`: after the shared guards, a fix qualifies when `isSlipDoubling(c, text)` **or** `isVettedTypo(c)` (a small local function: kind Spelling/Typo, `VETTED_TYPOS.get(c.original) === c.replacements[0]`). Keep `followsMentionWord` and `isClearProseSentence` applying to both. Update the file's header comment to name the second list and the owner decision (#5, 2026-12-09).
- [ ] **Step 4: Run** both files, then `npx vitest run tests/engine/decisions.test.ts` — PASS.
- [ ] **Step 5:** `npm run test:changed`; commit `feat(ticks): vetted typos start ticked on the simple-fixes card (#5)`.

### Task 3: Wrap-up

- [ ] **Step 1:** `/simplify` on the changes; apply; `npm run test:changed`; commit if changed.
- [ ] **Step 2:** `npm run test:engine`, then `npm run trust` (one at a time) — no new false positives.
- [ ] **Step 3:** Draft the #5 progress comment (the six entries, the probe result that limits the table, how to add one). Show it to the owner before posting; ask before pushing `v1.0-dev`.
