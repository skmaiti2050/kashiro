# AutoRecover Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep a recovery copy of the open document's unsaved text and review state in app data, and offer "Recover unsaved work" after an unclean exit (#12).

**Architecture:**
- The Rust side reuses `sessions.rs`'s directory-parameterised helpers for a sibling `recovery/` folder. The web side adds a `recovery` IndexedDB store.
- A new `Recovery` class in `src/ui/state/recovery.ts` owns writing, deleting, listing and matching copies. The controller only calls it at fixed points: change, unsaved work cleared, open, close.
- Recovering a text document re-reads the stored text as if it were the file's bytes, then replays the snapshot through `restore`. A `.docx` is reopened from its path and replays the snapshot.

**Tech Stack:** TypeScript, React, Tauri 2 (Rust), IndexedDB, Vitest, cargo test.

**Spec:** `docs/superpowers/specs/2026-12-09-autorecover-design.md`

## Global Constraints

- The original file is never written, renamed or locked by recovery. Recovering only fills the document view; disk writes happen only through the existing save flow.
- Keys are hex or uuid only, validated in Rust (`is_session_key`). The size cap is 32 MB.
- Writes: 1 s after the last change, and at most every 30 s while unsaved work keeps changing. Writes are chained, so an older copy never lands after a newer one.
- A copy is deleted when `hasUnsavedWork()` turns false, on Discard, after Recover loads it, and when the setting is turned off. Copies older than 30 days are pruned at launch.
- The setting is `keepRecoveryCopy: boolean`, default `true`.
- Pasted text is covered even with `keepPastedText` off.
- The webview's fs scope is not widened. No new dependency. `src/engine` is untouched.
- Commits follow `type(scope): summary (#12)`, with no AI attribution.
- Tests run one file at a time (`npx vitest run <file>`), `cargo test recovery` in `src-tauri`, and `npm run test:changed` before each commit.

## Review Focus

1. **Accepted fixes applied twice after recovery.** Recovering a document with 3 accepted fixes and saving must write each fix once. Test in Task 4.
2. **Typing after Recover.** New edits must write a fresh copy under the same key, not resurrect the old one. Test in Task 3.
3. **A recovery write landing after a save.** A debounced write must not recreate the copy once the work is saved. A pending timer is cancelled, and a write in flight is followed by the delete. Test in Task 3.
4. **The `.docx` file changed or went missing since the crash.** The dialog says so and keeps the copy. Test in Task 4.
5. **A damaged or foreign file in the recovery store.** It is skipped, not thrown, and listing still returns the rest. Test in Task 2.

---

### Task 1: Rust recovery commands

**Files:**
- Modify: `src-tauri/src/sessions.rs`: make `save_at`, `load_at`, `list_at`, `delete_at` and `prune_at` reusable. They already take `dir`. Add `pub(crate)` where needed. Change the user-facing wording in their errors from "saved review" to a neutral "file".
- Create: `src-tauri/src/recovery.rs`
- Modify: `src-tauri/src/lib.rs`: add `mod recovery;` and register the five commands.

**Interfaces:**
- Produces the Tauri commands `recovery_save(key, json)`, `recovery_load(key) -> Option<String>`, `recovery_list() -> SessionList`, `recovery_delete(key)` and `recovery_prune(keep_days: u32)`.
- They work on `<app data>/recovery/`, through the same `spawn_blocking` wrapper pattern as `in_sessions_dir`.

- [ ] **Step 1: Write failing tests** in `recovery.rs`'s test module:
  - `save_load_roundtrip_in_recovery_folder`: the file lands under `.../recovery/<key>.json`.
  - `rejects_path_key`: `"../x"` is an `InvalidInput` error.
  - `prune_zero_deletes_all`.
- [ ] **Step 2:** Run `cargo test recovery` in `src-tauri`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `recovery.rs`: a `recovery_dir(app)` like `sessions_dir` with `FOLDER = "recovery"`, plus the five commands delegating to the `sessions` helpers.
- [ ] **Step 4:** Run `cargo test` in `src-tauri`. Expected: all pass, including the existing sessions tests.
- [ ] **Step 5:** Commit `feat(recovery): app-data recovery folder commands (#12)`.

