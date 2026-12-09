# Split SessionController Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split the 1,008-line `src/ui/state/sessionController.ts` into a `DocumentChecker` class, a `decisionActions.ts` module and a shared restore object, with no behaviour or public API change.

**Architecture:** The check pipeline's timing state (typing queue, linter, latest-check counter, fixes applied mid-check) moves behind `DocumentChecker`. The controller keeps `loaded`/`document`, reads typed text and applies each check result. Review actions follow the existing `*Actions.ts` host pattern. `RecoverHost` and `PersistenceHost` share one `SessionRestorer`.

**Tech Stack:** TypeScript, React (UI untouched), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-09-split-session-controller-design.md`. Read it, especially "Ownership rulings" 1–4 and the anti-goals.

## Global Constraints

- `SessionController`'s public API and `ControllerState` do not change.
- `tests/ui/sessionController.test.ts` and `tests/ui/sessionPersistence.test.ts` pass **unchanged** after every commit. The only allowed edit is an import path for a symbol that moved.
- No user-visible change: same state patches, announcements, notices, errors and saved/recovered data, in the same order.
- New files stay under 300 lines. The controller ends at about 550–600 lines.
- Every commit passes `npm run test:changed`. Run tests one file at a time with `npx vitest run <file>`, never `--watch`.
- Commit format is `refactor(ui): <summary> (#12)`. No `Co-Authored-By` or AI attribution.
- Comments explain why. Keep the existing why-comments with the code they explain when it moves.

## Review Focus

1. **A check superseded mid-run** (fast typing, or open-then-open). Its result must never be shown. Pinned in Task 1 by `drops a superseded check's result`.
2. **Close or resume while a check runs.** `close()` and `showSession()` must still invalidate it. Pinned in Task 1 by `invalidate drops the running check`, and covered by the existing controller close and resume tests.
3. **Apply pressed during the typing pause, then the paragraph changes** (#34 notice). The `appliedWhileChecking` path must survive the move. Pinned in Task 1 by `noted ids reach the next result while typing is queued`.
4. **Depth changed while a check runs.** The result must use the new depth. Pinned in Task 1 by `reads the depth when the check finishes`.
5. **Undo toast after the split.** A big action's toast, its Undo and `dismissUndoOffer` must behave the same. Covered by the existing controller tests, which Task 2 must keep passing unchanged.

---

### Task 1: `DocumentChecker`

**Files:**
- Create: `src/ui/state/documentChecker.ts`
- Modify: `src/ui/state/sessionController.ts`. The fields `queue`, `linter`, `checks`, `appliedWhileChecking`, the `CheckSuperseded` class and the bodies of `getLinter`, `recheck`, `check` and `checkTypedText` move into the checker; the controller keeps the result handling.
- Optional create: `src/ui/state/checkResult.ts`, only if it keeps the controller shorter.
- Test: `tests/ui/documentChecker.test.ts`

**Interfaces:**
- Produces (exact names; later tasks use them):

```ts
export interface CheckResult {
  session: CheckSession;
  /** The session the check started from (null for a new document's first check). */
  before: CheckSession | null;
  unchanged: /* matchParagraphs().unchanged */;
  copies: /* matchParagraphs().copies */;
  /** An Apply in the typing pause landed on a paragraph that changed (#34). */
  applyLost: boolean;
}
export interface CheckerDeps {
  createLinter(variant: Variant, words: string[]): Promise<RulesLinter>;
  yieldToBrowser?: () => Promise<void>;
  now?: () => Date;
  scriptEngines: ReadonlyMap<string, LanguageEngine>;
  /** Read at check start: the options for CheckSession.start; and at the end: the current depth. */
  options(language: string): CheckOptions;
  depth(): ReviewDepth;
  /** Linter settings, read when the linter is (re)built. */
  linterSettings(): { variant: Variant; words: string[] };
  /** The pause ended: read the typed text (spec ruling 2). Null: unreadable, no check. */
  readTyped(text: string): Promise<LoadedFile | null>;
  /** The controller's current session, read when a check starts (spec ruling 3). */
  currentSession(): CheckSession | null;
  onChecked(result: CheckResult): void;
  onFailed(cause: unknown, loaded: LoadedFile): void;
}
export class DocumentChecker {
  constructor(deps: CheckerDeps, delayMs?: number); // default 300
  linter(): Promise<RulesLinter>;
  dropLinter(): void;
  start(loaded: LoadedFile): Promise<void>;     // keepDecisions = false
  recheck(loaded: LoadedFile): Promise<void>;   // keepDecisions = true, tracked by the queue
  typed(text: string): void;
  cancelTyping(): void;                         // today's queue.cancel()
  invalidate(): void;                           // today's ++this.checks
  noteApplied(ids: Iterable<string>): void;
  get waiting(): boolean;
  settled(): Promise<void>;
  flush(): Promise<void>;                       // saveHost.flush
}
```

`unchanged`/`copies` use whatever types `matchParagraphs` returns. The builder may adjust a callback's shape when the code shows a better fit, provided rulings 1–4 hold and the change is noted in the report.

- [ ] **Step 1: Write the failing tests** in `tests/ui/documentChecker.test.ts`. Use a fake linter the way `sessionController.test.ts` builds one, and a controllable `yieldToBrowser` to hold a check mid-run:
  - `drops a superseded check's result`: start two rechecks, release both, and `onChecked` is called once, with the second.
  - `invalidate drops the running check`: hold a check, call `invalidate()`, release it, and `onChecked` is not called.
  - `runs no check when readTyped returns null`: `typed('x')`, flush, and `onChecked` and `onFailed` are not called.
  - `noted ids reach the next result while typing is queued`: hold a check, `noteApplied(['c1'])`, push typed text so `waiting` is true, then release. The next result's `applyLost` reflects `c1` when its paragraph changed.
  - `reads the depth when the check finishes`: `depth()` returns `'light'` at start and `'thorough'` after release; the result session's depth is `'thorough'`. Use the real `ReviewDepth` values from `settings.ts`.
  - `calls onFailed with the loaded file when the check throws`: the linter rejects, and `onFailed(cause, loaded)` is called once.
- [ ] **Step 2:** Run `npx vitest run tests/ui/documentChecker.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement `DocumentChecker`** by moving the code, not rewriting it. Keep the latest-check guard at both points it is checked today, and the `if (!queue.waiting) appliedWhileChecking.clear()` placement. The controller wires `CheckerDeps`; `onChecked` holds today's post-check code (carry, tally remap, announcement, outdated-error clearing, `reviewChanged`, `reviews.changed`/`recovery.changed`, `releaseModules`), `onFailed` holds today's catch block with `stale` computed from `loaded`, and `act` calls `checker.noteApplied` under today's `state.checking` gate.
- [ ] **Step 4:** Run, one at a time: `tests/ui/documentChecker.test.ts`, `tests/ui/sessionController.test.ts`, `tests/ui/sessionPersistence.test.ts`, `tests/ui/recovery.test.ts`. Expected: PASS, with the controller and persistence tests unedited.
- [ ] **Step 5:** Run `npm run test:changed`. Expected: green.
- [ ] **Step 6:** Commit `refactor(ui): move the check pipeline into DocumentChecker (#12)`.

### Task 2: `decisionActions.ts`

**Files:**
- Create: `src/ui/state/decisionActions.ts`
- Modify: `src/ui/state/sessionController.ts`. The bodies of `accept`, `reject`, `ignoreAll`, `rejectTogether`, `applyBatch`, `undoBigAction`, `undoBatch`, `undo`, `act` and `announcement` move; the public methods become one-line calls. `editsOf`, `appliedIds` and the `offers`/`announcements` counters move too if nothing else in the controller uses them; otherwise keep the counters behind the host.

**Interfaces:**
- Consumes: `DocumentChecker.noteApplied` (Task 1).
- Produces:

```ts
export interface DecisionHost {
  state(): ControllerState;
  set(patch: Partial<ControllerState>): void;
  tally: DecisionTally;
  markChanged(): void;
  reviewsChanged(): void;
  noteApplied(ids: Iterable<string>): void;
  nextOfferSeq(): number;
  nextAnnouncementSeq(): number;
}
export function act(host: DecisionHost, change: (s: CheckSession) => void, count: () => void, verb: MessageKey, offer?: (s: CheckSession) => UndoOffer | null): void;
export function accept(host: DecisionHost, decisionId: string, replacementIndex?: number): void;
// reject, ignoreAll, applyBatch, undoBigAction (returns string | null), undoBatch, undo: same parameters as the controller methods, host first.
export function announcement(host: DecisionHost, verb: Message): Announcement | null;
```

`AiSuggestions.applyRewrites` and `Conversions.applyConversions` call `decisionActions.act`. The checker's announcement in `onChecked` and the hosts' `announce` callbacks use `nextAnnouncementSeq`, so there is still one sequence.

- [ ] **Step 1:** Move the code. There is no new failing test: this is a pure move, and the existing controller tests exercise every function (spec § Testing).
- [ ] **Step 2:** Run `tests/ui/sessionController.test.ts`, `tests/ui/aiSuggestions.test.ts` and `tests/ui/conversions.test.ts`, one at a time. Expected: PASS, unedited.
- [ ] **Step 3:** Run `npm run test:changed`. Expected: green.
- [ ] **Step 4:** Commit `refactor(ui): move review actions into decisionActions (#12)`.

### Task 3: Share a `SessionRestorer`; narrow `RecoverHost`

**Files:**
- Modify: `src/ui/state/sessionPersistence.ts` (`PersistenceHost`), `src/ui/state/recoveryActions.ts` (`RecoverHost` and its uses), `src/ui/state/sessionController.ts` (build it once, pass it to both).
- Optional: move `findCopy`, `clearRecovery` and `newRecoveryKey` into `recoveryActions`, only if this shortens the controller without widening a host (spec, "Left to the builder").

**Interfaces:**
- Produces (in `sessionPersistence.ts`, next to `PersistenceHost`):

```ts
/** What restoring a saved or recovered session needs; shared by saved reviews and AutoRecover. */
export interface SessionRestorer {
  linter(): Promise<RulesLinter>;
  scriptEngines: ReadonlyMap<string, LanguageEngine>;
  now?: () => Date;
  tally: DecisionTally;
  showSession(session: CheckSession): void;
  announce(message: Message): void;
}
```

`PersistenceHost` and `RecoverHost` each get `restorer: SessionRestorer` in place of those six members. `tests/ui/sessionPersistence.test.ts` builds a `PersistenceHost`. If that test constructs the host itself, rather than going through the controller, the shape change forces an edit there. In that case, keep a flat-to-nested adapter in the test **only**, change nothing that it asserts, and say so in the report.

- [ ] **Step 1:** Make the change.
- [ ] **Step 2:** Run `tests/ui/sessionPersistence.test.ts`, `tests/ui/sessionController.test.ts` and `tests/ui/recovery.test.ts`, one at a time. Expected: PASS.
- [ ] **Step 3:** Run `npm run test:changed`, then `npm run test:ui`. Expected: green.
- [ ] **Step 4:** Report `wc -l` for the controller and every new file.
- [ ] **Step 5:** Commit `refactor(ui): share one SessionRestorer between saved reviews and AutoRecover (#12)`.

### After the tasks (controller)

- Run `/simplify` on the branch's changes and commit any result as `refactor(ui): simplify (#12)`.
- Run `npm run test:release`, `npm run trust` and `npm run upgrade:check`. Expected: all green.
