# "a → an" Ticks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a lowercase "a → an" swap before a vetted word start ticked on the simple-fixes card (#6).

**Architecture:** `startsTicked` in `src/engine/defaultTicks.ts` gains one more listed set, vetted article swaps,
next to slip doublings and vetted typos. It reuses `isArticleSwap` from `tiers.ts` and `TAKES_A` / `TAKES_AN`
from `wordlists/articles.ts`.

**Tech Stack:** TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-17-a-to-an-ticks-design.md`

## Global Constraints

- Only exactly lowercase `a` → `an` may tick. `an → a` and a capital `A` never do.
- The next word must be in `TAKES_AN`. The word before `a` must not be in `TAKES_A` or `TAKES_AN`. The sentence must
  have no other Spelling/Typo flag.
- Existing tick guards still apply (clear prose, mention word, quotes).
- No changes to the word tables or to tiers. Commit `feat(engine): tick vetted a → an swaps (#6)`, no AI attribution.

## Review Focus

- "a" as a single-letter variable before a listed noun ("Let a apple count be n"): unticked only if it hits a guard.
  The reviewer should judge whether that residual risk is acceptable.
- A sentence-initial lowercase "a" after a line break in plain text ("a apple fell"): clear prose decides. The test
  pins the current outcome.

---

### Task 1: Vetted a → an swaps start ticked

**Files:**
- Modify: `src/engine/defaultTicks.ts`, `src/engine/tiers.ts` (export `isArticleSwap`), `src/engine/wordlists/articles.ts` (header comment)
- Test: `tests/engine/defaultTicks.test.ts`

**Interfaces:**
- Produces: `export function isArticleSwap(c: Candidate, text: string | undefined): boolean` (tiers.ts, unchanged body).
  In defaultTicks.ts, a private `isVettedArticleSwap(c: Candidate, text: string, sentenceHasOtherFlag: boolean): boolean`.
  How "the sentence has another flag" is learned: use `TickContext.unknownWords(paraId)` (spans of flagged words) and
  the sentence bounds the clear-prose check already uses. If those bounds are not reachable, use the sentence that
  `sentenceSpans` (src/engine/sentences.ts) gives for the fix's position.

- [ ] **Step 1: Update tests first.**
  - In the "starts no article swap ticked" `it.each`, move these to a new `it.each` "ticks a vetted a → an swap (#6)": `'Wait a hour please.'` → ticked `'a → an'`, output `'Wait an hour please.'`; `'He is a honest man.'` → `'He is an honest man.'`; `'We had chai with a apple at the dhaba.'` → `'… with an apple …'`.
  - First test: `ticked` becomes `['teh → the', 'of of → of', 'a → an']`, `unticked` `['we → We']`, output `'I think the cat of mine ate an apple. It rained today. we left early.'`.
  - Keep every other existing article case unticked as it is. Add to the "starts no article swap ticked, but offers it" list (each must still be on the card): `['Why does a equal b?', <whatever swap Harper offers, if any>]`. If Harper offers no swap for it, add it to the "ticks no article swap" list (output unchanged). Add `'Plug in a usb drive.'`, `"He said 'a apple' twice."` and `'Use the keyword a apple here.'` to "ticks no article swap".
  - Update the file's header comment: "Every a/an swap stays on the card unticked" → only lowercase "a → an" before a vetted word ticks (#6).
- [ ] **Step 2: Run** `npx vitest run tests/engine/defaultTicks.test.ts`. Expected: the new "ticks a vetted a → an swap" cases and the first test FAIL. Every "still unticked" case PASSES.
- [ ] **Step 3: Implement** `isVettedArticleSwap` and call it in `startsTicked` next to `isSlipDoubling || isVettedTypo` (the mention-word and quote guards stay after it). Update the `defaultTicks.ts` doc comment and the `articles.ts` header ("Unused since Task F8" → used for "a → an" ticks, #6).
- [ ] **Step 4: Run** the same command. Expected: all PASS, output clean.
- [ ] **Step 5: Gates.** `npm run test:changed`, then `npm run trust` (an engine change). Expected: green.
- [ ] **Step 6: Commit** the code, the tests, the spec and this plan.
