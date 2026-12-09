# AutoRecover (#12)

## Why

A crash, a killed process or a power loss loses the applied fixes and typed edits in the open document. They live only in memory until Save. Saved reviews (Task S3) already autosave the review's decisions, but never the document's text, so they can't bring those edits back. AutoRecover keeps a recovery copy and offers it after an unclean exit.

## Goals

- After a crash, the next launch offers "Recover unsaved work" for the document that was open. Recovering restores its text and its review state.
- Reopening that file, when the copy was not yet answered at launch, offers it too.
- The original file is never read for recovery and never written to. Recovering only fills the document view; nothing reaches disk until the user saves through the usual save flow (`.bak`, `.checked`, overwrite setting).
- It is on by default, with a setting to turn it off.

## Non-goals

- Keeping more than one copy per document, or version history.
- Recovering a document that had no unsaved work. Saved reviews already cover the review state.
- Recovering settings, the dictionary or window layout.

## Anti-goals (failure even if it "works")

- Any write to, rename of or lock on the user's file.
- A recovery copy that outlives a successful save, a "Discard" or a clean close.
- A recovery offer after a normal exit.
- Typing that lags because of recovery writes.

## Decisions (owner)

- Recovery covers pasted text too, even with "Keep pasted text" off. The copy holds the whole text and is deleted on save, discard or close. It has its own off switch. This is the one place the app keeps a document's text without the paste opt-in, and the setting's help line says so.
- On by default, with a setting to turn it off.

## Approach

Approaches considered:

1. **A sibling store next to saved reviews (chosen).** A `recovery/` folder in app data, with Rust commands that copy `sessions.rs`'s key check, atomic write and size cap. The web build uses a new `recovery` object store in `platform-web/storage.ts`. It reuses tested patterns and keeps saved reviews' "never the text" promise intact.
2. **Extend the saved-review file with the text.** Fewer files, but it mixes a 30-day history with a short-lived crash copy, and it breaks the saved reviews' privacy rule.
3. **Write a copy beside the user's file** (`name.recover.txt`). Rejected: it touches the user's folder, and the issue says app data.

## Design

**What a copy holds** (`RecoveryCopy`, JSON):
- `name`, `path` (null for pasted text) and `updated` (ISO).
- `text`: the document view's current text, exactly as the editor joins it, plus `lineSeparator` and `bom`.
- `snapshot`: the review's `SessionSnapshot`, the same one saved reviews write.
- `format`: the adapter id. A `.docx` is read-only in the view, so its copy stores `text: null` and relies on the snapshot's accepted edits. Recovering it reopens the file from `path` and replays the snapshot, as "Resume" does.

**Text and snapshot must agree (no double-applied fix).**
- Accepted fixes are not in the document view's text. The session holds them as decisions, and Save writes them through `adapter.write(handle, acceptedEdits)`.
- So `text` is the session's paragraph text: the file's text plus typed edits, without accepted fixes. That is the text `snapshot()` hashes.
- `restore` then replays each accept once, on paragraphs whose hash matches. Recovering never applies a fix to the stored text directly.
- A test must prove that a recovered document with three accepted fixes saves those three fixes exactly once.