### Task 2: Recovery store (desktop and web) and copy format

**Files:**
- Create: `src/ui/state/recoveryStore.ts`
- Create: `src/ui/platform/recovery.ts` and `src/ui/platform-web/recovery.ts`
- Modify: `src/ui/platform-web/storage.ts`: add `'recovery'` to `STORES` and bump the IndexedDB version so the upgrade creates the store.
- Test: `tests/ui/recoveryStore.test.ts`

**Interfaces:**
- Consumes: Task 1's commands.
- Produces:

```ts
export type RecoveryFiles = SessionFiles; // same contract (sessionStore.ts)
export interface RecoveryCopy {
  name: string;
  path: string | null;
  updated: string;          // ISO 8601
  format: string;           // adapter id, e.g. 'text', 'markdown', 'docx'
  text: string | null;      // session paragraph text joined as the editor joins it; null for .docx
  lineSeparator: '\n' | '\r\n';
  bom: boolean;
  snapshot: SessionSnapshot;
  version: 1;
}
export interface KeyedCopy { key: string; copy: RecoveryCopy }
export class RecoveryStore {
  constructor(files: RecoveryFiles);
  save(key: string, copy: RecoveryCopy): Promise<void>;
  load(key: string): Promise<RecoveryCopy | null>;   // damaged/other version → null
  list(): Promise<KeyedCopy[]>;                       // newest first, unreadable skipped
  delete(key: string): Promise<void>;
  deleteAll(): Promise<void>;
  prune(keepDays: number): Promise<void>;
}
```

- Both platform files export `recoveryFiles: RecoveryFiles`. The desktop one uses `invoke('recovery_*')`. The web one copies `platform-web/sessions.ts` with the store name `'recovery'`.

- [ ] **Step 1: Write failing tests** with an in-memory `RecoveryFiles` fake:
  - Round-trip of a copy.
  - `load` of `'{not json'` returns `null`.
  - `load` of `version: 2` returns `null`.
  - `list` returns newest `updated` first and skips one damaged entry.
  - `deleteAll` empties the store.
