# Report Only Recognised Foreign Sentences Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop reporting jargon-heavy English sentences as "not English" (#40 part 3).

**Architecture:** `CheckSession.start` passes `uncheckedPassages` a filtered copy of the foreign sentences: only those
also found in `ctx.otherLatinSentences` or `ctx.romanisedSentences`. `foreignSentences` itself, and every tier rule
that reads it, is unchanged.

**Tech Stack:** TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-17-report-only-recognised-foreign-design.md`

## Global Constraints

- Only the "not checked" report changes; no flag, tier or tick changes (spec anti-goal).
- `MIN_REPORTED_FOREIGN_WORDS` stays 3.
- `src/engine` stays pure TypeScript (no fs/DOM/Tauri).
- Commit messages: `type(scope): summary`, referencing `#40`.

## Review Focus

- A paragraph with a recognised French sentence *and* a jargon sentence: only the French one is reported (Task 1, test 3).
- Ticks inside a jargon sentence that is still in `foreignSentences`: still never auto-fixed (Task 1, test 4).
- A non-English proofreader (Hindi document): passages unchanged; its `foreignSentences` is empty today, so the filter
  is a no-op there. Existing `otherScriptSession` tests cover it.

---

### Task 1: Filter the reported foreign sentences

**Files:**
- Modify: `src/engine/otherLanguage.ts` (add the function next to `findOtherLatinSentences`)
- Modify: `src/engine/session.ts:156` (the `uncheckedPassages` call)
- Modify: `tests/engine/otherScriptSession.test.ts:82-90` (see Step 2)
- Test: `tests/engine/otherLanguage.test.ts` (new `describe` block)

**Interfaces:**
- Produces: `findRecognisedForeignSentences(foreign: ReadonlyMap<number, Span[]>, recognised: ReadonlyArray<ReadonlyMap<number, Span[]> | undefined>): Map<number, Span[]>`
  — keeps each foreign span whose exact `start`/`end` appears in any of the `recognised` maps for that paragraph.
  Exact match is safe: all three maps come from the same `sentenceSpans` boundaries.

- [ ] **Step 1: Write the failing tests** in `tests/engine/otherLanguage.test.ts`, `describe('only recognised languages are reported as not checked (#40)')`, using `CheckSession.start(paras, opts, { linter })` like the existing "Reportees" test:

  1. Jargon is not reported. `const jargon = 'Gamification widgets surface Reportees leaderboards for upsell cohorts.'`
     Precondition first: `expect(findForeignSentences(s.candidates(), new Map([[0, jargon]])).get(0)).toHaveLength(1)` —
     if this fails, the sentence isn't foreign today; pick a jargon sentence that is (more than half its words flagged,
     no command words like `kubectl`) and say so in the report. Then `expect(s.uncheckedPassages()).toEqual([])`.
  2. French is reported: `'Je ne sais pas où est la gare.'` →
     `[[0, 'otherLanguage', 'Je ne sais pas où est la gare.']]` (paraId, kind, sliced text).
  3. Mixed paragraph `'Je ne sais pas où est la gare. ' + jargon` → only the French sentence is reported.
  4. Jargon sentence stays protected: `expect(s.outcomes().filter((o) => o.auto)).toEqual([])` for the jargon paragraph.
  5. Romanised Bengali `'ami kal school te jabo.'` → reported once as `'otherLanguage'`. (Needs the romanised model;
     follow the setup of the existing romanised tests in this file.)

- [ ] **Step 2: Update the #29 test** in `tests/engine/otherScriptSession.test.ts`: replace `"C'est la vie, mon ami."`
  with `'Je ne sais pas où est la gare.'` in both the input and the expected passage. Reason (put it in the commit
  body): `isOtherLatinSentence("C'est la vie, mon ami.")` is false (`mon` was dropped from the markers), so under
  this spec it is no longer reported. This is an intended behaviour change, not a dodge.

- [ ] **Step 3: Run and see tests 1 and 3 fail**

  Run: `npx vitest run tests/engine/otherLanguage.test.ts tests/engine/otherScriptSession.test.ts`
  Expected: test 1 and 3 FAIL (jargon reported); 2, 4, 5 and the updated #29 test PASS.

- [ ] **Step 4: Implement** `findRecognisedForeignSentences` in `otherLanguage.ts` with a one-line doc comment
  (`// #40: a sentence the checker doesn't know is only reported when we can name its language`), and in `session.ts`
  pass `findRecognisedForeignSentences(setup.foreignSentences, [ctx.otherLatinSentences, ctx.romanisedSentences])`
  to `uncheckedPassages`. Update the `uncheckedPassages` doc comment: "the foreign sentences setup already found"
  → "the recognised foreign sentences".

- [ ] **Step 5: Run the tests**

  Run: `npx vitest run tests/engine/otherLanguage.test.ts tests/engine/otherScriptSession.test.ts tests/engine/session.test.ts tests/engine/llm/select.test.ts`
  Expected: all PASS, no warnings or stray logs.

- [ ] **Step 6: Gates**

  Run: `npm run test:changed`, then `npm run test:engine`, then `npm run trust`.
  Expected: all green.

- [ ] **Step 7: Commit**

  ```bash
  git add src/engine/otherLanguage.ts src/engine/session.ts tests/engine/otherLanguage.test.ts tests/engine/otherScriptSession.test.ts docs/superpowers/specs/2026-12-17-report-only-recognised-foreign-design.md docs/superpowers/plans/2026-12-17-report-only-recognised-foreign.md
  git commit -m "fix(engine): report only recognised foreign sentences as not checked (#40)"
  ```