**Known loss (builder's call, accepted):** `snapshot()` drops applied AI rewrites (`llm`) and Hindi conversions (`xlit`). After recovery those come back as pending, and the dialog's result notice says "N AI or Hindi changes need applying again". Widening the snapshot for them is out of scope.

**Key:** the same key saved reviews use for the document: SHA-256 of bytes plus path, or the paste's uuid. Recovery keeps its own key field, separate from `SessionPersistence.key`. For a paste it always makes a uuid, whatever "Keep pasted text" says. Keys are hex or uuid only, checked in Rust as in `sessions.rs`.

**Matching on reopen:** look up by key first. If none matches, take the newest copy with the same `path`, as `findReview` does. When the file's bytes changed since the copy was taken, the offer says so. A paste's uuid can't be matched after a relaunch, so pasted text is offered only in the launch dialog.

**`.docx`:** its view is read-only (`OpenDocument.editable` is false, and `editText` returns early), so it has no typed edits to lose.

**When it is written:**
- Only while `hasUnsavedWork()` is true.
- 1 s after the last change (a typed edit, an applied fix or a decision), on its own debounce. Writes are chained so an older copy never lands after a newer one, as in `SessionPersistence`.
- Also every 30 s while unsaved work keeps changing, so a long typing burst is still covered.
- A write error shows once per document as a notice, not an error dialog, and never blocks editing.

**When it is deleted:**
- Whenever `hasUnsavedWork()` turns false. This covers a successful save, and closing or opening another document after the unsaved-changes guard.
- On "Discard" in the unsaved-changes dialog.
- A clean exit needs no hook of its own. Quitting with unsaved work already goes through the unsaved-changes guard (desktop `onCloseRequested`), and both Save and Discard delete the copy.
- On the web, leaving past the browser's `beforeunload` prompt keeps the copy on purpose. The next visit offers it, because that work was not saved.
- When the setting is turned off (all copies are deleted).
- After "Recover" has loaded it. From then on the document is ordinary unsaved work, and the normal writes start again.
- After "Discard recovered work".

**Unclean exit:** any copy still in the folder at launch is from an unclean exit, because every clean path deletes it. No separate "running" flag is needed.

**At launch:**
- If copies exist, the start screen shows one "Recover unsaved work" dialog listing them (name, time), newest first. Usually there is one.
- Each row has **Recover** and **Discard**. **Later** (Escape) closes the dialog and keeps the copies.
- Recover:
  - **Plain text or Markdown with a path:** the document opens with `path` and the copy's text, marked unsaved. The file on disk is not read.
  - **`.docx`:** the file at `path` is opened and the snapshot is replayed. If the file is missing or its bytes changed, the dialog says so and keeps the copy.
  - **Pasted text:** it opens as pasted text.
  - In every case the review state comes from the snapshot through `restore`.
- A copy older than 30 days is deleted at launch without asking (prune).

**Reopening a file** with a copy left from "Later": the recovery offer replaces the saved-review resume offer for that document, because it is the newer state. Choosing Discard falls back to the normal resume offer.

**Setting:** in the Saved reviews section, "Keep a recovery copy of unsaved work" (default on), with a help line saying it stores the document's text in Kashiro's data folder until you save or close. Turning it off deletes every copy, on both desktop and web.

**Where code goes:**
- `src-tauri/src/recovery.rs`: commands `recovery_save`, `recovery_load`, `recovery_list`, `recovery_delete`, `recovery_prune`. It may share private helpers with `sessions.rs`, moved to a common module, if the builder finds that cleaner.
- `src/ui/platform/recovery.ts` and `src/ui/platform-web/recovery.ts`: the `RecoveryFiles` interface, like `SessionFiles`.
- `src/ui/state/recovery.ts`: the `Recovery` class that the controller calls on change, save, discard, close and launch. It is kept out of `sessionController.ts`, which is already 848 lines.
- `src/ui/RecoverDialog.tsx` and i18n strings.

## Constraints

- The engine stays pure. Recovery lives in `src/ui` and `src-tauri`.
- The webview's fs scope is not widened. App-data access goes through Rust commands only.
- The size cap is the same as saved reviews (32 MB), and the key check is strict.
- Tests:
  - Rust unit tests for the commands.
  - `Recovery` tests with a fake store and clock: write after the debounce, delete on save, discard and close, nothing written without unsaved work, offered at launch, and the original-file path never passed to `files.save`.
  - A dialog test.
- Acceptance check (manual, desktop): kill the process with Task Manager mid-edit, relaunch, recover, and confirm the text and decisions are back and the file's bytes and modified time are unchanged.

## Left to the builder

- The exact debounce wiring and where the controller calls in.
- Dialog layout within the existing `Dialog` pattern.
- Whether `recovery.rs` shares helpers with `sessions.rs`.
