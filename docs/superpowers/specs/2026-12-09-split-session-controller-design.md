# Split `SessionController` (#12 follow-up)

## Intent

`src/ui/state/sessionController.ts` is 1,008 lines, more than three times the ~300-line guideline in CLAUDE.md. Its check pipeline mixes timing state (which check is the latest, the typing pause, fixes applied while a check runs) with everything else. Every recovery and session change since #12 has had to reason about that state, and that is where the review findings came from. The goal is to make the controller safer to change. No user-visible behaviour changes.

## Goals

- Move the check pipeline into its own class, `DocumentChecker`, which owns its state behind a small interface.
- Move the review (decision) actions into `decisionActions.ts`, following the existing `*Actions.ts` pattern (`settingsActions`, `saveActions`, `helperActions`, `recoveryActions`).
- Narrow `RecoverHost` (the other #12 follow-up) by sharing one restore dependency object with `PersistenceHost` instead of duplicating six fields.
- Get the controller to about 750 lines. About 150 lines are one- to three-line public delegators that must stay on the class, and the host wiring and result handlers close over private fields, so moving them would take a wide host, which this spec rules out. Every new file stays under 300.

## Non-goals

- No change to `SessionController`'s public API: every public method, its signature, `getState`, `subscribe`, the readonly members (`reviews`, `ai`, `conversions`, `problems`, `helperInstalled`) and `ControllerState`. About 25 UI files, `useSession` and the tests use them.
- No recovery-key redesign. It changes behaviour, so it gets its own spec.
- No change to `SessionPersistence`, `Recovery`, `AiSuggestions` or `Conversions` beyond the host types they receive.
- No splitting of the UI's view of the controller into several objects (approach 3, rejected).

## Anti-goals (a failure even if the tests pass)

- Any change to what the user sees, hears (announcements) or gets written to disk. The rule "never damage the user's text" is untouched: this is a move, not a rewrite.
- A wide host interface that passes the controller's whole state into the checker. That would just move the tangle somewhere else.
- Changed timing: a superseded check must still drop its result, a check that the typing queue is waiting behind must still keep `appliedWhileChecking`, and `close`/`showSession` must still invalidate a running check.

## Constraints

- `tests/ui/sessionController.test.ts` and `tests/ui/sessionPersistence.test.ts` must pass **unchanged**. They are the behaviour net. A test may only be edited if it imports a symbol that moved, and that is just an import-path change.
- The `src/engine`/`src/formats` purity rules don't apply here (this is `src/ui/state`), but the new files import no platform code. Dependencies are passed in, as the controller already does through `ControllerDeps`.
- Each step lands as its own commit with `npm run test:changed` green. The plan ends with `test:ui`, `test:release`, `trust` and `upgrade:check`.

## Approaches considered

1. **More `*Actions.ts` modules only.** All state stays in the controller and the hosts grow. This was rejected because the check state is the actual problem, and a host exposing it would look just like today's `RecoverHost`.
2. **A `DocumentChecker` class for the check pipeline, with action modules for the rest (chosen by the owner).** The stateful, timing-sensitive code gets one owner behind a small interface, and the stateless wrappers follow the existing pattern.
3. **Split the public API across several objects.** This was rejected because it churns ~25 UI files and every test for no behavioural gain.

## Design

### `documentChecker.ts`: `DocumentChecker`

It owns what is the check's own state today:

| Today (controller field) | Moves to the checker |
|---|---|
| `queue: RecheckQueue` (300 ms typing pause) | yes |
| `linter: Promise<RulesLinter> \| null`, `getLinter()` | yes |
| `checks` (latest-check counter) and `CheckSuperseded` | yes |
| `appliedWhileChecking` | yes |
| `typingRefused` | no: stays with the controller, which reads typed text (see Ownership rulings) |
| `checkFailure` | stays with the result handling (see below) |

The interface is a sketch; the builder settles exact names:

```ts
class DocumentChecker {
  constructor(deps: { createLinter; yieldToBrowser?; now?; scriptEngines }, onChecked: (result: CheckResult) => void, onFailed: (cause: unknown) => void);
  linter(): Promise<RulesLinter>;          // build-once; warmUp and the restore paths use it
  dropLinter(): void;                      // settings changed the dictionary or variant
  start(loaded: LoadedFile, options): Promise<void>;   // a new document: no decisions carried
  recheck(...): Promise<void>;             // keep decisions on unchanged paragraphs
  typed(text: string): void;               // the typing queue
  invalidate(): void;                      // close, showSession: a running check drops its result
  noteApplied(ids): void;                  // act() saw new applied ids while a check ran
  waiting: boolean; settled(): Promise<void>; typingRefused(): Message | null;
}
```

What `check()` does today splits along one line:

- **The checker** runs `CheckSession.start` with the pause/supersede logic, matches paragraphs against the previous session (`matchParagraphs`), computes `applyLost`, and reads typed text (`readTypedText`, `UnreadableFileError` → `typingRefused`). It hands back a `CheckResult` with the new session, the previous one, the `unchanged`/`copies` maps and `applyLost`.
- **The controller** (or a small `checkResult.ts` if that keeps the controller shorter) applies the result. It carries decisions, AI answers and conversions, remaps the tally, builds the announcement, clears an outdated error, sets state, calls `reviews.changed`/`recovery.changed` and releases modules. These touch `ai`, `conversions`, `tally` and `reviews`, which the checker should not know about.

Reading the session's settings (`checkOptions(settings, variantOverride, documentIgnoredRules, language)`) and the current depth: the checker gets them through a single `options()` callback evaluated at check time, so a depth change during a check is still picked up exactly as it is today.

### Ownership rulings (decided while writing the spec; marked as the author's calls)

1. **The controller keeps `loaded` and `state.document`.** `load`, `close`, save and recovery all read them, so moving them would widen every host. The checker receives `loaded` as an argument to `start`/`recheck` and never stores the document.
2. **Typed-text reading stays in the controller.** The checker owns only the typing queue. When the pause ends, it calls a `readTyped(text)` callback. The controller reads the text with `readTypedText`, updates `loaded`/`document`, sets `typingRefused` or the `error.typed` error exactly as today, and returns the new `LoadedFile` or `null`. On `null`, no check runs. A read failure never goes through `onFailed`, which is only for a check that threw.
3. **`before` is passed in, read at the same moment as today.** The controller passes `state.session` as an argument when a check starts, at the same point `check()` reads it now (line ~536), so a decision made during the check still reaches `carryDecisions`, because the session is changed in place. On failure the controller works out `stale` itself, from its own `state.session` and the `loaded` it passed in, which `onFailed` hands back.
4. **The `state.checking` gate stays.** `act` keeps recording newly applied ids only when `state.checking` is true, and passes them to `checker.noteApplied`. `checking` is still set from `checker.waiting` in the same places. The checker clears its set after a check when nothing is waiting, as today.

### `decisionActions.ts`

This takes `accept`, `reject`, `ignoreAll`, `rejectTogether`, `applyBatch`, `undoBigAction`, `undoBatch`, `undo`, `act` and `announcement`, as functions over a `DecisionHost` (`state`, `set`, `tally`, `markChanged`, `reviewsChanged`, `noteApplied`, the offer counter and the announcement counter). The controller keeps its public methods as one-line calls, the same way the settings methods work today. `AiSuggestions.applyRewrites` and `Conversions.applyConversions` call the same `act`.

### Narrowing `RecoverHost`

`RecoverHost` and `PersistenceHost` both carry `linter`, `scriptEngines`, `now`, `tally`, `showSession` and `announce`, the things needed to restore a saved session. These become one `SessionRestorer` object (its name is left to the builder) built once and passed to both. With two real callers, that seam is justified under CLAUDE.md's "no seam until two implementations need it". `RecoverHost` keeps only its recovery-specific members. Whether `load` stays on it is left to the builder, as long as the result is narrower and no behaviour changes.

### What stays in the controller

The public methods, the state and `set`/`reviewChanged`/`subscribe`, the host wiring, `load`/`close` (they order many collaborators and are the controller's real job), the change counters (`changes`, `savedChanges`, `hasUnsavedWork`) and the recovery-key fields. Moving the initial state literal into a named constant is fine.

## Testing

- The existing controller and persistence tests stay unchanged and green after every commit.
- New unit tests for `DocumentChecker` through its interface:
  - A superseded check never calls `onChecked`.
  - `invalidate()` during a running check drops its result.
  - When `readTyped` returns null, no check runs.
  - An id passed to `noteApplied` while typing is still queued behind the check is used in the next result's `applyLost`, and is cleared after a check that has nothing waiting behind it.
- The `typingRefused` behaviour stays covered by the existing controller tests.
  - A depth change made while a check runs is the depth the result uses.
- `decisionActions` is covered by the existing controller tests, since the controller's methods call straight into it. Add a test only if a case is uncovered.

## Left to the builder

- Exact names and file boundaries within the design above, including whether result handling gets its own `checkResult.ts`.
- The commit order. Suggested: checker first (riskiest, alone), then decisions, then the restorer, then a `/simplify` pass.
- Whether `load`'s recovery tail (`findCopy`, `clearRecovery`, `newRecoveryKey`) moves into `recoveryActions`. Only if it shortens the controller without widening a host.
