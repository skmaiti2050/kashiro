# Pipe as Danda (#1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Hindi engine offers `।` for a `|` typed as a danda, review-only.

**Architecture:** One more rule inside `findDandaSlips` (`src/engine/hindi/dandaSpacing.ts`), using its existing lock and overlap handling. No engine, tier or trust-policy change.

**Tech Stack:** TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-09-pipe-as-danda-design.md`

## Global Constraints

- Offered only when: Devanagari letter/mark before (not a digit); line/paragraph end, or spaces then a Devanagari letter, or a glued Devanagari letter after; exactly one `|` on that line.
- Replacement `।` (followed by space or end) or `। ` (glued to the next word); spaces before the pipe are inside the span. Kind `Punctuation`; message `Use । for a sentence end, not |.`
- Hindi `ticks: 'none'` and the trust policy are unchanged. `src/engine` stays pure TypeScript.
- Regexes: one per purpose, named constant, one-line comment with an example, no bad backtracking.
- Tests: `npx vitest run <file>` one at a time; `npm run test:changed` before each commit; `npm run trust` before review (engine change). Low-memory PC.
- Commits `type(scope): summary (#1)`, no AI attribution, on `v1.0-dev`; never push without the owner's OK.

## Review Focus

1. Menu or breadcrumb `घर | समाचार | खेल` — not offered (Task 1 test).
2. Shell pipe in a command or inline code — not offered (Task 1 test).
3. Digits around a pipe `१२ | ३४` — not offered (Task 1 test).
4. Pipe at line start `| शुरू` and a Markdown table row — not offered (Task 1 test).
5. A pipe that also has a space-before-danda neighbour — one fix only (Task 1 test: `है | ।` yields a single candidate).

---

### Task 1: The pipe rule

**Files:**
- Modify: `src/engine/hindi/dandaSpacing.ts`
- Test: `tests/engine/hindi/dandaSpacing.test.ts`, `tests/engine/hindi/hindiSession.test.ts`

**Interfaces:**
- Consumes: `findDandaSlips(p, locked)`, `DEVANAGARI_LETTER` (existing).

- [ ] **Step 1: Write failing tests** in `dandaSpacing.test.ts` with the file's helpers. Offered (assert the one candidate's `original` span and `replacements`): `'वह घर गया |'` → `[' |' → '।']`; `'वह घर गया|'` → `'।'`; `'वह गया | फिर आया।'` → `'।'` (span `' |'`); `'वह गया|फिर आया।'` → `'। '`; `'क्या आप आएँगे? हाँ | नहीं'` → offered (owner choice A). A two-line paragraph `'पहली पंक्ति |\nदूसरी पंक्ति'` → offered on line 1. Not offered: `'घर | समाचार | खेल'`; `'ls | grep'`; `'१२ | ३४'`; `'| शुरू यहाँ'`; a pipe inside a locked span. One fix: `'है | ।'` → exactly one candidate at that spot. In `hindiSession.test.ts`: a markdown table row `'| नाम | शहर |'` yields no pipe candidate; a session with `'वह घर गया |'` has the fix on the simple-fixes card or review, unticked, and applying it gives `'वह घर गया।'`.
- [ ] **Step 2: Run** `npx vitest run tests/engine/hindi/dandaSpacing.test.ts` — FAIL on the offered cases only.
- [ ] **Step 3: Implement** a named regex `PIPE_AS_DANDA` (comment with example `"गया |"`) and a one-pipe-per-line check; add matches through the existing `add` after the current three rules, so an earlier danda fix wins an overlap.
- [ ] **Step 4: Run** both test files, then `npx vitest run tests/engine/hindi` — PASS.
- [ ] **Step 5:** `npm run test:changed`; commit `feat(hindi): offer । for a pipe typed as a danda (#1)`.

### Task 2: Wrap-up

- [ ] **Step 1:** `/simplify` on the change; `npm run test:changed`; commit if changed.
- [ ] **Step 2:** `npm run test:engine`, then `npm run trust` (one at a time).
- [ ] **Step 3:** Update the spec non-goal line in `docs/superpowers/specs/2026-12-08-hindi-engine-design.md` to point to this design; draft the #1 progress comment (tick "Pipe typed as a danda"). Show it to the owner before posting; ask before pushing.