- [ ] **Step 2:** Run `npx vitest run tests/ui/recoveryStore.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `recoveryStore.ts`, validating fields the way `readReview` in `sessionStore.ts` does, and both platform files.
- [ ] **Step 4:** Run the test and `npx vitest run tests/ui/platformFiles.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(recovery): recovery copy store for desktop and web (#12)`.

### Task 3: `Recovery` class: when copies are written and deleted

**Files:**
- Create: `src/ui/state/recovery.ts`
- Test: `tests/ui/recovery.test.ts`

**Interfaces:**
- Consumes: `RecoveryStore` and `RecoveryCopy` (Task 2), and `snapshot` from `@/engine/sessionSnapshot`.
- Produces:

```ts
export interface RecoveryHost {
  enabled(): boolean;                        // settings.keepRecoveryCopy
  hasUnsavedWork(): boolean;
  /** The copy to write now, or null with nothing open. */
  current(): Promise<Omit<RecoveryCopy, 'updated' | 'version'> | null>;
  now?: () => Date;
  notice(message: Message): void;           // a write failure, once per document
}
export const RECOVERY_DELAY_MS = 1000;
export const RECOVERY_MAX_WAIT_MS = 30_000;
export const RECOVERY_KEEP_DAYS = 30;
export class Recovery {
  constructor(host: RecoveryHost, store: RecoveryStore | null);
  /** A new document is open; `key` is its file key (sha256 of bytes+path) or a fresh uuid for a paste. */
  opened(key: string): void;
  /** Any change to text or review; schedules a write. */
  changed(): void;
  /** Unsaved work is gone (saved, discarded, closed): cancels a pending write and deletes the copy. */
  cleared(): Promise<void>;
  /** At launch: prunes, then returns the copies to offer. */
  pending(): Promise<KeyedCopy[]>;
  /** On reopening a file: the copy by key, else the newest with the same path. */
  matchFile(key: string, path: string): Promise<KeyedCopy | null>;
  discard(key: string): Promise<void>;
  /** The setting turned off. */
  disable(): Promise<void>;
}
```

- [ ] **Step 1: Write failing tests** with `vi.useFakeTimers()` and a fake store:
  - `writes one copy 1 s after the last change`: three `changed()` calls 300 ms apart give one save at t = 1.6 s.
  - `writes at least every 30 s while changes keep coming`: `changed()` every 500 ms for 31 s gives at least one save by 30 s.
  - `writes nothing without unsaved work`.
  - `writes nothing when disabled`.
  - `cleared() cancels a pending write and deletes the copy`: no save after the timer, then `delete(key)`.
  - `cleared() during a write in flight: the delete lands after the write`: the store ends empty.
  - `typing after recover writes under the same key`: `opened(k)`, then `changed()`, gives a save under `k`.
  - `a failed write calls notice once per document`.
  - `pending() prunes with 30 days first`.
  - `matchFile falls back to the newest copy with the same path`.
  - `disable() deletes every copy`.
- [ ] **Step 2:** Run `npx vitest run tests/ui/recovery.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `recovery.ts`. Chain writes through a promise, as `SessionPersistence.writing` does. `cleared()` awaits the chain before deleting.
- [ ] **Step 4:** Run the test. Expected: PASS.
- [ ] **Step 5:** Commit `feat(recovery): write and clear recovery copies (#12)`.

### Task 4: Controller wiring and Recover

**Files:**
- Modify: `src/ui/state/sessionController.ts`, `src/ui/state/settings.ts` (add `keepRecoveryCopy`, default `true`, read as `saved.keepRecoveryCopy !== false`) and `src/ui/App.tsx` (pass `recovery: recoveryFiles` in deps, next to `sessions`).
- Modify: `src/ui/state/sessionPersistence.ts`: expose the computed file key, or compute it once in the controller and pass it to both.
- Test: `tests/ui/sessionController.test.ts` (new `describe('AutoRecover')`) and `tests/ui/settings.test.ts`.

**Interfaces:**
- Consumes: `Recovery` (Task 3).
- Produces these on the controller:
  - State: `recoveryOffer: { copies: RecoveryRow[] } | null`, where `RecoveryRow = { key: string; name: string; updated: string; problem: Message | null }`.
  - `recoverCopy(key): Promise<void>`, `discardCopy(key): Promise<void>` and `laterRecovery(): void`.
  - `deps.recovery?: RecoveryFiles`.
- `RecoveryHost.current()` builds the copy:
  - `text`: the session's paragraphs joined with `joinParagraphs` and the document's `lineSeparator`. This is the text `snapshot()` hashes, without accepted fixes.
  - `snapshot`: `snapshot(session, view)`.
  - `format`: `loaded.adapter.id`.
  - `bom`: `loaded.bom`.

Call points:
- `editText`, every `changes++` and decisions call `recovery.changed()`.
- Where `savedChanges = changes` (save, open, close) and on Discard, call `recovery.cleared()`.
- On launch, controller init sets `recoveryOffer` from `pending()` when it is non-empty.
- On opening a file, `matchFile`. A match wins over the resume offer and is shown as a one-row `recoveryOffer`. Its Discard falls back to the normal resume flow.

Recover:
- **Text or Markdown with a path:** encode `text` with the BOM if set, then open it through the existing read path as `{ name, path, bytes }` without touching the disk file. Replace the session with `restore(paras, copy.snapshot, …)` via `showSession`. Mark the work unsaved (`changes++`), then `recovery.discard(key)`.
- **Paste:** the same through `openText`.
- **`.docx`:** read the file at `path` the way a Recent review is reopened. On a read failure or a changed key, set the row's `problem` (`recovery.fileMissing` / `recovery.fileChanged`) and keep the copy.
- **Afterwards:** when `snapshot()` dropped applied `llm`/`xlit` decisions (known from the session before the crash), there is no count to carry. The recover notice instead says "AI rewrites and Hindi conversions, if any, need applying again" (`recovery.redoAiNote`).

- [ ] **Step 1: Write failing tests:**
  - `recovered text saves each accepted fix exactly once`: open "Teh cat sat. Teh dog ran. Teh end.", accept 3 fixes, let the copy write, then build a new controller on the same fake store (the "relaunch"). Then `recoverCopy`, save, and check the saved bytes equal `"The cat sat. The dog ran. The end."`.
  - `recovered typed text is shown and marked unsaved`.
  - `the original file is never written by recover`: the fake `files.save` has no calls until the user saves.
  - `docx missing after crash keeps the copy with fileMissing`.
  - `a recovery copy wins over the resume offer on reopen`.
  - `saving deletes the copy`, `closing after Discard deletes the copy`.
  - `paste is recovered with keepPastedText off`.
  - `turning keepRecoveryCopy off deletes all copies`.
  - In `tests/ui/settings.test.ts`: `keepRecoveryCopy defaults to true and reads a saved false`.
- [ ] **Step 2:** Run `npx vitest run tests/ui/sessionController.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement the wiring. If `sessionController.ts` grows past ~900 lines, move the recover flow into `src/ui/state/recoveryActions.ts`, as `savedReviewsActions.ts` does, and note it in the report.
- [ ] **Step 4:** Run `sessionController.test.ts`, `sessionPersistence.test.ts` and `settings.test.ts`, one at a time. Expected: PASS.
- [ ] **Step 5:** Run `npm run test:changed`, then commit `feat(recovery): recover unsaved work after a crash (#12)`.

### Task 5: Dialog, setting and strings

**Files:**
- Create: `src/ui/RecoverDialog.tsx`, built on `Dialog`, like `ResumeDialog.tsx`.
- Modify: `src/ui/App.tsx` (render it when `state.recoveryOffer`, and add it to `dialogOpen`), `src/ui/SavedReviewsSettings.tsx` (the toggle) and the i18n message files.
- Test: a DOM test next to the existing dialog tests (find the `ResumeDialog` test and mirror its location and runner).

**Copy:**
- Title "Recover unsaved work".
- Each row: name, then "saved {time}", then the buttons **Recover** and **Discard**. The footer has **Later**, which is also what Escape does.
- Toggle: "Keep a recovery copy of unsaved work". Help: "Kashiro keeps the document's text in its data folder until you save or close it, so a crash doesn't lose your edits."
- Problems: "The file is no longer there." and "The file changed since the crash; recovering would use its new text." The second case still allows Recover, which then just replays the decisions.

- [ ] **Step 1: Write the failing test:** the dialog lists two rows newest first. Recover calls `recoverCopy(key)`, Escape calls `laterRecovery()`, and a row with a problem shows its text.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement the dialog, the toggle and the strings in every locale file the i18n test requires. Use English placeholders where the project does so for new strings.
- [ ] **Step 4:** Run the dialog test, `npx vitest run tests/ui/i18n.test.ts` and `npm run test:ui`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(recovery): Recover unsaved work dialog and setting (#12)`.

### Task 6: Release checks and manual acceptance

- [ ] **Step 1:** Run `npm run test:release`, then `npm run upgrade:check`. Expected: all green. The engine is untouched, so `trust` is optional; run it once anyway.
- [ ] **Step 2:** Manual check on the desktop (owner):
  - Open a `.txt`, accept 2 fixes and type a word.
  - Wait 2 s, then end the process in Task Manager.
  - Note the file's size and modified time.
  - Relaunch, check the dialog appears, and choose Recover. The text, the typed word and the 2 accepted fixes should be back.
  - The file's size and time should be unchanged.
  - Save, and confirm the `recovery/` folder is now empty.
- [ ] **Step 3:** Run `/simplify` on the branch's changes, then commit any fixes as `chore(recovery): simplify (#12)`.
