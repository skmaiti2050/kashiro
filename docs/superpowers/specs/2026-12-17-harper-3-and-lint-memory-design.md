# Harper 3.x and per-paragraph lint memory (#13)

## Why

The owner's pain on long documents is the wait after typing. Every re-check runs Harper again on every paragraph,
including the ones that did not change. Measured in Node on a 24,180-word document (325 paragraphs), one check
takes ~2.2 s: Harper's full lint ~1,200 ms, Harper's spelling-only passes for variant detection ~950 ms, everything
else 40–60 ms, the decisions under 10 ms. The web build adds the worker messages and the pauses between chunks
(8.7 s in #13's measurement). Harper is nearly the whole cost, so re-checks should not ask it again about text it
has already seen.

Harper also had a major release (2.13.0 → 3.4.0). The owner wants it first, so the memory is tested on the Harper
we ship.

## Part 1: Harper 2.13.0 → 3.4.0

Follow `docs/UPGRADING.md`: `npm install harper.js@3.4.0`, then
`npm run upgrade:check -- --expect harper.js`, read the report, commit with the regenerated `deps/snapshots/` and
the report summary in the commit message, or roll back.

- The only breaking change in the 3.0–3.4 notes is Harper PR 2630, "more explicit handling of case-sensitivity in
  dictionaries" (core). Kashiro hands Harper its word lists and the user's dictionary through `importWords`. Pin
  today's behaviour with a test before upgrading: a word added as "Kashiro" is accepted as "Kashiro", and the
  same for a lowercase entry such as an Indian-English word. If 3.x changes either, that is the owner's call,
  not a silent change.
- The rest of 3.x is new grammar rules and fixes. New or changed flags show up in the report. A reworded message
  the app matches fails `tests/deps/harperMessages.test.ts`: fix the matching code and its test.
- The #5 vetted typo table is guarded against Harper changes (five-variant check in `tests/engine/typos.test.ts`):
  an entry that stops passing is removed, not forced.
- No sample pack is passed (the last report didn't have one either): the samples section is kept, not
  re-checked. Say so in the commit message.
- Not a goal: adopting new Harper features or rules beyond what the version brings by default.

## Part 2: remember Harper's results per paragraph

### Approaches

- **A. A wrapper around the linter (chosen).** Remembers each paragraph's lints by its exact text and the
  settings that shape them; unchanged paragraphs never reach Harper again. One engine file, the same on desktop,
  web and CLI.
- B. The same memory inside the worker. Saves the same Harper time, but every paragraph still crosses to the
  worker on each check, and it covers the worker linter only.
- C. Reuse the previous session's candidates for unchanged paragraphs. Would also skip Kashiro's own rules
  (40–60 ms), at the cost of reworking the session start and decision carrying. Not worth it.

### Design

- `src/engine/lintMemory.ts` exports a function that takes a `RulesLinter` and returns a `RulesLinter` with the
  same behaviour, remembering results:
  - `lintParagraphs(paras, language)`: keyed by the current variant, the language (plaintext or markdown) and the
    paragraph text.
  - `lintSpelling(paras, variant)`: keyed by the variant and the paragraph text.
  - A call lints only the paragraphs it has not seen, in one call to the inner linter, and returns every
    paragraph's candidates in paragraph order, stamped with each paragraph's own id. Candidate ids are already
    `paraId:start:end:kind`, so a remembered paragraph gives the same candidates as a fresh lint. Each caller gets
    its own copies (the engine may change them, see `toCandidates`).
  - `addWords` clears everything, then passes the words on. It runs only when the dictionary really grows
    (`syncDictionary` sends only new words). `setVariant` needs no clearing: the variant is in the key.
    `variant` and `dispose` pass through.
- **A paragraph that crashes Harper.** When the inner linter throws on a call holding a single paragraph that
  was not remembered, the memory notes that text as failing and rethrows. Later calls with that text throw at
  once without reaching Harper. A call holding a noted paragraph still lints its other paragraphs first, so they
  are remembered, then throws. `lintInChunks` then splits the chunk as today and reports only the noted
  paragraph as unchecked. This removes #13's ~650 ms worker restart on every re-check. It errs on the safe side:
  the paragraph stays reported as unchecked, never a false all-clear. A dictionary change clears the noted
  failures too.
- **Bounded size.** Typing creates a new entry per edited version of a paragraph. The memory keeps the most
  recently used entries up to a fixed cap (sized for a long document across the variant passes) and drops the
  oldest beyond it. The builder picks the cap and states it with a one-line reason.
- **Wiring.** `DocumentChecker.linter()` wraps what `deps.createLinter` returns. `dropLinter` (settings changed
  the dictionary or variant) already disposes the linter, and the memory goes with it.

### Goals and non-goals

- Goal: a re-check after typing in a long document asks Harper only about the edited paragraphs. The result is
  exactly what a fresh check gives.
- Goal: a paragraph that crashes Harper costs one crash per linter, not one per re-check.
- Non-goal: the other open #13 items (visible paragraphs first, the ~410 ms render task, the harper.js glue in
  the main chunk, a worker that dies without an error event). Once this lands, the render task is likely the
  largest part of the wait; measure it in the browser before deciding.
- Anti-goal: any difference between a remembered and a fresh result. Tests compare a remembered check with a
  fresh one on the same document.

### Tests (builder's detail)

- Through the wrapper's interface with a counting fake linter: a second call with the same paragraphs reaches
  the inner linter zero times; only the changed paragraph reaches it after an edit; the variant and the language
  separate the entries; `addWords` makes the next call lint again; the cap drops the oldest; a crashing paragraph
  reaches the inner linter once, and the other paragraphs in its chunk are still linted and remembered.
- Against the real linter: a session started twice on the same paragraphs gives equal candidates with and
  without the memory.
- `tests/timing`: a re-check of a long document with one edited paragraph is far under the first check. The
  builder sets the budget from a measurement.

## Outcome (2026-12-17)

- Part 2 shipped. On the 24,180-word document a re-check with one edited paragraph takes ~48 ms in Node,
  against ~2,200 ms for the first check (`tests/timing/session.timing.test.ts`, budget 100 ms).
- Part 1 was deferred by the owner. 3.4.0 is a GitHub release only; npm's newest is 3.2.0. On 3.2.0 the case
  guard passed, but Harper now reports a lowercase acronym as a capitalisation lint instead of a spelling lint:
  "He aws late again." gets "AWS" (2.13: a spelling flag), and "rds", "nasa", "ceo", "usa" and "api" behave the
  same. "docker" is no longer flagged. `tests/engine/linter.test.ts` "each entry is one Harper flags as a
  misspelling on its own" fails on docker, aws and rds. The short command words ("aws", "rds") are known only in
  command text because they are prose typos, so the upgrade needs its own design for this lint kind.
