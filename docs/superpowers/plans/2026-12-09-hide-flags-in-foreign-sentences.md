# Hide Flags in Foreign Sentences Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put every rules flag inside a sentence that is both mostly flagged and recognised as French, Spanish, German, Portuguese or Italian into the `hidden` tier (#40 part 2).

**Architecture:** `englishEngine.ts` derives `otherLatinSentences` (the `findForeignSentences` spans that pass `isOtherLatinSentence`) and passes them in `TierContext`. `baseTier` returns `hidden` for a `source: 'rules'` candidate overlapping one, among its early `hidden` returns.

**Tech Stack:** TypeScript, Vitest, the Harper linter.

**Spec:** `docs/superpowers/specs/2026-12-09-hide-flags-in-foreign-sentences-design.md`

## Global Constraints

- Hidden only when **both** conditions hold: the sentence is in `findForeignSentences` **and** passes `isOtherLatinSentence`.
- Only `source: 'rules'` flags are hidden. Hygiene and LLM flags are never hidden by this rule.
- `uncheckedPassages` ("Not checked") is unchanged. Romanised Indian handling is unchanged.
- `TICK_TRUTH` and `TICK_JUDGE` inputs are never edited to make a test pass.
- `src/engine` stays pure. Tests run one file at a time.
- Before review: `npm run test:changed`, then `npm run test:engine`, then `npm run trust`.
- Commits follow `type(scope): summary (#40)`, with no AI attribution. Never push.

## Review Focus

1. **A jargon English sentence loses a real typo.** "Teh kubectl rollout restart deploy/api-gw wasn't idempotent." keeps "Teh" visible. Test in Task 1.
2. **An English sentence quoting a French phrase.** "He said c'est la vie and teh left." keeps "teh" visible, because the sentence is not mostly flagged. Test in Task 1.
3. **A hygiene flag in a French sentence.** An invisible character in "C'est la vie, mon ami, je suis très content." is still offered. Test in Task 1.
4. **The English corpus.** The existing "English never caught" gate in `tests/engine/otherLatinGate.test.ts` proves that no reference or corpus sentence passes `isOtherLatinSentence`. Hiding requires that test, so no English flag can be hidden. Ruling: that gate is the spec's zero-hidden gate, and no new gate file is needed. It must stay green.
5. **A flag spanning two sentences** (a missing-space rule at the boundary) is hidden only when it overlaps the foreign sentence. That matches how `isOtherLanguageWord` uses `overlaps`. Test in Task 1.

---

### Task 1: The tier rule and its tests

**Files:**
- Modify: `src/engine/otherLanguage.ts`: add `findOtherLatinSentences`.
- Modify: `src/engine/tiers.ts`: add a `TierContext` field and the `baseTier` rule.
- Modify: `src/engine/englishEngine.ts` (~line 145): compute the spans and pass them in `ctx`.
- Test: `tests/engine/tiers.test.ts`, a new `describe('foreign Latin-script sentences (#40)')`.

**Interfaces:**
- Produces:

```ts
// otherLanguage.ts
/** The foreign sentences (findForeignSentences) that are recognisably another Latin-script language (isOtherLatinSentence). */
export function findOtherLatinSentences(foreign: ReadonlyMap<number, Span[]>, paraText: ReadonlyMap<number, string>): Map<number, Span[]>;
// tiers.ts TierContext
/** paraId → foreign sentences in another Latin-script language: their rules flags are hidden (#40). */
otherLatinSentences?: Map<number, Span[]>;
```

- [ ] **Step 1: Write the failing tests.** Build candidates from the real linter, the way the surrounding tests in `tiers.test.ts` do, with `ctx.otherLatinSentences` and `ctx.foreignSentences` computed by the two functions:
  - `hides every rules flag in "C'est la vie, mon ami, je suis très content."`: every `source: 'rules'` candidate's `tierOf` is `'hidden'`.
  - `hides the flags in "Ich bin heute sehr glücklich."`.
  - `keeps "Teh" in "Teh kubectl rollout restart deploy/api-gw wasn't idempotent."`: the Teh flag is not `'hidden'`.
  - `keeps "teh" in "He said c'est la vie and teh left."`.
  - `keeps a hygiene flag in a French sentence`: insert U+200B inside "content"; the `findInvisible` candidate is not `'hidden'`.
  - `hides only the French sentence of "The report is ready. C'est la vie, mon ami, je suis très content. Teh end."`: the French flags are hidden, and "Teh" is not.
  - `findOtherLatinSentences` unit test: given one French and one Bengali-romanised foreign span, it returns only the French one.
- [ ] **Step 2:** Run `npx vitest run tests/engine/tiers.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - `findOtherLatinSentences` keeps a span when `isOtherLatinSentence(text.slice(span.start, span.end))`.
  - In `baseTier`, next to the other early `hidden` returns: `if (c.source === 'rules' && inSentences(c, ctx.otherLatinSentences)) return 'hidden';`. Reuse or extract the `overlaps` helper `isOtherLanguageWord` uses, rather than writing a second one.
  - `englishEngine.ts` sets `otherLatinSentences: findOtherLatinSentences(foreignSentences, paraText)` in `ctx`.
  - Make sure the rule runs before any user tier override can lift the flag to review. If overrides are applied after `baseTier`, put the check where overrides cannot undo it, and say where in the report.
- [ ] **Step 4:** Run `npx vitest run tests/engine/tiers.test.ts`, then `tests/engine/otherLatinGate.test.ts`, `tests/engine/overProtection.test.ts` and `tests/engine/neverDamage.test.ts`, one at a time. Expected: PASS.
- [ ] **Step 5:** Run `npm run test:changed`, `npm run test:engine` and `npm run trust`. Expected: green, with `TRUST SUITE PASSED`.
- [ ] **Step 6:** Commit `feat(engine): hide flags inside foreign Latin-script sentences (#40)`.
